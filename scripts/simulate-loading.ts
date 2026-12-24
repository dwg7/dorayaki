/**
 * E066: how a slow link shows during a pan, replayed off the browser with an archive's real tile sizes (read from its directories) and
 * loading policies: the viewer's (nearest first), coarse first, and coarse first with a cover (tiles of one fixed coarse zoom, z10 to z12) kept under the
 * view. Flat ground; the layer's partial set as tile-streamer.ts `partialOf`; `cAny` as E028. 4 MB/s shared, 0.1 s first byte, 6 loads at once.
 *
 *   npm run simulate:loading -- <archive.pmtiles>
 */
import { fstatSync, openSync, readSync } from "node:fs";
import { PMTiles, zxyToTileId, type RangeResponse, type Source } from "pmtiles";
import type { View } from "michiyuki";
import { viewBounds } from "../demo/src/view-bounds.js";
import { selectBudgetedTiles } from "../demo/src/mixed-selection.js";
import { boundsIndex } from "../demo/src/tile-index.js";
import type { TileAddress } from "../src/tile-geometry.js";

const path = process.argv[2]!;
const fd = openSync(path, "r"); void fstatSync(fd);
const source: Source = { getKey: () => path, async getBytes(o: number, l: number): Promise<RangeResponse> { const b = Buffer.alloc(l); const n = readSync(fd, b, 0, l, o); return { data: b.buffer.slice(b.byteOffset, b.byteOffset + n) }; } };
const archive = new PMTiles(source);
const header = await archive.getHeader();
const sizes = new Map<number, number>();
async function walk(offset: number, length: number): Promise<void> {
  for (const e of await archive.cache.getDirectory(source, offset, length, header)) {
    if (e.runLength === 0) await walk(header.leafDirectoryOffset + e.offset, e.length);
    else for (let i = 0; i < e.runLength; i++) sizes.set(e.tileId + i, e.length);
  }
}
await walk(header.rootDirectoryOffset, header.rootDirectoryLength);
const key = (t: TileAddress): string => `${t.z}/${t.x}/${t.y}`;
const parse = (k: string): TileAddress => { const [z, x, y] = k.split("/").map(Number); return { z: z!, x: x!, y: y! }; };
const sizeOf = (t: TileAddress): number | undefined => sizes.get(zxyToTileId(t.z, t.x, t.y));
const index = boundsIndex([header.minLon, header.minLat, header.maxLon, header.maxLat], header.minZoom, header.maxZoom);
const MBPS = 4e6, LAT = 0.1, CAP = 6, DT = 0.25, BUDGET = 40e6;
const ancestor = (t: TileAddress, z: number): TileAddress => ({ z, x: t.x >> (t.z - z), y: t.y >> (t.z - z) });
const inside = (inner: TileAddress, outer: TileAddress): boolean => outer.z < inner.z && inner.x >> (inner.z - outer.z) === outer.x && inner.y >> (inner.z - outer.z) === outer.y;
const overlaps = (a: TileAddress, b: TileAddress): boolean => a.z === b.z ? a.x === b.x && a.y === b.y : a.z < b.z ? inside(b, a) : inside(a, b);

type Policy = { name: string; order: "near" | "coarse"; cover?: number };
const POLICIES: Policy[] = [{ name: "now (nearest first)", order: "near" }, { name: "coarse first", order: "coarse" }, { name: "cover z10", order: "coarse", cover: 10 }, { name: "cover z11", order: "coarse", cover: 11 }, { name: "cover z12", order: "coarse", cover: 12 }];
const A = { lng: 129.722, lat: 33.157 }, B = { lng: 129.87, lat: 32.745 };
const viewAt = (f: number): View => ({ lng: A.lng + (B.lng - A.lng) * f, lat: A.lat + (B.lat - A.lat) * f, zoom: 14, bearing: 20 * (1 - f), pitch: 60, width: 1280, height: 800, centreZ: 0 });

