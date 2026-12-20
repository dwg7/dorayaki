/**
 * D30, E040: the zooms below z13 (z12 to z6), each tile made from the splats of its four children. The children's splats are taken as
 * weighted Gaussians and merged by moments in a grid over the parent tile (cells of the tile width over `cells`, cubes in metres):
 * one splat per occupied cell, with the mean, the covariance (the children's own spread and their scatter about the mean) and the color
 * of its members, weighted by area (the product of a splat's two largest scales) and opacity. The grid is made coarser until the tile
 * holds at most `maxSplats`. Works in the tiles' east-south-up frame; no points are read again.
 */
import type { Splat } from "../surfel-block.js";
import type { TileAddress } from "../tile-geometry.js";
import { tileWidthMetres } from "../tile-geometry.js";
import { quaternionFromAxes, rotationAxes } from "../splat.js";
import { symmetricEigen3 } from "./voxel-gaussians.js";

export interface PyramidOptions {
  /** Most splats a parent tile may hold. */
  maxSplats: number;
  /** Cells along the parent tile's edge to start from (halved until the tile fits). Default 256. */
  cells?: number;
  /** Smallest scale written (metres). Default 0.01. */
  minScale?: number;
}

/** The parent tile of four children: their splats merged. `children` carry their own addresses (each one level finer than `parent`). */
export function mergeChildren(parent: TileAddress, children: ReadonlyArray<{ tile: TileAddress; splats: readonly Splat[] }>, options: PyramidOptions): Splat[] {
  for (const c of children) {
    if (c.tile.z !== parent.z + 1 || c.tile.x >> 1 !== parent.x || c.tile.y >> 1 !== parent.y) throw new RangeError(`${c.tile.z}/${c.tile.x}/${c.tile.y} is not a child of ${parent.z}/${parent.x}/${parent.y}`);
  }
  const W = tileWidthMetres(parent);
  const members: Member[] = [];
  for (const c of children) {
    const dx = c.tile.x - 2 * parent.x, dy = c.tile.y - 2 * parent.y;
    for (const s of c.splats) members.push(memberOf(s, ((dx + s.x) / 2) * W, ((dy + s.y) / 2) * W));
  }
  return mergeMembers(members, W, options);
}

/** A splat as a weighted Gaussian: position (metres east, south, up), covariance, weight, color. */
export interface Member { p: [number, number, number]; cov: [number, number, number, number, number, number]; w: number; r: number; g: number; b: number; a: number }

/** The member of a splat whose horizontal position (metres) the caller has worked out (E077: EqualTiles tiles, where it is not a square's fraction). */
export function memberOf(s: Splat, east: number, south: number): Member {
  {
    {
      const axes = rotationAxes([s.qw, s.qx, s.qy, s.qz]);
      const sc = [s.sx, s.sy, s.sz];
      const cov: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
      for (let k = 0; k < 3; k++) {
        const v = axes[k]!, s2 = sc[k]! ** 2;
        cov[0] += s2 * v[0]! * v[0]!; cov[1] += s2 * v[0]! * v[1]!; cov[2] += s2 * v[0]! * v[2]!;
        cov[3] += s2 * v[1]! * v[1]!; cov[4] += s2 * v[1]! * v[2]!; cov[5] += s2 * v[2]! * v[2]!;
      }
      const sorted = [...sc].sort((a, b) => b - a);
      const w = Math.max(1e-6, sorted[0]! * sorted[1]!) * Math.max(1, s.a) / 255;
      return { p: [east, south, s.z], cov, w, r: s.r, g: s.g, b: s.b, a: s.a };
    }
  }
}

/**
 * Members merged by moments in a grid of cells over a tile of width `W` (metres), the grid made coarser until at most `maxSplats` remain.
 * The splats' x, y are the mean in metres divided by `W` and kept in [0, 1) unless `metres` is set: then x, y are metres, as they are.
 */
