/**
 * E083: airborne point clouds of buildings whose walls are known, for the inferred walls (src/pointcloud/walls.ts). Points are in
 * metres east and north of the fixture's origin, height up; ground at 0. Deterministic: a regular grid with hashed offsets.
 */
import { CLASS_BUILDING, CLASS_GROUND } from "../class-plane.js";

export const WALL_FIXTURE_NAMES = ["box", "partial", "courtyard", "touching", "eaves"] as const;
export type WallFixtureName = (typeof WALL_FIXTURE_NAMES)[number];

export interface FixturePoint { e: number; n: number; z: number; cls: number; rgb: [number, number, number] }
/** A true wall: from a to b in plan, between two heights. */
export interface TrueWall { a: [number, number]; b: [number, number]; low: number; high: number }

export const ROOF_RGB: [number, number, number] = [180, 60, 50];
export const GROUND_RGB: [number, number, number] = [90, 90, 90];
export const WALL_RGB: [number, number, number] = [220, 200, 120];

/** Point spacing of the roof and the ground, metres. */
const STEP = 0.25;

interface Roof { ring: Array<[number, number]>; holes?: Array<Array<[number, number]>>; height: number }

function inRing(e: number, n: number, ring: ReadonlyArray<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [ax, ay] = ring[i]!, [bx, by] = ring[j]!;
    if ((ay > n) !== (by > n) && e < ((bx - ax) * (n - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

const covers = (r: Roof, e: number, n: number): boolean => inRing(e, n, r.ring) && !(r.holes ?? []).some((h) => inRing(e, n, h));

const hash = (i: number, j: number, k: number): number => {
  let h = Math.imul(i, 0x9e3779b1) ^ Math.imul(j, 0x85ebca77) ^ Math.imul(k, 0xc2b2ae3d);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
};

/** A rectangle of w x d metres with its center at (e, n), turned by `degrees` counterclockwise. */
function rect(e: number, n: number, w: number, d: number, degrees = 0): Array<[number, number]> {
  const c = Math.cos((degrees * Math.PI) / 180), s = Math.sin((degrees * Math.PI) / 180);
  return ([[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]] as const).map(([x, y]) => [e + x * c - y * s, n + x * s + y * c]);
}

const wallsOf = (ring: ReadonlyArray<[number, number]>, low: number, high: number): TrueWall[] =>
  ring.map((a, i) => ({ a, b: ring[(i + 1) % ring.length]!, low, high }));

export interface WallFixture {
  points: FixturePoint[];
  walls: TrueWall[];
}

/** One building alone on its ground, centred at (0, 0) of a square of `half` metres each way. */
export function wallFixture(name: WallFixtureName, half = 20): WallFixture {
  let roofs: Roof[];
  let walls: TrueWall[];
  const extra: FixturePoint[] = [];
  if (name === "box" || name === "partial") {
    const ring = rect(0, 0, 12, 8, 20);
    roofs = [{ ring, height: 6 }];
    walls = wallsOf(ring, 0, 6);
    if (name === "partial") {
      // Observed points on the first face, lower half.
      const [a, b] = [ring[0]!, ring[1]!];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let u = 0; u <= len; u += STEP) for (let z = 0.25; z < 3; z += STEP) {
        extra.push({ e: a[0] + ((b[0] - a[0]) * u) / len, n: a[1] + ((b[1] - a[1]) * u) / len, z, cls: CLASS_BUILDING, rgb: WALL_RGB });
      }
    }
  } else if (name === "courtyard") {
    const ring = rect(0, 0, 20, 20), hole = rect(0, 0, 8, 8);
    roofs = [{ ring, holes: [hole], height: 8 }];
    walls = [...wallsOf(ring, 0, 8), ...wallsOf(hole, 0, 8)];
  } else if (name === "touching") {
    const low = rect(-4, 0, 8, 8), tall = rect(4, 0, 8, 8);
    roofs = [{ ring: low, height: 6 }, { ring: tall, height: 9 }];
    // The shared face exists only above the lower roof.
    walls = [
      ...wallsOf(low, 0, 6).filter((w) => !(w.a[0] === 0 && w.b[0] === 0)),
      ...wallsOf(tall, 0, 9).filter((w) => !(w.a[0] === 0 && w.b[0] === 0)),
      { a: [0, -4], b: [0, 4], low: 6, high: 9 },
    ];
  } else {
    // The walls stand 1 m inside the roof's edge; the air sees no ground under the eaves.
    roofs = [{ ring: rect(0, 0, 12, 10), height: 6 }];
    walls = wallsOf(rect(0, 0, 10, 8), 0, 6);
  }
  const points: FixturePoint[] = [];
  const cells = Math.round((2 * half) / STEP);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const e = -half + (i + hash(i, j, 1)) * STEP, n = -half + (j + hash(i, j, 2)) * STEP;
    const roof = roofs.find((r) => covers(r, e, n));
    points.push(roof
      ? { e, n, z: roof.height, cls: CLASS_BUILDING, rgb: ROOF_RGB }
      : { e, n, z: 0, cls: CLASS_GROUND, rgb: GROUND_RGB });
  }
  return { points: [...points, ...extra], walls };
}
