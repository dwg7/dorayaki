/**
 * The metric frame of an EqualTiles (HEALPix face) tile, shared by the builder and the viewer (experiment, stage 1).
 *
 * A tile (order, face, ix, iy) covers face x in [ix, ix+1) / 2^order and y in [iy, iy+1) / 2^order. A Surfel Block of such a
 * tile keeps version 6 as it is: its x, y are the tile-local face coordinates u, v in [0, 1) (u toward north-east, v toward
 * north-west), z, scales and rotations are metres in (east, south, up) as before. Only the placement differs: a tile is a
 * parallelogram on the ground instead of a square, so (u, v) go to metres east and south through a 2 x 2 matrix. The matrix is
 * the affine map fitted at the tile's centre; its error at the corners is what `frameError` reports.
 */
import { EARTH_CIRCUMFERENCE_METRES } from "../tile-geometry.js";
import { xyfToLonLat } from "./healpix.js";

export interface HpxTileAddress {
  readonly order: number;
  readonly face: number;
  readonly ix: number;
  readonly iy: number;
}

export interface HpxFrame {
  /** Web Mercator [0, 1] position of (u, v) = (0, 0) in the affine map. */
  readonly originX: number;
  readonly originY: number;
  /** Metres per Mercator unit at the tile's centre latitude. */
  readonly metresPerUnit: number;
  /** (u, v) -> metres (east, south), column-major: [east per u, south per u, east per v, south per v]. */
  readonly uv: readonly [number, number, number, number];
}

export function lngLatToMercator(lng: number, lat: number): [number, number] {
  return [(lng + 180) / 360, 0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)];
}

/** Mercator position of a point of the tile, by the exact projection. */
export function exactMercator(t: HpxTileAddress, u: number, v: number): [number, number] {
  const n = 2 ** t.order;
  const [lng, lat] = xyfToLonLat(t.face, (t.ix + u) / n, (t.iy + v) / n) as [number, number];
  return lngLatToMercator(lng, lat);
}

export function hpxFrame(t: HpxTileAddress): HpxFrame {
  const n = 2 ** t.order;
  const [, lat] = xyfToLonLat(t.face, (t.ix + 0.5) / n, (t.iy + 0.5) / n) as [number, number];
  const metresPerUnit = EARTH_CIRCUMFERENCE_METRES * Math.cos((lat * Math.PI) / 180);
  const c = exactMercator(t, 0.5, 0.5);
  const e = exactMercator(t, 1, 0.5), w = exactMercator(t, 0, 0.5);
  const nw = exactMercator(t, 0.5, 1), se = exactMercator(t, 0.5, 0);
  const du = [e[0] - w[0], e[1] - w[1]] as const, dv = [nw[0] - se[0], nw[1] - se[1]] as const;
  return {
    originX: c[0] - 0.5 * (du[0] + dv[0]),
    originY: c[1] - 0.5 * (du[1] + dv[1]),
    metresPerUnit,
    uv: [du[0] * metresPerUnit, du[1] * metresPerUnit, dv[0] * metresPerUnit, dv[1] * metresPerUnit],
  };
}

export function uvToMetres(f: HpxFrame, u: number, v: number): [number, number] {
  return [f.uv[0] * u + f.uv[2] * v, f.uv[1] * u + f.uv[3] * v];
}

/**
 * Metres (east, south) from the frame's origin of a point of the tile by the exact projection. A builder that puts these through
 * `metresToUv` stores the position the viewer's affine map turns back into the exact one: the flat frame's error then stays only
 * where the position falls outside the tile's own parallelogram (a band along the edges, worst at the corners).
 */
export function exactMetres(t: HpxTileAddress, f: HpxFrame, u: number, v: number): [number, number] {
  const m = exactMercator(t, u, v);
  return [(m[0] - f.originX) * f.metresPerUnit, (m[1] - f.originY) * f.metresPerUnit];
}

export function metresToUv(f: HpxFrame, east: number, south: number): [number, number] {
  const [a, b, c, d] = f.uv;
  const det = a * d - c * b;
  return [(d * east - c * south) / det, (a * south - b * east) / det];
}

/** Metres between the affine map and the exact projection, the largest over the four corners. */
export function frameError(t: HpxTileAddress): number {
  const f = hpxFrame(t);
  let worst = 0;
  for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const m = exactMercator(t, u, v);
    const [east, south] = uvToMetres(f, u, v);
    worst = Math.max(worst, Math.hypot((m[0] - f.originX) * f.metresPerUnit - east, (m[1] - f.originY) * f.metresPerUnit - south));
  }
  return worst;
}
