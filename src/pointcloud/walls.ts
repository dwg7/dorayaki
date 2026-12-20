/**
 * E083, E084: walls inferred from the roof outline of airborne laser data, which sees roofs and ground and few facades.
 *
 * Deterministic, no random numbers, no learned model, no access to anything but the points given. Steps (all in one tile's frame:
 * metres east and south of its north-west corner, height up; points of a margin around the tile may be given so that a building
 * on an edge is seen whole):
 *
 *  1. a plan grid of building points: a cell's height is its highest point; cells under `minHeight` above the ground are not roof;
 *  2. gaps of one cell are closed, and small holes without a ground point in them are filled (roof dropouts, not courtyards);
 *  3. cells are joined into roof parts where neighbors differ by less than `step`; parts under `minArea` are dropped;
 *  4. the outline of each part is traced along the cell edges and simplified (Douglas-Peucker);
 *  5. along each outline segment, columns of splats every `spacing` metres: from the roof height just inside down to the lower
 *     roof just outside, or to the ground (lowest ground point nearby). A column with no ground point is not built;
 *  6. a splat within `duplicate` metres of an observed building point that lies below the column's top is not built;
 *  7. colors: a placeholder gray, or a weighted mean of observed building and ground points nearby (see `color`).
 *
 * Only the columns whose position lies in [0, width) in both axes are returned, so every column belongs to one tile.
 */
import { splatOfGaussian, type PlacedSplat } from "../gaussian/to-surfels.js";
import { PROVENANCE_WALL_FLAT, PROVENANCE_WALL_NEAR_COLOR } from "../provenance-plane.js";
import { DISC_THICKNESS, quaternionFromAxes } from "../splat.js";

/** Points of one kind, 6 numbers each: east, south, up (metres), red, green, blue (0..1). */
export type WallPoints = ArrayLike<number>;
export const WALL_POINT_STRIDE = 6;

export interface WallOptions {
  /** Plan grid cell, metres (the builder uses the z17 voxel edge). */
  cell: number;
  /** Splat spacing along and up the wall, metres. */
  spacing: number;
  /** Standard deviation of a wall splat in its plane, as a fraction of the spacing: 0.4 closes a square grid at 2 sigma. */
  sigma: number;
  /** A roof cell stands at least this high above the ground. */
  minHeight: number;
  /** Neighboring roof cells belong to one part when their heights differ by less than this. */
  step: number;
  /** Roof parts smaller than this (m²) are dropped. */
  minArea: number;
  /** Holes smaller than this (m²) with no ground point in them are filled. */
  minHole: number;
  /** Outline simplification tolerance, metres. */
  simplify: number;
  /** A wall splat is not built within this of an observed wall point. */
  duplicate: number;
  /** How far the ground under a wall may be searched, metres. */
  groundRadius: number;
  /** "flat": a placeholder gray (method 1). "near": from observed points nearby (method 2). */
  color: "flat" | "near";
  /** "near": observed points within this of a splat are averaged. */
  colorRadius: number;
}

export function wallDefaults(cell: number): WallOptions {
  return {
    cell, spacing: cell, sigma: 0.4, minHeight: 2, step: 2, minArea: 4, minHole: 10, simplify: 1.5 * cell,
    duplicate: 0.5, groundRadius: 10, color: "near", colorRadius: 1.5,
  };
}

export interface WallStats {
  /** Roof parts with an outline column in the tile. */
  parts: number;
  /** Outline columns in the tile. */
  columns: number;
  /** Columns not built because no ground point was near their foot. */
  noGround: number;
  /** Columns not built because the roof outside is as high (a shared wall). */
  shared: number;
  /** Splats not built because an observed wall point was there. */
  duplicates: number;
}

export interface Walls {
  /** x, y in tile units. */
  splats: PlacedSplat[];
  codes: Uint8Array;
  stats: WallStats;
}

const FLAT_GRAY = 160 / 255;

