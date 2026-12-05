/**
 * E061 (prototype, `?sizes=<url>`): the stored size of every tile of an archive, known before any tile is loaded, so that the
 * budgeted selection (mixed-selection.ts) counts a tile at its size instead of a guess (E056, E060). Experimental, not a format
 * of Dorayaki's tiles: a side file made by `npm run pack:sizes` for one archive; a new archive needs a new table.
 *
 * Bytes: "DSZ1", unit (uint32 LE), count (uint32 LE), then `count` PMTiles tile ids in ascending order as LEB128 differences, then
 * `count` bytes: each tile's size in units, rounded up. A tile the table lacks is not in the archive.
 */
import { zxyToTileId } from "pmtiles";
import type { TileAddress } from "../../src/tile-geometry.js";

const MAGIC = [0x44, 0x53, 0x5a, 0x31];
const HEADER = 12;
/** The smallest unit; larger only when the largest tile would not fit in one byte. */
export const SIZE_UNIT = 8192;

export function encodeSizeTable(tiles: readonly { id: number; bytes: number }[]): Uint8Array {
  const sorted = [...tiles].sort((a, b) => a.id - b.id);
  const unit = Math.max(SIZE_UNIT, Math.ceil(sorted.reduce((n, t) => Math.max(n, t.bytes), 0) / 255));
  const deltas: number[] = [];
  let previous = 0;
  sorted.forEach((t, i) => {
    if (!Number.isSafeInteger(t.id) || t.id < 0 || (i > 0 && t.id === previous)) throw new Error(`size table: bad or repeated tile id ${t.id}`);
    let d = t.id - previous;
    previous = t.id;
    for (; d >= 128; d = Math.floor(d / 128)) deltas.push((d % 128) | 128); // tile ids pass 2^32: no bit shifts
    deltas.push(d);
  });
  const out = new Uint8Array(HEADER + deltas.length + sorted.length);
  out.set(MAGIC);
  const view = new DataView(out.buffer);
  view.setUint32(4, unit, true);
  view.setUint32(8, sorted.length, true);
  out.set(deltas, HEADER);
  sorted.forEach((t, i) => { out[HEADER + deltas.length + i] = Math.ceil(t.bytes / unit); });
  return out;
}

export interface SizeTable {
  tiles: number;
  /** The tile's size in bytes, rounded up to the table's unit; 0 for a tile the archive lacks. */
  get(t: TileAddress): number;
}

export function decodeSizeTable(bytes: Uint8Array): SizeTable {
  if (bytes.length < HEADER || MAGIC.some((m, i) => bytes[i] !== m)) throw new Error("size table: not a size table");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const unit = view.getUint32(4, true), count = view.getUint32(8, true);
  if (unit === 0 || count > (bytes.length - HEADER) / 2) throw new Error("size table: bad unit or count");
  const ids: number[] = [];
  let at = HEADER, id = 0;
  for (let i = 0; i < count; i++) {
    let d = 0, scale = 1, b: number;
    do {
      b = bytes[at++] ?? -1;
      if (b < 0 || scale > 2 ** 49) throw new Error("size table: truncated or malformed tile id");
      d += (b & 127) * scale;
      scale *= 128;
    } while (b & 128);
    id += d;
    ids.push(id);
  }
  if (bytes.length - at !== count) throw new Error("size table: length does not match the count");
  const sizes = new Map(ids.map((k, i) => [k, bytes[at + i]! * unit]));
  return { tiles: count, get: (t) => sizes.get(zxyToTileId(t.z, t.x, t.y)) ?? 0 };
}