export function mergeMembers(members: readonly Member[], W: number, options: PyramidOptions, metres = false): Splat[] {
  const minScale = options.minScale ?? 0.01;
  if (members.length === 0) return [];
  for (let cells = options.cells ?? 256; ; cells = Math.max(1, cells >> 1)) {
    const cell = W / cells;
    const groups = new Map<string, number[]>();
    for (const [i, m] of members.entries()) {
      const k = `${Math.floor(m.p[0] / cell)},${Math.floor(m.p[1] / cell)},${Math.floor(m.p[2] / cell)}`;
      const g = groups.get(k);
      if (g) g.push(i); else groups.set(k, [i]);
    }
    if (groups.size > options.maxSplats && cells > 1) continue;
    // In a fixed order (z, then y, then x of the cell), so the tile does not depend on the order of the input.
    const keys = [...groups.keys()].map((k) => k.split(",").map(Number) as [number, number, number])
      .sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]);
    return keys.map((key) => merge(groups.get(key.join(","))!.map((i) => members[i]!), metres ? 1 : W, minScale, metres));
  }
}

function merge(group: readonly Member[], W: number, minScale: number, metres = false): Splat {
  let sw = 0;
  let mx = 0, my = 0, mz = 0;
  let r = 0, g = 0, b = 0, a = 0;
  for (const m of group) {
    sw += m.w;
    mx += m.w * m.p[0]; my += m.w * m.p[1]; mz += m.w * m.p[2];
    r += m.w * m.r; g += m.w * m.g; b += m.w * m.b; a += m.w * m.a;
  }
  const mu: [number, number, number] = [mx / sw, my / sw, mz / sw];
  // The covariance about the mean: the members' own and their scatter (offsets from the mean, so no large numbers cancel).
  let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
  for (const m of group) {
    const d0 = m.p[0] - mu[0], d1 = m.p[1] - mu[1], d2 = m.p[2] - mu[2];
    xx += m.w * (m.cov[0] + d0 * d0); xy += m.w * (m.cov[1] + d0 * d1); xz += m.w * (m.cov[2] + d0 * d2);
    yy += m.w * (m.cov[3] + d1 * d1); yz += m.w * (m.cov[4] + d1 * d2); zz += m.w * (m.cov[5] + d2 * d2);
  }
  xx /= sw; xy /= sw; xz /= sw; yy /= sw; yz /= sw; zz /= sw;
  const { values, vectors } = symmetricEigen3([xx, xy, xz, xy, yy, yz, xz, yz, zz]);
  const col = (j: number): number[] => [vectors[0]![j]!, vectors[1]![j]!, vectors[2]![j]!];
  const c0 = col(0), c1 = col(1);
  let c2 = col(2);
  const det = c0[0]! * (c1[1]! * c2[2]! - c1[2]! * c2[1]!) - c0[1]! * (c1[0]! * c2[2]! - c1[2]! * c2[0]!) + c0[2]! * (c1[0]! * c2[1]! - c1[1]! * c2[0]!);
  if (det < 0) c2 = c2.map((v) => -v);
  const [qw, qx, qy, qz] = quaternionFromAxes(c0, c1, c2);
  const s = values.map((v) => Math.max(minScale, Math.sqrt(Math.max(0, v))));
  const byte = (v: number): number => Math.max(0, Math.min(255, Math.round(v / sw)));
  return {
    x: metres ? mu[0] : Math.min(1 - 1e-9, Math.max(0, mu[0] / W)), y: metres ? mu[1] : Math.min(1 - 1e-9, Math.max(0, mu[1] / W)), z: mu[2],
    sx: s[0]!, sy: s[1]!, sz: s[2]!, qw, qx, qy, qz, r: byte(r), g: byte(g), b: byte(b), a: byte(a),
  };
}

/** D31: keep at most `max` splats, the largest by area (the product of the two largest scales); the order of those kept is unchanged. */
export function keepLargest<T extends { sx: number; sy: number; sz: number }>(splats: readonly T[], max: number): T[] {
  if (splats.length <= max) return [...splats];
  const area = (s: T): number => { const v = [s.sx, s.sy, s.sz].sort((a, b) => b - a); return v[0]! * v[1]!; };
  const order = splats.map((s, i) => [area(s), i] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  const keep = new Set(order.slice(0, max).map(([, i]) => i));
  return splats.filter((_, i) => keep.has(i));
}
