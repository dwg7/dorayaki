/**
 * E051: color corrections applied by the tile job, on top of the E033 project match already in the shards: an offset in CIELAB for each
 * sheet by height class (estimated from the colors of neighboring cells of different sheets), plus a weak regional field on a grid of
 * 2 x 2 cells of a fifth of a z17 tile (about 100 m). The tables are written by scripts/color-seams/export.py. No file access here.
 */
import { heightClass, labToSrgb, srgbToLab } from "./color-match.js";

/** The z17 tile is cut into this many cells a side for the field's grid (the cells of the E051 statistics). */
export const CELLS_PER_TILE = 5;
/** Field cells are this many of those cells a side. */
export const CELLS_PER_FIELD_CELL = 2;

export interface ColorOffsetTable {
  version: 1;
  /** The field grid: its first cell (global field-cell indices), size, and the Lab units of one step of its signed bytes. */
  field: { x0: number; y0: number; width: number; height: number; unit: number; file: string };
  /** By shard file index (the sheet's place in the build's list): ground L a b, in-between L a b, raised L a b. */
  sheets: number[][];
}

const CLASS_AT = { ground: 0, all: 3, raised: 6 } as const;

/**
 * The correction for the points of one z17 tile: (sheet index, east and south in metres from the tile's north-west corner, height above
 * the local ground, r, g, b in 0 to 255) -> corrected r, g, b. A point whose offset and field are all zero keeps its bytes.
 * `field` holds `height * width * 3` signed bytes, rows from north to south.
 */
export function colorOffsetter(table: ColorOffsetTable, field: Int8Array, tileX: number, tileY: number, tileWidth: number):
  (sheet: number, east: number, south: number, aboveGround: number, r: number, g: number, b: number) => [number, number, number] {
  if (table.version !== 1) throw new Error(`color offsets: unknown version ${String(table.version)}`);
  const { x0, y0, width, height, unit } = table.field;
  if (field.length !== width * height * 3) throw new Error(`color offsets: the field holds ${field.length} values, not ${width * height * 3}`);
  const cell = (v: number): number => Math.min(CELLS_PER_TILE - 1, Math.max(0, Math.floor((v / tileWidth) * CELLS_PER_TILE)));
  return (sheet, east, south, aboveGround, r, g, b) => {
    const s = table.sheets[sheet];
    if (!s) throw new Error(`color offsets: no entry for sheet index ${sheet} (the table is older than the shards)`);
    const at = CLASS_AT[heightClass(aboveGround)];
    const fx = Math.floor((tileX * CELLS_PER_TILE + cell(east)) / CELLS_PER_FIELD_CELL) - x0;
    const fy = Math.floor((tileY * CELLS_PER_TILE + cell(south)) / CELLS_PER_FIELD_CELL) - y0;
    const k = fx >= 0 && fy >= 0 && fx < width && fy < height ? (fy * width + fx) * 3 : -1;
    const dL = s[at]! + (k < 0 ? 0 : field[k]! * unit), da = s[at + 1]! + (k < 0 ? 0 : field[k + 1]! * unit), db = s[at + 2]! + (k < 0 ? 0 : field[k + 2]! * unit);
    if (dL === 0 && da === 0 && db === 0) return [r, g, b];
    const lab = srgbToLab(r, g, b);
    return labToSrgb(lab[0] + dL, lab[1] + da, lab[2] + db);
  };
}