function run(p: Policy, fraction: number, moveS: number, restS: number) {
  const held = new Map<string, number>();                 // arrived tiles (LRU, 64 apart from the cover)
  const coverKeys = new Set<string>();
  let shown: TileAddress[] = [];
  type Load = { t: TileAddress; k: string; left: number; startedAt: number | null; bytes: number };
  const loads = new Map<string, Load>();
  let fetched = 0, aborted = 0, now = 0, holeS = 0, longest = 0, run_ = 0, holeArea = 0, cAnySum = 0, steps = 0, settled: number | null = null;
  const total = moveS + restS;
  for (; now <= total + 1e-9; now += DT) {
    const f = Math.min(1, now / moveS) * fraction;
    const view = viewAt(f);
    const bounds = viewBounds(view);
    const wanted = selectBudgetedTiles(index, bounds, view, { maxBytes: BUDGET, maxSplats: 4e6, knownBytes: (t) => sizeOf(t) ?? 0, priorBytes: () => 1e6 });
    const wantedKeys = new Set(wanted.map(key));
    let ask = [...wanted];
    if (p.order === "coarse") ask.sort((a, b) => a.z - b.z);
    let cover: TileAddress[] = [];
    if (p.cover) {
      const seen = new Map<string, TileAddress>();
      for (const t of wanted) if (t.z > p.cover) { const a = ancestor(t, p.cover); seen.set(key(a), a); }
      cover = [...seen.values()].filter((t) => sizeOf(t) !== undefined);
      ask = [...cover, ...ask.filter((t) => !seen.has(key(t)))];
    }
    const askKeys = new Set(ask.map(key));
    // Nobody wants it any more: dropped from the queue, aborted when started (its bytes wasted).
    for (const [k, l] of loads) if (!askKeys.has(k)) { if (l.startedAt !== null) aborted += l.bytes - l.left; loads.delete(k); }
    for (const [i, t] of ask.entries()) { const k = key(t); if (!held.has(k) && !loads.has(k)) loads.set(k, { t, k, left: sizeOf(t) ?? 0, bytes: sizeOf(t) ?? 0, startedAt: null }); (loads.get(k) as Load | undefined) && ((loads.get(k) as Load & { rank?: number }).rank = i); }
    const queue = [...loads.values()].sort((a, b) => ((a as Load & { rank?: number }).rank ?? 0) - ((b as Load & { rank?: number }).rank ?? 0));
    let active = queue.filter((l) => l.startedAt !== null);
    for (const l of queue) { if (active.length >= CAP) break; if (l.startedAt === null) { l.startedAt = now; active.push(l); } }
    const moving = active.filter((l) => now - l.startedAt! >= LAT);
    const share = moving.length ? (MBPS * DT) / moving.length : 0;
    let arrivals = 0;
    for (const l of active) {
      if (now - l.startedAt! < LAT) continue;
      l.left -= share;
      if (l.left <= 0) { loads.delete(l.k); held.set(l.k, l.bytes); fetched += l.bytes; arrivals++; if (p.cover && l.t.z === p.cover) coverKeys.add(l.k); }
    }
    while ([...held.keys()].filter((k) => !coverKeys.has(k)).length > 64) { const old = [...held.keys()].find((k) => !coverKeys.has(k) && !wantedKeys.has(k)); if (!old) break; held.delete(old); }
    for (const k of [...coverKeys]) if (!held.has(k) || !cover.some((t) => key(t) === k)) { if (!cover.some((t) => key(t) === k)) { held.delete(k); coverKeys.delete(k); } }
    // What the layer shows (the streamer's partial set): the wanted tiles that arrived, and earlier ones still covering what is pending.
    const arrivedWanted = wanted.filter((t) => held.has(key(t)));
    const pending = wanted.filter((t) => !held.has(key(t)));
    if (arrivals > 0 || pending.length === 0) {
      const taken = new Set(arrivedWanted.map(key));
      const keep = shown.filter((s) => !taken.has(key(s)) && !coverKeys.has(key(s)) && pending.some((t) => overlaps(s, t)));
      const under = p.cover ? [...coverKeys].map(parse) : [];
      shown = [...arrivedWanted, ...keep, ...under];
    } else if (p.cover) {
      const have = new Set(shown.map(key));
      for (const k of coverKeys) if (!have.has(k)) shown.push(parse(k));
      shown = shown.filter((s) => !s.z || !p.cover || s.z !== p.cover || coverKeys.has(key(s)));
    }
    // cAny as E028: of the wanted ground, the share with something drawn on it.
    const shownKeys = new Set(shown.map(key));
    let all = 0, any = 0;
    for (const t of wanted) {
      const area = 4 ** (17 - t.z);
      all += area;
      if (shownKeys.has(key(t))) { any += area; continue; }
      let a = 0;
      for (let z = header.minZoom; z < t.z && a === 0; z++) if (shownKeys.has(key(ancestor(t, z)))) a = area;
      if (a === 0) for (const h of shown) if (inside(h, t)) a += 4 ** (17 - h.z);
      any += Math.min(a, area);
    }
    const cAny = all > 0 ? any / all : 1;
    steps++; cAnySum += cAny; holeArea += (1 - cAny) * DT;
    if (cAny < 0.99) { holeS += DT; run_ += DT; longest = Math.max(longest, run_); } else run_ = 0;
    if (settled === null && now >= moveS && pending.length === 0 && loads.size === 0) settled = now - moveS;
  }
  return { holeS, longest, holeArea, cAnyMean: cAnySum / steps, fetchedMB: fetched / 1e6, abortedMB: aborted / 1e6, settled };
}
const f1 = (x: number | null): string => (x === null ? "-" : x.toFixed(1));
for (const [label, fraction, moveS, restS] of [["46 km in 45 s", 1, 45, 30], ["10 km in 30 s", 0.22, 30, 30], ["3 km in 15 s", 0.065, 15, 30]] as const) {
  console.log(`\n${label} (then ${restS} s at rest), 4 MB/s, ${LAT} s first byte, ${CAP} at once`);
  console.log("policy | hole s (longest) | hole area s | mean cAny | fetched MB | aborted MB | settled after rest s");
  for (const p of POLICIES) { const r = run(p, fraction, moveS, restS); console.log(`${p.name} | ${f1(r.holeS)} (${f1(r.longest)}) | ${f1(r.holeArea)} | ${r.cAnyMean.toFixed(3)} | ${f1(r.fetchedMB)} | ${f1(r.abortedMB)} | ${f1(r.settled)}`); }
}
