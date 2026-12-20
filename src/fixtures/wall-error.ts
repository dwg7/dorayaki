/** E083: how far inferred walls are from a fixture's true walls, and how much of those they cover. */
import type { PlacedSplat } from "../gaussian/to-surfels.js";
import { inferWalls, wallDefaults, type WallOptions, type Walls } from "../pointcloud/walls.js";
import { CLASS_BUILDING } from "../class-plane.js";
import type { TrueWall, WallFixture } from "./walls.js";

/** The fixture's points are placed with their origin at the middle of a tile of this width. */
export const FIXTURE_TILE_WIDTH = 100;

export function fixtureWalls(fixture: WallFixture, options: Partial<WallOptions> = {}): Walls {
  const building: number[] = [], ground: number[] = [];
  const mid = FIXTURE_TILE_WIDTH / 2;
  for (const p of fixture.points) (p.cls === CLASS_BUILDING ? building : ground).push(p.e + mid, mid - p.n, p.z, p.rgb[0] / 255, p.rgb[1] / 255, p.rgb[2] / 255);
  return inferWalls(building, ground, FIXTURE_TILE_WIDTH, { ...wallDefaults(0.49), ...options });
}

const distance = (w: TrueWall, e: number, n: number, z: number): { plan: number; all: number } => {
  const dx = w.b[0] - w.a[0], dy = w.b[1] - w.a[1];
  const t = Math.max(0, Math.min(1, ((e - w.a[0]) * dx + (n - w.a[1]) * dy) / (dx * dx + dy * dy)));
  const plan = Math.hypot(e - w.a[0] - t * dx, n - w.a[1] - t * dy);
  return { plan, all: Math.hypot(plan, Math.max(0, w.low - z, z - w.high)) };
};

export interface WallError {
  splats: number;
  /** Plan distance of a splat to the nearest true wall, metres. */
  median: number;
  p95: number;
  /** Splats farther than 0.75 m from every true wall (in plan or height). */
  stray: number;
  /** Share of the true walls' area (sampled every 0.25 m) within 0.6 m of a splat. */
  covered: number;
}

export function wallError(fixture: WallFixture, splats: readonly PlacedSplat[]): WallError {
  const mid = FIXTURE_TILE_WIDTH / 2;
  const at = splats.map((s) => [s.x * FIXTURE_TILE_WIDTH - mid, mid - s.y * FIXTURE_TILE_WIDTH, s.z] as const);
  const plan: number[] = [];
  let stray = 0;
  for (const [e, n, z] of at) {
    const d = fixture.walls.map((w) => distance(w, e, n, z));
    plan.push(Math.min(...d.map((x) => x.plan)));
    if (Math.min(...d.map((x) => x.all)) > 0.75) stray++;
  }
  plan.sort((a, b) => a - b);
  let samples = 0, covered = 0;
  for (const w of fixture.walls) {
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    for (let u = 0.125; u < len; u += 0.25) for (let z = w.low + 0.125; z < w.high; z += 0.25) {
      const e = w.a[0] + ((w.b[0] - w.a[0]) * u) / len, n = w.a[1] + ((w.b[1] - w.a[1]) * u) / len;
      samples++;
      if (at.some((p) => Math.abs(p[2] - z) < 0.6 && Math.hypot(p[0] - e, p[1] - n, p[2] - z) <= 0.6)) covered++;
    }
  }
  return {
    splats: splats.length, stray,
    median: plan.length > 0 ? plan[plan.length >> 1]! : NaN,
    p95: plan.length > 0 ? plan[Math.floor(plan.length * 0.95)]! : NaN,
    covered: covered / samples,
  };
}
