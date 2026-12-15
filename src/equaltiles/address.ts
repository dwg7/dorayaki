/**
 * An EqualTiles (HEALPix face) tile written as a z/x/y address, so that the viewer's streamer and selection, which only do quadtree
 * arithmetic (children 2x + d, parent x >> 1), work on it unchanged: z = order + 2 (order 15 is near z17 at mid latitudes), and the
 * face is folded into x (x = face * 2^order + ix), which halving keeps: the parent of a tile is on the same face.
 */
import { xyfToLonLat } from "./healpix.js";
import type { HpxTileAddress } from "./frame.js";
import type { TileAddress } from "../tile-geometry.js";

/** The nominal map zoom of an order is order + this. */
export const NOMINAL_ZOOM_OFFSET = 2;

export function toTileAddress(t: HpxTileAddress): TileAddress {
  return { z: t.order + NOMINAL_ZOOM_OFFSET, x: t.face * 2 ** t.order + t.ix, y: t.iy };
}

export function fromTileAddress(t: TileAddress): HpxTileAddress {
  const order = t.z - NOMINAL_ZOOM_OFFSET;
  const n = 2 ** order;
  return { order, face: Math.floor(t.x / n), ix: t.x % n, iy: t.y };
}

/** [lng, lat] of the point (u, v) in [0, 1] of a tile given as a z/x/y address. */
export function hpxTilePoint(t: TileAddress, u: number, v: number): [number, number] {
  const h = fromTileAddress(t);
  const n = 2 ** h.order;
  return xyfToLonLat(h.face, (h.ix + u) / n, (h.iy + v) / n) as [number, number];
}
