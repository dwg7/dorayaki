/**
 * `?record=1` (issue 123): a record of ordinary use on a real machine, kept in the page and saved by the user as one JSON file
 * (documents/recording.md). Nothing is sent anywhere. It only watches: tile requests (new, again, aborted), the network responses
 * the page can see, frame intervals while the map redraws, what is drawn and held, and lost WebGL contexts. This file holds the
 * counting (no DOM or WebGL); main.ts feeds it.
 */

export type Outcome = "ok" | "missing" | "aborted" | "failed";

export interface TileRequest {
  key: string;
  startMs: number;
  endMs: number;
  /** Decoded tile bytes (0 unless `ok`). */
  bytes: number;
  outcome: Outcome;
  /** The tile had arrived before in this record. */
  again: boolean;
  /** An earlier request for the tile was aborted and none had arrived since. */
  afterAbort: boolean;
}

/** Counts of intervals in 1 ms bins; the last bin takes everything longer. */
export class Histogram {
  private readonly bins = new Uint32Array(1001);
  count = 0;
  max = 0;

  add(ms: number): void {
    this.bins[Math.min(1000, Math.max(0, Math.round(ms)))]!++;
    this.count++;
    if (ms > this.max) this.max = ms;
  }

  /** The value below which the share `p` of the intervals lie, to 1 ms; null when empty. */
  percentile(p: number): number | null {
    if (this.count === 0) return null;
    const rank = Math.max(1, Math.ceil(p * this.count));
    let seen = 0;
    for (let i = 0; i < this.bins.length; i++) if ((seen += this.bins[i]!) >= rank) return i;
    return 1000;
  }

  summary(): { frames: number; p50: number | null; p95: number | null; p99: number | null; max: number } {
    return { frames: this.count, p50: this.percentile(0.5), p95: this.percentile(0.95), p99: this.percentile(0.99), max: Math.round(this.max) };
  }
}

export interface ResourceCount {
  responses: number;
  /** Bytes over the network, headers included, where the server lets the page see them. */
  transferBytes: number;
  /** Responses answered by the browser's cache. */
  fromCache: number;
  /** Responses without a size: hidden by the server (no Timing-Allow-Origin), or the request was aborted or empty. */
  noSize: number;
}

export interface Resource { transferSize: number; encodedBodySize: number }

export class FieldRecord {
  readonly requests: TileRequest[] = [];
  readonly seconds: Array<Record<string, unknown>> = [];
  readonly events: Array<{ ms: number; what: string }> = [];
  /** Responses seen by the page, by kind (`splats`, `dem`, `basemap`, `other`). Requests made in a worker are not among them. */
  readonly resources: Record<string, ResourceCount> = {};
  /** Requests the map said it would make, by kind (workers' too); sizes unknown. */
  readonly mapRequests: Record<string, number> = {};
  private readonly arrived = new Set<string>();
  private readonly aborted = new Set<string>();
  private readonly frameGroups = new Map<string, Histogram>();
  private readonly all = new Histogram();
  private current = new Histogram();

  request(key: string, startMs: number, endMs: number, bytes: number, outcome: Outcome): void {
    this.requests.push({ key, startMs: Math.round(startMs), endMs: Math.round(endMs), bytes, outcome, again: this.arrived.has(key), afterAbort: this.aborted.has(key) });
    if (outcome === "aborted") this.aborted.add(key);
    else if (outcome === "ok") { this.arrived.add(key); this.aborted.delete(key); }
  }

  /** One interval between two animation frames in which the map redrew. `group` names the conditions (tour or hand, terrain or flat). */
  frame(ms: number, group: string): void {
    this.all.add(ms);
    this.current.add(ms);
    let h = this.frameGroups.get(group);
    if (!h) this.frameGroups.set(group, h = new Histogram());
    h.add(ms);
  }

  /** One sample a second, with the frames since the last one. */
  second(sample: Record<string, unknown>): void {
    this.seconds.push({ ...sample, frames: this.current.summary() });
    this.current = new Histogram();
  }

  event(ms: number, what: string): void {
    this.events.push({ ms: Math.round(ms), what });
  }

  resource(kind: string, r: Resource): void {
    const c = this.resources[kind] ??= { responses: 0, transferBytes: 0, fromCache: 0, noSize: 0 };
    c.responses++;
    c.transferBytes += r.transferSize;
    if (r.transferSize === 0 && r.encodedBodySize > 0) c.fromCache++;
    if (r.transferSize === 0 && r.encodedBodySize === 0) c.noSize++;
  }

  mapRequest(kind: string): void {
    this.mapRequests[kind] = (this.mapRequests[kind] ?? 0) + 1;
  }

  summary(): Record<string, unknown> {
    const pick = (f: (r: TileRequest) => boolean): { count: number; MB: number } => {
      const some = this.requests.filter(f);
      return { count: some.length, MB: +(some.reduce((n, r) => n + r.bytes, 0) / 1e6).toFixed(2) };
    };
    return {
      splatTiles: {
        requests: this.requests.length,
        firstTime: pick((r) => r.outcome === "ok" && !r.again),
        again: pick((r) => r.outcome === "ok" && r.again),
        missing: pick((r) => r.outcome === "missing").count,
        aborted: pick((r) => r.outcome === "aborted").count,
        failed: pick((r) => r.outcome === "failed").count,
        askedAfterAbort: pick((r) => r.afterAbort).count,
        arrivedAfterAbort: pick((r) => r.afterAbort && r.outcome === "ok"),
      },
      responses: this.resources,
      mapRequests: this.mapRequests,
      frames: { all: this.all.summary(), ...Object.fromEntries([...this.frameGroups].map(([k, h]) => [k, h.summary()])) },
      contextLost: this.events.filter((e) => e.what === "webglcontextlost").length,
    };
  }
}

/** Which kind of thing a URL asks for; `splatMarks` are substrings that mark the splat tileset's own addresses. */
export function resourceKind(url: string, splatMarks: readonly string[]): "splats" | "dem" | "basemap" | "other" {
  if (/mapterhorn|terrarium|[-_/]d[et]m[-_./]/i.test(url)) return "dem";
  if (splatMarks.some((m) => m !== "" && url.includes(m))) return "splats";
  if (/bvmap|\/style\/|\/sprite\/|\/fonts?\/|glyphs/i.test(url)) return "basemap";
  return "other";
}
