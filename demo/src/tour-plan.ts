/**
 * E029: route-aware loading for a camera tour. A tour's route is known before it plays (documents/director.md), so the tiles it will
 * want, and when, can be listed in advance: the player's own timeline sampled every `dt` seconds, the view's own budgeted selection at
 * each sample, each tile's deadline the first time it is wanted. The demo then fetches in deadline order (earliest deadline first)
 * from the moment the tour is planned, waits before playing until the link it measures can deliver everything in time, and keeps the
 * tour's tiles from being evicted while it plays. No DOM here: tested in test/tour-plan.test.ts.
 */
import type { View } from "michiyuki";
import { viewBounds } from "./view-bounds.js";
import { selectBudgetedTiles } from "./mixed-selection.js";
import { buildTimeline, mapViewOf, sampleTimeline, type CameraState, type GroundAt, type Shot } from "michiyuki";
import type { TileAddress } from "../../src/tile-geometry.js";
import { asIndex, type TileIndex } from "./tile-index.js";

export interface TourNeed {
  tile: TileAddress;
  key: string;
  /** Seconds into the tour when the tile is first wanted. */
  t: number;
  /** Seconds into the tour when the tile is last wanted. */
  until: number;
  /** Known or guessed bytes. */
  bytes: number;
}

export interface TourPlanOptions {
  candidates: TileIndex | readonly TileAddress[];
  width: number;
  height: number;
  maxBytes: number;
  maxSplats: number;
  knownBytes: (t: TileAddress) => number | undefined;
  priorBytes: (zoom: number) => number;
  groundAt?: GroundAt;
  /** E042: the near-ground margin of the selection (`View.canopy`; default `CANOPY_M`). */
  canopy?: number;
  /** Sampling step in seconds (default 0.25). */
  dt?: number;
  /**
   * E066c: the zoom of the cover kept under the view (`?cover=`): the tiles of that zoom over every tile the tour wants join the plan, due at the
   * start (they are few and small: the cover of a whole route, a few megabytes at z10) and kept as long as the route still passes over them, so the
   * cover is there from the first frame, and after a cut the new ground already has one.
   */
  coverZoom?: number;
  /** Plan only these seconds of the tour (default all of it). */
  from?: number;
  to?: number;
}

const keyOf = (t: TileAddress): string => `${t.z}/${t.x}/${t.y}`;

/** The tiles a tour will want, earliest deadline first. */
export function planTour(shots: readonly Shot[], start: CameraState, o: TourPlanOptions): TourNeed[] {
  const timeline = buildTimeline(shots, start, o.height, o.groundAt);
  const dt = o.dt ?? 0.25;
  const index = asIndex(o.candidates);
  const seen = new Map<string, TourNeed>();
  for (let t = o.from ?? 0; t <= Math.min(o.to ?? Infinity, timeline.duration) + 1e-9; t += dt) {
    const v = mapViewOf(sampleTimeline(timeline, t).camera, o.height);
    const view: View = { lng: v.center[0], lat: v.center[1], zoom: v.zoom, bearing: v.bearing, pitch: v.pitch, width: o.width, height: o.height, centreZ: v.elevation ?? o.groundAt?.(v.center[0], v.center[1]) ?? 0, ...(o.groundAt ? { groundAt: o.groundAt } : {}), ...(o.canopy ? { canopy: o.canopy } : {}) }; // E034: each tile at its ground
    const want = selectBudgetedTiles(o.candidates, viewBounds(view), view, { maxBytes: o.maxBytes, maxSplats: o.maxSplats, knownBytes: o.knownBytes, priorBytes: o.priorBytes });
    for (const tile of want) {
      const key = keyOf(tile);
      const had = seen.get(key);
      if (had) had.until = t;
      else seen.set(key, { tile, key, t, until: t, bytes: o.knownBytes(tile) ?? o.priorBytes(tile.z) });
      if (o.coverZoom !== undefined && tile.z > o.coverZoom) {
        const cover = { z: o.coverZoom, x: tile.x >> (tile.z - o.coverZoom), y: tile.y >> (tile.z - o.coverZoom) };
        const ck = keyOf(cover), have = seen.get(ck);
        if (have) have.until = t;
        else if (index.has(cover)) seen.set(ck, { tile: cover, key: ck, t: 0, until: t, bytes: o.knownBytes(cover) ?? o.priorBytes(cover.z) });
      }
    }
  }
  return [...seen.values()].sort((a, b) => a.t - b.t);
}

/** A plan with a later plan of a stretch added: each tile once, at its earliest and until its latest time, in deadline order. */
export function mergeNeeds(plan: readonly TourNeed[], more: readonly TourNeed[]): TourNeed[] {
  const by = new Map(plan.map((n) => [n.key, n] as const));
  for (const n of more) {
    const had = by.get(n.key);
    by.set(n.key, had ? { ...had, t: Math.min(had.t, n.t), until: Math.max(had.until, n.until) } : n);
  }
  return [...by.values()].sort((a, b) => a.t - b.t);
}

/**
 * Whether playing may start: with `rate` bytes per second still to come, every tile not yet in arrives by its deadline, counting the
 * bytes in deadline order (a link that serves the plan in order). `wait` is the seconds of waiting this would still need (0: play now).
 */
export function waitBeforePlaying(needs: readonly TourNeed[], have: (key: string) => boolean, rate: number): number {
  if (!(rate > 0)) return Infinity;
  let bytes = 0, wait = 0;
  for (const n of needs) {
    if (have(n.key)) continue;
    bytes += n.bytes;
    wait = Math.max(wait, bytes / rate - n.t);
  }
  return wait;
}

/**
 * The next tiles to request: in deadline order, skipping those held or in flight, at most `slots`, and not more than `aheadBytes` of
 * tiles fetched but not yet due (so a long tour does not fill memory far ahead of the camera). A tile the tour no longer wants (last
 * wanted more than `behind` seconds ago, the window `keptTiles` keeps) is not requested again: E043, it had been evicted as soon as it
 * arrived and fetched again 100 ms later, about 17 times per tile over the Sasebo tour.
 */
export function nextRequests(needs: readonly TourNeed[], tourTime: number, state: (key: string) => "have" | "inflight" | "none", slots: number, aheadBytes: number, behind = 2): TourNeed[] {
  const out: TourNeed[] = [];
  let ahead = 0;
  for (const n of needs) {
    if (out.length >= slots) break;
    if (n.until < tourTime - behind) continue; // done with: neither kept nor wanted again
    const s = state(n.key);
    if (n.t > tourTime) ahead += n.bytes; // fetched or not, it is ahead of the camera
    if (s !== "none") continue;
    if (n.t > tourTime && ahead > aheadBytes) break;
    out.push(n);
  }
  return out;
}

/**
 * The tiles to keep from eviction at `tourTime`: those still wanted (last wanted at or after `tourTime - behind` seconds) and due by
 * now or within the first `aheadBytes` of the tiles ahead, in deadline order (the window `nextRequests` fetches). A long tour (the
 * shipyards tour wants 3 GB over 11 minutes) then keeps only the tiles around the camera instead of all of them, which had filled the
 * streamer and left the view on the tiles of an earlier place.
 */
export function keptTiles(needs: readonly TourNeed[], tourTime: number, aheadBytes: number, behind = 2): string[] {
  const out: string[] = [];
  let ahead = 0;
  for (const n of needs) {
    if (n.t > tourTime) {
      ahead += n.bytes;
      if (ahead > aheadBytes) break;
    }
    if (n.until >= tourTime - behind) out.push(n.key);
  }
  return out;
}
