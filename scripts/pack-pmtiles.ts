/**
 * E052: pack a directory of Terrarium DEM tiles (`<dir>/<z>/<x>/<y>.png`, as scripts/ground-dem.py writes them) into one PMTiles
 * archive, for a DEM read with range requests from static storage.
 *
 *   npm run pack:dem -- <tiles dir> <out.pmtiles> [--attribution "..."]
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { writePmtilesFile } from "../src/pmtiles-file.js";
import { PmtilesTileType } from "../src/pmtiles.js";
import { tileLatitude, tileLongitude } from "../src/tile-geometry.js";

const args = process.argv.slice(2);
const a = args.indexOf("--attribution");
const attribution = a >= 0 ? args.splice(a, 2)[1]! : "";
const [dir, out] = args;
if (!dir || !out) { console.error('usage: pack-pmtiles <tiles dir> <out.pmtiles> [--attribution "..."]'); process.exit(1); }

const numbered = (d: string, suffix = ""): number[] => readdirSync(d).filter((n) => n.endsWith(suffix) && /^\d+$/.test(n.slice(0, n.length - suffix.length))).map((n) => Number(n.slice(0, n.length - suffix.length)));
const tiles = numbered(dir).flatMap((z) => numbered(join(dir, String(z))).flatMap((x) => numbered(join(dir, String(z), String(x)), ".png").map((y) => ({ z, x, y }))));
if (tiles.length === 0) throw new Error(`${dir}: no <z>/<x>/<y>.png`);
// The bounds: the deepest zoom's tiles (the coarser ones reach further than the data).
const deepest = Math.max(...tiles.map((t) => t.z));
const deep = tiles.filter((t) => t.z === deepest);
const bounds: [number, number, number, number] = [
  Math.min(...deep.map((t) => tileLongitude(t, 0))), Math.min(...deep.map((t) => tileLatitude(t, 1))),
  Math.max(...deep.map((t) => tileLongitude(t, 1))), Math.max(...deep.map((t) => tileLatitude(t, 0))),
];
const bytes = writePmtilesFile(out, tiles.map((t) => ({ ...t, read: () => readFileSync(join(dir, String(t.z), String(t.x), `${t.y}.png`)) })), {
  tileType: PmtilesTileType.Png, bounds, center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2, deepest],
  metadata: { encoding: "terrarium", ...(attribution ? { attribution } : {}) },
});
console.log(`${out}: ${tiles.length} tiles, z${Math.min(...tiles.map((t) => t.z))} to z${deepest}, ${bytes} bytes`);