/** Point indices by cell of a uniform grid, for neighborhood queries. */
class PointIndex {
  private readonly map = new Map<number, number[]>();
  constructor(readonly points: WallPoints, private readonly size: number) {
    for (let i = 0; i < points.length; i += WALL_POINT_STRIDE) {
      const k = this.key(Math.floor(points[i]! / size), Math.floor(points[i + 1]! / size));
      const list = this.map.get(k);
      if (list) list.push(i); else this.map.set(k, [i]);
    }
  }
  private key(ix: number, iy: number): number { return (ix + 100000) * 1000000 + (iy + 100000); }
  /** Every point whose plan position is within `r` of (e, s), in a fixed order. */
  around(e: number, s: number, r: number, fn: (i: number, plan2: number) => void): void {
    const { size, points } = this;
    for (let iy = Math.floor((s - r) / size); iy <= Math.floor((s + r) / size); iy++) {
      for (let ix = Math.floor((e - r) / size); ix <= Math.floor((e + r) / size); ix++) {
        for (const i of this.map.get(this.key(ix, iy)) ?? []) {
          const de = points[i]! - e, ds = points[i + 1]! - s;
          if (de * de + ds * ds <= r * r) fn(i, de * de + ds * ds);
        }
      }
    }
  }
}

interface Grid { x0: number; y0: number; w: number; h: number; cell: number }

/** Simplify an open chain (inclusive ends) with Douglas-Peucker; returns the indices kept, without the last. */
function douglasPeucker(pts: ReadonlyArray<readonly [number, number]>, from: number, to: number, tolerance: number, keep: number[]): void {
  const [ax, ay] = pts[from]!, [bx, by] = pts[to % pts.length]!;
  const len = Math.hypot(bx - ax, by - ay);
  let worst = -1, at = -1;
  for (let i = from + 1; i < to; i++) {
    const [px, py] = pts[i]!;
    const d = len > 0 ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len : Math.hypot(px - ax, py - ay);
    if (d > worst) { worst = d; at = i; }
  }
  if (worst > tolerance) {
    douglasPeucker(pts, from, at, tolerance, keep);
    douglasPeucker(pts, at, to, tolerance, keep);
  } else keep.push(from);
}

export function simplifyLoop(loop: ReadonlyArray<readonly [number, number]>, tolerance: number): Array<readonly [number, number]> {
  let far = 0, best = -1;
  for (let i = 1; i < loop.length; i++) {
    const d = Math.hypot(loop[i]![0] - loop[0]![0], loop[i]![1] - loop[0]![1]);
    if (d > best) { best = d; far = i; }
  }
  const keep: number[] = [];
  douglasPeucker(loop, 0, far, tolerance, keep);
  douglasPeucker(loop, far, loop.length, tolerance, keep);
  return keep.map((i) => loop[i]!);
}

/** Closed outlines of the cells of one part, as grid vertices, with the part on the left of the direction of travel (x east, y south). */
function traceOutlines(g: Grid, part: Int32Array, id: number, cells: readonly number[]): Array<Array<[number, number]>> {
  const W = g.w + 1;
  const inside = (i: number, j: number): boolean => i >= 0 && j >= 0 && i < g.w && j < g.h && part[j * g.w + i] === id;
  const edges = new Map<number, number[]>(); // start vertex -> end vertices
  const starts: number[] = [];
  const add = (ax: number, ay: number, bx: number, by: number): void => {
    const a = ay * W + ax;
    const list = edges.get(a);
    if (list) list.push(by * W + bx); else { edges.set(a, [by * W + bx]); starts.push(a); }
  };
  for (const c of cells) {
    const i = c % g.w, j = (c - i) / g.w;
    if (!inside(i, j - 1)) add(i + 1, j, i, j); // north side, westward
    if (!inside(i - 1, j)) add(i, j, i, j + 1); // west side, southward
    if (!inside(i, j + 1)) add(i, j + 1, i + 1, j + 1); // south side, eastward
    if (!inside(i + 1, j)) add(i + 1, j + 1, i + 1, j); // east side, northward
  }
  starts.sort((a, b) => a - b);
  const loops: Array<Array<[number, number]>> = [];
  const take = (from: number, came: number): number | undefined => {
    const list = edges.get(from);
    if (!list || list.length === 0) return undefined;
    let k = 0;
    if (list.length > 1 && came >= 0) {
      // Where two cells touch at a corner: turn toward the part (left in the walking frame), which keeps the loops simple.
      const dx = (from % W) - (came % W), dy = Math.floor(from / W) - Math.floor(came / W);
      k = list.findIndex((to) => (to % W) - (from % W) === dy && Math.floor(to / W) - Math.floor(from / W) === -dx);
      if (k < 0) k = 0;
    }
    return list.splice(k, 1)[0];
  };
  for (const start of starts) {
    for (;;) {
      let at = start, came = -1;
      const loop: Array<[number, number]> = [];
      for (;;) {
        const next = take(at, came);
        if (next === undefined) break;
        loop.push([at % W, Math.floor(at / W)]);
        came = at; at = next;
        if (at === start) break;
      }
      if (loop.length === 0) break;
      loops.push(loop);
    }
  }
  return loops;
}

