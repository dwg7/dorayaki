/**
 * E056 (issue 123, proposal 1): the record of tiles coming and going, for measuring churn. Fed by the viewer (`?measure=1`): every
 * fetch, every set handed to the layer (with what asked for the selection), and every tile the streamer stops holding. From these:
 * tiles asked for again soon after they were dropped, fetched again at all, and how tiles leave the drawn set: for a coarser tile
 * over the same ground (detail taken back), for finer ones, or with the view moving away. No DOM here.
 */
import type { TileAddress } from "../../src/tile-geometry.js";

const key = (t: TileAddress): string => `${t.z}/${t.x}/${t.y}`;
const inside = (inner: TileAddress, outer: TileAddress): boolean => outer.z < inner.z && inner.x >> (inner.z - outer.z) === outer.x && inner.y >> (inner.z - outer.z) === outer.y;

export type Leave = "coarser" | "finer" | "gone";

export interface ChurnEvents {
  fetches: Array<{ ms: number; key: string; bytes: number; again: boolean; sinceDropMs: number | null }>;
  /** Tiles that left the drawn set, each with why, whether its ground was still in view, and whether the camera had moved since the set before. */
  leaves: Array<{ ms: number; key: string; bytes: number; how: Leave; inView: boolean; cameraMoved: boolean; cause: string }>;
  /** Tiles the streamer stopped holding (a later want fetches them again), seen by comparing what it holds from time to time. */
  drops: Array<{ ms: number; key: string; bytes: number }>;
  sets: Array<{ ms: number; tiles: number; bytes: number; splats: number; cause: string; cameraMoved: boolean }>;
  /** Tiles loaded and chosen, then left out by a later choice that took a coarser tile over them; `still`: for the same camera. */
  takenBack: Array<{ ms: number; key: string; bytes: number; still: boolean; cause: string }>;
  /** What the streamer holds with data, over time. */
  held: Array<{ ms: number; tiles: number; bytes: number }>;
}

export interface DrawnTile { tile: TileAddress; bytes: number; splats: number }

export class ChurnLedger {
  readonly events: ChurnEvents = { fetches: [], leaves: [], drops: [], sets: [], held: [], takenBack: [] };
  private resident = new Map<string, number>();
  /** Bytes of every tile fetched, by address. */
  private readonly fetched = new Map<string, number>();
  private chosen: TileAddress[] = [];
  private chosenCamera = "";
  /** Selections (changes of the wanted set), and how many of them were for the camera of the one before. */
  private readonly selections: Array<{ ms: number; still: boolean }> = [];
  private readonly dropped = new Map<string, number>();
  private drawn = new Map<string, DrawnTile>();
  private camera = "";

  fetch(ms: number, k: string, bytes: number): void {
    const at = this.dropped.get(k);
    this.events.fetches.push({ ms, key: k, bytes, again: this.fetched.has(k), sinceDropMs: at === undefined ? null : ms - at });
    this.fetched.set(k, bytes);
    this.dropped.delete(k);
  }

  /** What the streamer holds now: a tile held at the last call and no longer is a drop. */
  residents(ms: number, tiles: ReadonlyArray<{ tile: TileAddress; bytes: number }>): void {
    const next = new Map(tiles.map((t) => [key(t.tile), t.bytes]));
    for (const [k, bytes] of this.resident) {
      if (next.has(k)) continue;
      this.events.drops.push({ ms, key: k, bytes });
      this.dropped.set(k, ms);
    }
    this.resident = next;
    this.events.held.push({ ms, tiles: next.size, bytes: tiles.reduce((n, t) => n + t.bytes, 0) });
  }

  /**
   * The selection changed: `tiles` are what is wanted now. Unlike the sets handed to the layer (which may still show a tile of an
   * earlier view while its replacements arrive), this compares choice with choice.
   */
  selected(ms: number, tiles: readonly TileAddress[], camera: string, cause: string): void {
    const still = camera === this.chosenCamera;
    const next = new Set(tiles.map(key));
    for (const t of this.chosen) {
      const bytes = this.fetched.get(key(t));
      if (bytes !== undefined && !next.has(key(t)) && tiles.some((a) => inside(t, a))) this.events.takenBack.push({ ms, key: key(t), bytes, still, cause });
    }
    this.selections.push({ ms, still });
    this.chosen = [...tiles];
    this.chosenCamera = camera;
  }

  /** A set handed to the layer. `camera` names the camera it was chosen for; `inView` says whether a tile's ground is still in view. */
  set(ms: number, tiles: readonly DrawnTile[], camera: string, cause: string, inView: (t: TileAddress) => boolean): void {
    const next = new Map(tiles.map((t) => [key(t.tile), t]));
    const cameraMoved = camera !== this.camera;
    for (const [k, old] of this.drawn) {
      if (next.has(k)) continue;
      const how: Leave = tiles.some((t) => inside(old.tile, t.tile)) ? "coarser" : tiles.some((t) => inside(t.tile, old.tile)) ? "finer" : "gone";
      this.events.leaves.push({ ms, key: k, bytes: old.bytes, how, inView: inView(old.tile), cameraMoved, cause });
    }
    this.drawn = next;
    this.camera = camera;
    this.events.sets.push({ ms, tiles: tiles.length, bytes: tiles.reduce((n, t) => n + t.bytes, 0), splats: tiles.reduce((n, t) => n + t.splats, 0), cause, cameraMoved });
  }

  /** The counts since `since` (ms); `withinMs` is how soon after a drop a new fetch counts as churn. */
  summary(since = 0, withinMs = 30_000) {
    const sum = (a: ReadonlyArray<{ bytes: number }>) => ({ count: a.length, MB: +(a.reduce((n, x) => n + x.bytes, 0) / 1e6).toFixed(2) });
    const f = this.events.fetches.filter((x) => x.ms >= since);
    const l = this.events.leaves.filter((x) => x.ms >= since);
    const s = this.events.sets.filter((x) => x.ms >= since);
    return {
      fetches: sum(f),
      fetchedAgain: sum(f.filter((x) => x.again)),
      churn: sum(f.filter((x) => x.sinceDropMs !== null && x.sinceDropMs <= withinMs)),
      drops: sum(this.events.drops.filter((x) => x.ms >= since)),
      leftCoarser: sum(l.filter((x) => x.how === "coarser")),
      leftCoarserStillCamera: sum(l.filter((x) => x.how === "coarser" && !x.cameraMoved)),
      leftFiner: sum(l.filter((x) => x.how === "finer")),
      leftGone: sum(l.filter((x) => x.how === "gone")),
      leftGoneInView: sum(l.filter((x) => x.how === "gone" && x.inView)),
      selections: this.selections.filter((x) => x.ms >= since).length,
      selectionsStillCamera: this.selections.filter((x) => x.ms >= since && x.still).length,
      takenBack: sum(this.events.takenBack.filter((x) => x.ms >= since)),
      takenBackStillCamera: sum(this.events.takenBack.filter((x) => x.ms >= since && x.still)),
      sets: s.length,
      setsStillCamera: s.filter((x) => !x.cameraMoved).length,
      heldMaxMB: +(Math.max(0, ...this.events.held.filter((x) => x.ms >= since).map((x) => x.bytes)) / 1e6).toFixed(2),
      drawnMaxMB: +(Math.max(0, ...s.map((x) => x.bytes)) / 1e6).toFixed(2),
    };
  }
}
