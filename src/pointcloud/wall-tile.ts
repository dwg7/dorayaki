/**
 * E083: the building and ground points a z17 tile's inferred walls are made from: its own and those of a margin in its eight
 * neighbors, in the tile's frame. No file access: the caller reads the shards.
 */
import { CLASS_BUILDING, CLASS_GROUND } from "../class-plane.js";
import { tileWidthMetres, type TileAddress } from "../tile-geometry.js";

/** Metres of the neighbors' points a tile sees: a building on an edge is seen whole up to this. */
export const WALL_MARGIN_M = 16;

/** A tile's points, as the shards give them: metres east and south of its corner, height, color 0..1, class slot. */
export type SlotPointReader = (tile: TileAddress, fn: (east: number, south: number, up: number, r: number, g: number, b: number, slot: number) => void) => void;

export function wallPointsOfTile(tile: TileAddress, read: SlotPointReader): { building: number[]; ground: number[] } {
  const building: number[] = [], ground: number[] = [];
  const width = tileWidthMetres(tile);
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const from: TileAddress = { z: tile.z, x: tile.x + dx, y: tile.y + dy };
    // Widths differ between rows by millimetres at z17; the offset to the north row is its own width.
    const east0 = dx * width, south0 = dy < 0 ? -tileWidthMetres(from) : dy * width;
    read(from, (east, south, up, r, g, b, slot) => {
      if (slot !== CLASS_BUILDING && slot !== CLASS_GROUND) return;
      const e = east + east0, s = south + south0;
      if (e < -WALL_MARGIN_M || s < -WALL_MARGIN_M || e > width + WALL_MARGIN_M || s > width + WALL_MARGIN_M) return;
      (slot === CLASS_BUILDING ? building : ground).push(e, s, up, r, g, b);
    });
  }
  return { building, ground };
}