export function inferWalls(building: WallPoints, ground: WallPoints, width: number, options: WallOptions): Walls {
  const { cell, spacing } = options;
  const stats: WallStats = { parts: 0, columns: 0, noGround: 0, shared: 0, duplicates: 0 };
  const splats: PlacedSplat[] = [];
  const empty = (): Walls => ({ splats, codes: new Uint8Array(splats.length), stats });
  if (building.length === 0) return empty();

  let minE = Infinity, maxE = -Infinity, minS = Infinity, maxS = -Infinity;
  for (let i = 0; i < building.length; i += WALL_POINT_STRIDE) {
    minE = Math.min(minE, building[i]!); maxE = Math.max(maxE, building[i]!);
    minS = Math.min(minS, building[i + 1]!); maxS = Math.max(maxS, building[i + 1]!);
  }
  const x0 = Math.floor(minE / cell) - 2, y0 = Math.floor(minS / cell) - 2;
  const g: Grid = { x0, y0, w: Math.floor(maxE / cell) - x0 + 3, h: Math.floor(maxS / cell) - y0 + 3, cell };
  const N = g.w * g.h;
  const cellOf = (e: number, s: number): number => {
    const i = Math.floor(e / cell) - g.x0, j = Math.floor(s / cell) - g.y0;
    return i >= 0 && j >= 0 && i < g.w && j < g.h ? j * g.w + i : -1;
  };

  const groundIndex = new PointIndex(ground, 4);
  /** The lowest ground point in the nearest ring (2 m steps) that holds one, within `groundRadius`. */
  const groundAt = (e: number, s: number): number | undefined => {
    for (let r = 2; ; r = Math.min(options.groundRadius, r + 2)) {
      let low = Infinity;
      groundIndex.around(e, s, r, (i) => { low = Math.min(low, ground[i + 2]!); });
      if (low < Infinity) return low;
      if (r >= options.groundRadius) return undefined;
    }
  };

  // 1. Roof cells.
  const top = new Float64Array(N).fill(-Infinity);
  for (let i = 0; i < building.length; i += WALL_POINT_STRIDE) {
    const c = cellOf(building[i]!, building[i + 1]!);
    top[c] = Math.max(top[c]!, building[i + 2]!);
  }
  for (let c = 0; c < N; c++) {
    if (top[c] === -Infinity) continue;
    const x = (c % g.w + g.x0 + 0.5) * cell, y = (Math.floor(c / g.w) + g.y0 + 0.5) * cell;
    const low = groundAt(x, y);
    if (low !== undefined && top[c]! - low < options.minHeight) top[c] = -Infinity;
  }

  // 2. Close one-cell gaps (dilate, then erode), then fill small holes without ground in them.
  const near = (c: number, fn: (n: number) => void): void => {
    const i = c % g.w, j = Math.floor(c / g.w);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const a = i + di, b = j + dj;
      if ((di || dj) && a >= 0 && b >= 0 && a < g.w && b < g.h) fn(b * g.w + a);
    }
  };
  const grown = Float64Array.from(top);
  for (let c = 0; c < N; c++) if (top[c] === -Infinity) near(c, (n) => { grown[c] = Math.max(grown[c]!, top[n]!); });
  const closed = Float64Array.from(top);
  for (let c = 0; c < N; c++) {
    if (top[c] !== -Infinity || grown[c] === -Infinity) continue;
    let all = true;
    near(c, (n) => { if (grown[n] === -Infinity) all = false; });
    if (all) closed[c] = grown[c]!;
  }
  const hasGround = new Uint8Array(N);
  for (let i = 0; i < ground.length; i += WALL_POINT_STRIDE) {
    const c = cellOf(ground[i]!, ground[i + 1]!);
    if (c >= 0) hasGround[c] = 1;
  }
  const four = (c: number, fn: (n: number) => void): void => {
    const i = c % g.w, j = Math.floor(c / g.w);
    if (j > 0) fn(c - g.w);
    if (i > 0) fn(c - 1);
    if (i < g.w - 1) fn(c + 1);
    if (j < g.h - 1) fn(c + g.w);
  };
  const seen = new Uint8Array(N);
  for (let start = 0; start < N; start++) {
    if (seen[start] || closed[start] !== -Infinity) continue;
    const hole = [start];
    let open = false, grounded = false, rim = -Infinity;
    seen[start] = 1;
    for (let k = 0; k < hole.length; k++) {
      const c = hole[k]!;
      const i = c % g.w, j = Math.floor(c / g.w);
      if (i === 0 || j === 0 || i === g.w - 1 || j === g.h - 1) open = true;
      if (hasGround[c]) grounded = true;
      four(c, (n) => {
        if (closed[n] !== -Infinity) rim = Math.max(rim, closed[n]!);
        else if (!seen[n]) { seen[n] = 1; hole.push(n); }
      });
    }
    if (!open && !grounded && hole.length * cell * cell < options.minHole) for (const c of hole) closed[c] = rim;
  }

  // 3. Roof parts.
  const part = new Int32Array(N).fill(-1);
  const parts: number[][] = [];
  for (let start = 0; start < N; start++) {
    if (part[start] !== -1 || closed[start] === -Infinity) continue;
    const id = parts.length;
    const cells = [start];
    part[start] = id;
    for (let k = 0; k < cells.length; k++) {
      const c = cells[k]!;
      four(c, (n) => {
        if (part[n] === -1 && closed[n] !== -Infinity && Math.abs(closed[n]! - closed[c]!) < options.step) { part[n] = id; cells.push(n); }
      });
    }
    parts.push(cells);
  }
  const kept = parts.map((cells) => cells.length * cell * cell >= options.minArea);
  for (let c = 0; c < N; c++) if (part[c]! >= 0 && !kept[part[c]!]) { part[c] = -1; closed[c] = -Infinity; }

  // 4 to 7. Outlines and columns.
  const buildingIndex = new PointIndex(building, Math.max(1, options.colorRadius));
  const groundColorIndex = new PointIndex(ground, Math.max(1, options.colorRadius));
  const codes: number[] = [];
  const sigma = options.sigma * spacing;
  const meanColor = (index: PointIndex, e: number, s: number, r: number, accept: (up: number) => boolean): [number, number, number] | undefined => {
    let n = 0, red = 0, green = 0, blue = 0;
    index.around(e, s, r, (i) => {
      if (!accept(index.points[i + 2]!)) return;
      n++; red += index.points[i + 3]!; green += index.points[i + 4]!; blue += index.points[i + 5]!;
    });
    return n > 0 ? [red / n, green / n, blue / n] : undefined;
  };
  const colorAt = (e: number, s: number, z: number, foot: number, roof: number): { color: [number, number, number]; code: number } => {
    const flat = { color: [FLAT_GRAY, FLAT_GRAY, FLAT_GRAY] as [number, number, number], code: PROVENANCE_WALL_FLAT };
    if (options.color === "flat") return flat;
    const R = options.colorRadius;
    let w = 0, red = 0, green = 0, blue = 0;
    for (const index of [buildingIndex, groundColorIndex]) {
      index.around(e, s, R, (i, plan2) => {
        const dz = index.points[i + 2]! - z;
        const d2 = plan2 + dz * dz;
        if (d2 > R * R) return;
        const q = 1 / (d2 + 0.05);
        w += q; red += q * index.points[i + 3]!; green += q * index.points[i + 4]!; blue += q * index.points[i + 5]!;
      });
    }
    if (w > 0) return { color: [red / w, green / w, blue / w], code: PROVENANCE_WALL_NEAR_COLOR };
    // Nothing observed near this height: blend the eave's color and the foot's by height.
    const eave = meanColor(buildingIndex, e, s, R, (up) => up > roof - 1);
    const base = meanColor(groundColorIndex, e, s, 2 * R, () => true);
    if (!eave && !base) return flat;
    const a = eave ?? base!, b = base ?? eave!;
    const t = roof > foot ? (z - foot) / (roof - foot) : 1;
    return { color: [0, 1, 2].map((k) => b[k]! + (a[k]! - b[k]!) * t) as [number, number, number], code: PROVENANCE_WALL_NEAR_COLOR };
  };

  for (let id = 0; id < parts.length; id++) {
    if (!kept[id]) continue;
    const before = stats.columns;
    for (const loop of traceOutlines(g, part, id, parts[id]!)) {
      const poly = simplifyLoop(loop.map(([i, j]) => [(i + g.x0) * cell, (j + g.y0) * cell] as const), options.simplify);
      for (let p = 0; p < poly.length; p++) {
        const [ax, ay] = poly[p]!, [bx, by] = poly[(p + 1) % poly.length]!;
        const length = Math.hypot(bx - ax, by - ay);
        if (length === 0) continue;
        // Unit direction (east, south) and outward normal: the part is on the left, seen with north up.
        const tx = (bx - ax) / length, ty = (by - ay) / length;
        const nx = -ty, ny = tx;
        const columns = Math.max(1, Math.round(length / spacing));
        for (let k = 0; k < columns; k++) {
          const u = ((k + 0.5) / columns) * length;
          const e = ax + tx * u, s = ay + ty * u;
          if (!(e >= 0 && e < width && s >= 0 && s < width)) continue;
          stats.columns++;
          let roof: number | undefined;
          for (let d = 1; d <= 3 && roof === undefined; d++) {
            const c = cellOf(e - nx * cell * d * 0.9, s - ny * cell * d * 0.9);
            if (c >= 0 && part[c] === id) roof = closed[c]!;
          }
          if (roof === undefined) continue;
          let beyond = -1;
          for (let d = 1; d <= 3; d++) {
            const c = cellOf(e + nx * cell * d * 0.9, s + ny * cell * d * 0.9);
            if (c < 0 || part[c] !== id) { beyond = c; break; }
          }
          const ground0 = groundAt(e + nx * cell, s + ny * cell);
          let foot: number | undefined;
          if (beyond >= 0 && part[beyond]! >= 0) {
            // Another roof part outside: down to it, or nothing when it is as high or higher.
            if (closed[beyond]! > roof - options.step) { stats.shared++; continue; }
            foot = closed[beyond]!;
          } else foot = ground0;
          if (foot === undefined) { stats.noGround++; continue; }
          const height = roof - foot;
          if (height < 1) continue;
          const rows = Math.max(1, Math.round(height / spacing));
          for (let j = 0; j < rows; j++) {
            const z = foot + ((j + 0.5) / rows) * height;
            let observed = false;
            if (options.duplicate > 0) {
              buildingIndex.around(e, s, options.duplicate, (i, plan2) => {
                const up = building[i + 2]!;
                if (up < roof - spacing && plan2 + (up - z) ** 2 <= options.duplicate ** 2) observed = true;
              });
            }
            if (observed) { stats.duplicates++; continue; }
            const { color, code } = colorAt(e, s, z, foot, roof);
            // East-north-up: the wall's tangent, up, and its normal.
            const t: [number, number, number] = [tx, -ty, 0];
            const upAxis: [number, number, number] = [0, 0, 1];
            const normal: [number, number, number] = [t[1], -t[0], 0];
            splats.push(splatOfGaussian({
              position: [e, -s, z], scales: [sigma, sigma, sigma * DISC_THICKNESS],
              rotation: quaternionFromAxes(t, upAxis, normal), color, opacity: 242 / 255,
            }, e / width, s / width));
            codes.push(code);
          }
        }
      }
    }
    if (stats.columns > before) stats.parts++;
  }
  return { splats, codes: Uint8Array.from(codes), stats };
}
