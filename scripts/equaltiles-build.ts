/**
 * EqualTiles stage 1 (experiment): the splats of a LAS file at one HEALPix order, one Surfel Block (version 6, MLT frame 0xD0)
 * per tile, written as <out>/{order}/{face}/{ix}/{iy}.mlt with an index.json. Finest level only: no lower orders, no selection.
 * The merge recipe is the z17 one of the Midtown build; the per-tile splat target and cap are scaled by the tile's area.
 *
 *   npm run equaltiles:build -- <file.las> <utm zone> <out dir> [order 15] [cell metres 0.905]
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { encodeSurfelBlock } from "../src/surfel-block.js";
import { wrapSurfelBlock } from "../src/mlt-frame.js";
import { splatOfGaussian } from "../src/gaussian/to-surfels.js";
import { readLas } from "../src/pointcloud/las.js";
import { VoxelAccumulator } from "../src/pointcloud/voxel-accumulator.js";
import { adaptiveGaussians } from "../src/pointcloud/adaptive.js";
import { keepLargest } from "../src/pointcloud/pyramid.js";
import { zoneToLatLng, type Zone } from "../src/geodesy/transverse-mercator.js";
import { frameError, hpxFrame, metresToUv, uvToMetres } from "../src/equaltiles/frame.js";
import { lonLatToXYF } from "../src/equaltiles/healpix.js";

const [input, zoneName, out, orderArg, cellArg] = process.argv.slice(2);
if (!input || !zoneName || !out) throw new Error("usage: equaltiles-build <file.las> <utm zone> <out dir> [order] [cell metres]");
const zone = zoneName as Zone;
const order = Number(orderArg ?? 15);
const cell = Number(cellArg ?? 0.905);
const n = 2 ** order;
/** The z17 recipe's numbers, per square metre of a z17 tile at Midtown (231.67 m wide). */
const Z17_AREA = 231.66623 ** 2;
const TILE_AREA = (4 * Math.PI * 6378137 ** 2) / (12 * 4 ** order);
const TARGET = Math.floor((100000 * TILE_AREA) / Z17_AREA);
const CAP = Math.floor(((2000000 - 72) / 12) * (TILE_AREA / Z17_AREA));

const las = readLas(readFileSync(input));
if (!las.rgb) throw new Error("the LAS file has no color");
const tileOf = new Int32Array(las.count);
const fu = new Float64Array(las.count), fv = new Float64Array(las.count);
const ids = new Map<string, number>();
const tiles: { face: number; ix: number; iy: number; count: number }[] = [];
for (let i = 0; i < las.count; i++) {
  const g = zoneToLatLng(zone, las.y[i]!, las.x[i]!);
  const p = lonLatToXYF(g.lng, g.lat);
  const ix = Math.floor(p.x * n), iy = Math.floor(p.y * n);
  const key = `${p.face}/${ix}/${iy}`;
  let id = ids.get(key);
  if (id === undefined) { id = tiles.length; ids.set(key, id); tiles.push({ face: p.face, ix, iy, count: 0 }); }
  tiles[id]!.count++;
  tileOf[i] = id;
  fu[i] = p.x * n - ix;
  fv[i] = p.y * n - iy;
}
// Point indices grouped by tile.
const start = new Int32Array(tiles.length + 1);
tiles.forEach((t, i) => (start[i + 1] = start[i]! + t.count));
const next = start.slice(0, tiles.length);
const grouped = new Int32Array(las.count);
for (let i = 0; i < las.count; i++) grouped[next[tileOf[i]!]!++] = i;

const listed: { face: number; ix: number; iy: number; splats: number; bytes: number }[] = [];
let worstFrame = 0;
for (let id = 0; id < tiles.length; id++) {
  const t = tiles[id]!;
  const address = { order, face: t.face, ix: t.ix, iy: t.iy };
  const frame = hpxFrame(address);
  worstFrame = Math.max(worstFrame, frameError(address));
  const acc = new VoxelAccumulator(cell, 16, 0);
  for (let j = start[id]!; j < start[id + 1]!; j++) {
    const i = grouped[j]!;
    const [east, south] = uvToMetres(frame, fu[i]!, fv[i]!);
    acc.add(east, -south, las.z[i]!, (las.rgb[i * 3]! >> 8) / 255, (las.rgb[i * 3 + 1]! >> 8) / 255, (las.rgb[i * 3 + 2]! >> 8) / 255, -1);
  }
  const base = { maxLevel: 3, thickness: 0.2, colorTolerance: 0.2, sparseSupport: 0 };
  let result = adaptiveGaussians(acc, base);
  if (result.gaussians.length > TARGET) result = adaptiveGaussians(acc, { ...base, thickness: 0.4, colorTolerance: 0.2 * Math.SQRT2 });
  let splats = result.gaussians.map((g) => {
    const [u, v] = metresToUv(frame, g.position[0], -g.position[1]);
    const inside = (a: number) => Math.min(Math.max(a, 0), 1 - 1e-7);
    return splatOfGaussian(g, inside(u), inside(v));
  });
  if (splats.length > CAP) splats = keepLargest(splats, CAP);
  const bytes = wrapSurfelBlock(encodeSurfelBlock(splats));
  mkdirSync(`${out}/${order}/${t.face}/${t.ix}`, { recursive: true });
  writeFileSync(`${out}/${order}/${t.face}/${t.ix}/${t.iy}.mlt`, bytes);
  listed.push({ face: t.face, ix: t.ix, iy: t.iy, splats: splats.length, bytes: bytes.byteLength });
}
const total = (k: "splats" | "bytes") => listed.reduce((s, t) => s + t[k], 0);
writeFileSync(`${out}/index.json`, JSON.stringify({ scheme: "healpix-face", order, cellMetres: cell, tiles: listed }));
console.log(JSON.stringify({
  points: las.count, order, tiles: listed.length, faces: [...new Set(listed.map((t) => t.face))], splats: total("splats"), bytes: total("bytes"),
  maxTileBytes: Math.max(...listed.map((t) => t.bytes)), tileAreaM2: Math.round(TILE_AREA), target: TARGET, cap: CAP, worstFrameErrorMetres: worstFrame,
}));
