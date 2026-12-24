/**
 * E069, E070 (experiment): the splats of LAS files on EqualTiles (HEALPix face) tiles, one Surfel Block (version 6, MLT frame 0xD0) per
 * tile, at every order from <min order> to 15, packed as one PMTiles archive per face (z = order, x = ix, y = iy).
 *
 *   npm run equaltiles:build -- <file.las[,file2.las ...]> <zone> <out dir> <name> [min order 9]
 *
 * <zone>: a UTM zone (utm18n, utm55s, ...), or a bare number 1 to 19 for a JGD2011 plane rectangular zone of Japan.
 *
 * Writes <out>/{order}/{face}/{ix}/{iy}.mlt, <out>/finest.json (the finest order's tiles), <out>/face{f}.pmtiles and
 * <out>/index.json (the catalog of EqualTiles SPEC.md, which the viewer opens), and <out>/bundle.equat: the same tiles as one file
 * (src/equaltiles/equat.ts). `DORAYAKI_EQ_OUTPUT=faces|equat|both` (default both) chooses which. The points are first scattered to one shard per finest tile; a tile of any order is then
 * built from the shards under it, so memory follows voxels, not points. The merge recipe is the Midtown z17 build's: the voxel edge doubles
 * per order down, and the splat target and the z17 cap are scaled by the tile's area. With the flat per-tile frame alone (src/equaltiles/frame.ts)
 * orders under 9 would be off by more than a pixel at a tile corner; the reader corrects that (frame.ts `frameWarp`).
 *
 * x, y are the face coordinates at every order (D37): merging is done in the metres of the tile's flat frame and turned back by its inverse.
 * `DORAYAKI_ATTRIBUTION` is written into the archives and the manifest. `DORAYAKI_NOCOLOR=drop` leaves out the points under 3 m whose LAS color
 * is exactly 65535 in all three channels (no color, as in build:tiled). `DORAYAKI_MIN_Z=<m>` leaves out the points below that height (D34),
 * from the local ground too; the final JSON gives the lowest splat of each order. The width of a z17 tile, which the voxel edge, the splat target and the cap
 * follow, is taken at the centre latitude of the points (`DORAYAKI_Z17_WIDTH` sets it in metres: 231.66623 is the Midtown value of E069 and E070).
 */
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { crc32, gzipSync } from "node:zlib";
import { decodeSurfelBlock, encodeSurfelBlock, type Splat } from "../src/surfel-block.js";
import { extractSurfelBlocks, wrapSurfelBlock } from "../src/mlt-frame.js";
import { splatOfGaussian, type Gaussian } from "../src/gaussian/to-surfels.js";
import { readLas } from "../src/pointcloud/las.js";
import { VoxelAccumulator } from "../src/pointcloud/voxel-accumulator.js";
import { adaptiveGaussians } from "../src/pointcloud/adaptive.js";
import { keepLargest, memberOf, mergeMembers } from "../src/pointcloud/pyramid.js";
import { colorMatcher, GroundGrid, sheetCode, sheetProject, type ColorMatchTable } from "../src/pointcloud/color-match.js";
import { colorOffsetter, type ColorOffsetTable } from "../src/pointcloud/color-offsets.js";
import { zoneToLatLng, type Zone } from "../src/geodesy/transverse-mercator.js";
import { EARTH_CIRCUMFERENCE_METRES } from "../src/tile-geometry.js";
import { frameError, hpxFrame, lngLatToMercator, metresToUv, uvToMetres } from "../src/equaltiles/frame.js";
import { lonLatToXYF, latitudeMode, setLatitudeMode } from "../src/equaltiles/geo.js";
import { equatMetadata, EQUAT_FILE, faceFileName, healpixMetadata, makeCatalog, type CatalogFace } from "../src/equaltiles/catalog.js";
import { writeEquatFile } from "../src/equaltiles/equat-file.js";
import { inputSignature, sliceSetProblem, type ShardFile } from "../src/equaltiles/build-ledger.js";
import { writePmtilesFile } from "../src/pmtiles-file.js";
import { PmtilesCompression, PmtilesTileType } from "../src/pmtiles.js";

const [inputs, zoneName, out, name, minOrderArg] = process.argv.slice(2);
if (!inputs || !zoneName || !out || !name) throw new Error("usage: equaltiles-build <file.las[,...]> <zone> <out dir> <name> [min order] (zone: utm18n, utm55s, ...; a bare number 1 to 19 is a Japanese plane rectangular zone)");
const zone: Zone = Number.isFinite(Number(zoneName)) ? Number(zoneName) : zoneName;
/** E079: the tile boundaries are drawn on the authalic latitude, as EqualTiles SPEC.md defines them (src/equaltiles/geo.ts); DORAYAKI_EQ_LATITUDE=geodetic builds the old way, as the earlier trials. Every phase must be run with the same value. */
if (process.env.DORAYAKI_EQ_LATITUDE && !["geodetic", "authalic"].includes(process.env.DORAYAKI_EQ_LATITUDE)) throw new Error("DORAYAKI_EQ_LATITUDE: geodetic or authalic");
setLatitudeMode(process.env.DORAYAKI_EQ_LATITUDE || "authalic");
const dropNoColor = process.env.DORAYAKI_NOCOLOR === "drop";
if (process.env.DORAYAKI_NOCOLOR && !dropNoColor) throw new Error("DORAYAKI_NOCOLOR: only drop is implemented here");
/** D34: points below this height (metres) are left out, as in build:tiled. */
const minZ = process.env.DORAYAKI_MIN_Z ? Number(process.env.DORAYAKI_MIN_Z) : undefined;
if (minZ !== undefined && !Number.isFinite(minZ)) throw new Error("DORAYAKI_MIN_Z: a height in metres");
/** E077: the color work of build:tiled at scatter: DORAYAKI_COLOR_MATCH (E033), then DORAYAKI_COLOR_OFFSETS (E051) with DORAYAKI_COLOR_CODES (the build's list of sheet codes, one a line: a sheet's index in the table). */
const colorMatchTable: ColorMatchTable | undefined = process.env.DORAYAKI_COLOR_MATCH ? JSON.parse(readFileSync(process.env.DORAYAKI_COLOR_MATCH, "utf8")) as ColorMatchTable : undefined;
const colorOffsets = process.env.DORAYAKI_COLOR_OFFSETS ? ((path) => {
  const table = JSON.parse(readFileSync(path, "utf8")) as ColorOffsetTable;
  const bytes = readFileSync(`${path.replace(/[^/]*$/, "")}${table.field.file}`);
  return { table, field: new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
})(process.env.DORAYAKI_COLOR_OFFSETS) : undefined;
const sheetCodes = process.env.DORAYAKI_COLOR_CODES ? readFileSync(process.env.DORAYAKI_COLOR_CODES, "utf8").split("\n").map((l) => l.trim()).filter((l) => l !== "") : [];
if (colorOffsets && sheetCodes.length === 0) throw new Error("DORAYAKI_COLOR_OFFSETS needs DORAYAKI_COLOR_CODES");
const ORDER = 15;
const minOrder = Number(minOrderArg ?? 9);
/** E077: orders below this one are made from their four children's splats as written (D30), not from the points again. Default: all from points. */
const PYRAMID_BELOW = Number(process.env.DORAYAKI_PYRAMID_BELOW ?? (process.env.EQ_PHASE && process.env.EQ_PHASE !== "all" ? 13 : 0));
const N = 2 ** ORDER;
const attribution = process.env.DORAYAKI_ATTRIBUTION ?? "";
const OUTPUT = process.env.DORAYAKI_EQ_OUTPUT || "both";
if (!["faces", "equat", "both"].includes(OUTPUT)) throw new Error(`DORAYAKI_EQ_OUTPUT: faces, equat or both, not ${OUTPUT}`);
/** The z17 recipe's numbers follow the width of a z17 tile (231.67 m at Midtown, voxel edge 0.905 m); set after the scatter, from the centre latitude. */
let Z17_WIDTH = 0, CELL = 0, AREA_RATIO = 0, CAP = 0;
const FACE_NAMES = ["N0", "N1", "N2", "N3", "E0", "E1", "E2", "E3", "S0", "S1", "S2", "S3"];
/** A shard record: u, v in the finest tile and height as float32, then r, g, b. */
const RECORD = 15;

// Phases (E078): EQ_PHASE=all (default: everything in this process), scatter (the inputs into shards, one file per sheet and tile, a sheet done once its
// marker is written: restartable, any number of processes on different inputs), tiles (EQ_SLICE=i/n: the orders from DORAYAKI_PYRAMID_BELOW up, the
// groups of tiles of that order dealt to n processes), pyramid (the lower orders from the children's splats, the archive). EQ_WORK is the shard directory.
const PHASE = process.env.EQ_PHASE ?? "all";
if (!["all", "scatter", "tiles", "pyramid"].includes(PHASE)) throw new Error(`EQ_PHASE: all, scatter, tiles or pyramid, not ${PHASE}`);
const [SLICE, SLICES] = (process.env.EQ_SLICE ?? "0/1").split("/").map(Number) as [number, number];
const work = process.env.EQ_WORK ?? `${out}/.shards`;
if (PHASE === "all") {
  rmSync(work, { recursive: true, force: true });
  rmSync(`${out}/.listed`, { recursive: true, force: true }); // the shards are written again, so nothing listed from the old ones counts
}
mkdirSync(`${work}/.done`, { recursive: true });
// The shards are addressed on one latitude: a work directory keeps which, so that a resumed build cannot mix the two.
const latitudeFile = `${work}/.latitude`;
if (existsSync(latitudeFile)) {
  const was = readFileSync(latitudeFile, "utf8").trim();
  if (was !== latitudeMode()) throw new Error(`${work} was scattered on the ${was} latitude: set DORAYAKI_EQ_LATITUDE=${was}, or start a new work directory`);
} else {
  if (readdirSync(`${work}/.done`).length > 0 && !process.env.DORAYAKI_EQ_LATITUDE) throw new Error(`${work} has shards from before the latitude was recorded: set DORAYAKI_EQ_LATITUDE to the one they were scattered with`);
  writeFileSync(latitudeFile, `${latitudeMode()}\n`);
}
// DORAYAKI_SHARD_HASH=1: each shard file ends in the CRC-32 of its records, and the tile jobs check it: a disk that returns other bytes without an error
// stops the build instead of going into the tiles. It does not see an error made before the hash (reading the LAS, computing the records).
const SHARD_HASH = process.env.DORAYAKI_SHARD_HASH === "1";
const HASH_BYTES = 4;
/** The records of a shard file, checked against its trailing hash if it has one (or must have one). */
function readShard(path: string): Buffer {
  const file = readFileSync(path);
  const body = file.length - HASH_BYTES;
  if (body >= 0 && body % RECORD === 0) {
    if (crc32(file.subarray(0, body)) !== file.readUInt32LE(body)) throw new Error(`${path}: the records do not match their hash`);
    return file.subarray(0, body);
  }
  if (SHARD_HASH || file.length % RECORD !== 0) throw new Error(`${path}: not a whole shard file (${file.length} bytes)`);
  return file;
}
const baseOf = (input: string): string => input.replace(/^.*\//, "").replace(/\.las$/i, "");
if (PHASE === "all" || PHASE === "scatter") for (const input of inputs.split(",")) {
  const doneFile = `${work}/.done/${baseOf(input)}.json`;
  if (existsSync(doneFile)) {
    // Shards and marker are named after the file alone: another file of the same name must not pass as done.
    const { input: was, minZ: wasMinZ } = JSON.parse(readFileSync(doneFile, "utf8")) as { input: string; minZ?: number };
    if (wasMinZ !== minZ) throw new Error(`${input}: scattered into ${work} with DORAYAKI_MIN_Z=${wasMinZ ?? "(none)"}, now ${minZ ?? "(none)"}; use the same, or a new work directory`);
    if (resolve(was) !== resolve(input)) throw new Error(`${input}: ${was} was scattered under the same name into ${work}; rename one of them, or start a new work directory`);
    console.error(`scattered before: ${input}`);
    continue;
  }
  const las = readLas(readFileSync(input));
  if (!las.rgb) throw new Error(`${input}: the LAS file has no color`);
  let dropped = 0, belowMinZ = 0;
  const bounds: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const chunks = new Map<string, number[]>();
  const fu = new Float64Array(las.count), fv = new Float64Array(las.count);
  const cr = new Uint8Array(las.count * 3);
  // E033, E051: the sheet's project's colors brought to the reference project's by height class, then the sheet's offset and the regional field.
  const project = colorMatchTable ? sheetProject(input, colorMatchTable) : undefined;
  const match = colorMatchTable ? colorMatcher(colorMatchTable, project) : undefined;
  const sheetIndex2 = colorOffsets ? (sheetCodes.includes(baseOf(input)) ? sheetCodes.indexOf(baseOf(input)) : sheetCodes.indexOf(sheetCode(input))) : -1; // `<CODE>-<project>` entries of the list (E049) are named so
  if (colorOffsets && sheetIndex2 < 0) throw new Error(`${input}: not in ${process.env.DORAYAKI_COLOR_CODES}`);
  let ground: GroundGrid | undefined;
  if (match || colorOffsets) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < las.count; i++) { x0 = Math.min(x0, las.x[i]!); x1 = Math.max(x1, las.x[i]!); y0 = Math.min(y0, las.y[i]!); y1 = Math.max(y1, las.y[i]!); }
    ground = new GroundGrid(x0, y0, x1, y1);
    for (let i = 0; i < las.count; i++) if (minZ === undefined || las.z[i]! >= minZ) ground.add(las.x[i]!, las.y[i]!, las.z[i]!);
    ground.finish();
  }
  let offsetAt: { tx: number; ty: number; f: ReturnType<typeof colorOffsetter> } | undefined;
  for (let i = 0; i < las.count; i++) {
    if (minZ !== undefined && las.z[i]! < minZ) { belowMinZ++; continue; }
    if (dropNoColor && las.z[i]! < 3 && las.rgb[i * 3] === 65535 && las.rgb[i * 3 + 1] === 65535 && las.rgb[i * 3 + 2] === 65535) { dropped++; continue; }
    const g = zoneToLatLng(zone, las.y[i]!, las.x[i]!);
    bounds[0] = Math.min(bounds[0], g.lng); bounds[1] = Math.min(bounds[1], g.lat);
    bounds[2] = Math.max(bounds[2], g.lng); bounds[3] = Math.max(bounds[3], g.lat);
    let r = las.rgb[i * 3]! >> 8, gg = las.rgb[i * 3 + 1]! >> 8, b = las.rgb[i * 3 + 2]! >> 8;
    const above = ground ? ground.above(las.x[i]!, las.y[i]!, las.z[i]!) : 0;
    if (match) [r, gg, b] = match(r, gg, b, above);
    if (colorOffsets) {
      const [mx, my] = lngLatToMercator(g.lng, g.lat);
      const fx = mx * 2 ** 17, fy = my * 2 ** 17, tx = Math.floor(fx), ty = Math.floor(fy);
      if (!offsetAt || offsetAt.tx !== tx || offsetAt.ty !== ty) offsetAt = { tx, ty, f: colorOffsetter(colorOffsets.table, colorOffsets.field, tx, ty, 1) };
      [r, gg, b] = offsetAt.f(sheetIndex2, fx - tx, fy - ty, above, r, gg, b);
    }
    cr[i * 3] = r; cr[i * 3 + 1] = gg; cr[i * 3 + 2] = b;
    const p = lonLatToXYF(g.lng, g.lat);
    const ix = Math.min(N - 1, Math.floor(p.x * N)), iy = Math.min(N - 1, Math.floor(p.y * N));
    const key = `${p.face}_${ix}_${iy}`;
    let list = chunks.get(key);
    if (!list) { list = []; chunks.set(key, list); }
    list.push(i);
    fu[i] = p.x * N - ix;
    fv[i] = p.y * N - iy;
  }
  for (const [key, list] of chunks) {
    const buf = Buffer.alloc(list.length * RECORD);
    list.forEach((i, j) => {
      const o = j * RECORD;
      buf.writeFloatLE(fu[i]!, o);
      buf.writeFloatLE(fv[i]!, o + 4);
      buf.writeFloatLE(las.z[i]!, o + 8);
      for (let c = 0; c < 3; c++) buf[o + 12 + c] = cr[i * 3 + c]!;
    });
    mkdirSync(`${work}/${key}`, { recursive: true });
    const path = `${work}/${key}/${baseOf(input)}.bin`;
    if (SHARD_HASH) {
      const hash = Buffer.alloc(HASH_BYTES);
      hash.writeUInt32LE(crc32(buf), 0);
      writeFileSync(path, Buffer.concat([buf, hash]));
    } else writeFileSync(path, buf);
  }
  const points = las.count - dropped - belowMinZ;
  writeFileSync(doneFile, JSON.stringify({ input, points, dropped, ...(minZ !== undefined ? { minZ, belowMinZ } : {}), bounds }));
  console.error(`scattered ${input}: ${points} points${dropNoColor ? ` (${dropped} without color left out)` : ""}${minZ !== undefined ? ` (${belowMinZ} below ${minZ} m left out)` : ""}`);
}
if (PHASE === "scatter") process.exit(0);

// What the scatter left: the points and bounds of the sheets done, the shards (finest tiles) and the files in each.
let points = 0;
const bounds: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
for (const f of readdirSync(`${work}/.done`)) {
  const d = JSON.parse(readFileSync(`${work}/.done/${f}`, "utf8")) as { points: number; bounds: number[] };
  if (d.points === 0) continue;
  points += d.points;
  bounds[0] = Math.min(bounds[0], d.bounds[0]!); bounds[1] = Math.min(bounds[1], d.bounds[1]!);
  bounds[2] = Math.max(bounds[2], d.bounds[2]!); bounds[3] = Math.max(bounds[3], d.bounds[3]!);
}
if (points === 0) throw new Error("no point was kept");
console.error(`${points} points, longitude ${bounds[0].toFixed(5)} to ${bounds[2].toFixed(5)}, latitude ${bounds[1].toFixed(5)} to ${bounds[3].toFixed(5)} (check that this is the place of the data)`);
const shards = new Map<string, { face: number; ix: number; iy: number; files: string[] }>();
for (const key of readdirSync(work)) {
  if (key.startsWith(".")) continue;
  const [face, ix, iy] = key.split("_").map(Number) as [number, number, number];
  shards.set(key, { face, ix, iy, files: readdirSync(`${work}/${key}`) });
}
{
  const lat = (bounds[1] + bounds[3]) / 2;
  Z17_WIDTH = Number(process.env.DORAYAKI_Z17_WIDTH) || (EARTH_CIRCUMFERENCE_METRES * Math.cos((lat * Math.PI) / 180)) / 2 ** 17;
  CELL = (Z17_WIDTH / 512) * 2;
  AREA_RATIO = (4 * Math.PI * 6378137 ** 2) / (12 * 4 ** ORDER) / Z17_WIDTH ** 2;
  CAP = Math.floor(((2000000 - 72) / 12) * AREA_RATIO);
  console.error(`z17 tile width ${Z17_WIDTH.toFixed(3)} m, voxel edge ${CELL.toFixed(3)} m, area ratio ${AREA_RATIO.toFixed(3)}, cap ${CAP} splats, ${shards.size} shards`);
}

/** The splats of one tile of `order`, from the finest shards under it. */
function buildTile(order: number, face: number, ix: number, iy: number, under: readonly { key: string; ix: number; iy: number; files: string[] }[]): Splat[] {
  const d = ORDER - order;
  const k = 2 ** d;
  const addr = { order, face, ix, iy };
  const frame = hpxFrame(addr);
  const acc = new VoxelAccumulator(CELL * k, 16, 0);
  for (const s of under) {
    const dx = s.ix - ix * k, dy = s.iy - iy * k;
    for (const file of s.files) for (let buf = readShard(`${work}/${s.key}/${file}`), o = 0; o < buf.length; o += RECORD) {
      const pu = (dx + buf.readFloatLE(o)) / k, pv = (dy + buf.readFloatLE(o + 4)) / k;
      const [east, south] = uvToMetres(frame, pu, pv);
      acc.add(east, -south, buf.readFloatLE(o + 8), buf[o + 12]! / 255, buf[o + 13]! / 255, buf[o + 14]! / 255, -1);
    }
  }
  const target = Math.floor((d <= 1 ? 100000 : 160000) * AREA_RATIO);
  let gaussians: Gaussian[] = [];
  // The finest order loosens its merge at most 2x (E035); the lower ones as far as their target needs.
  for (const s of d === 0 ? [1, 2] : [1, 2, 4, 8, 16, 32, 64]) {
    gaussians = adaptiveGaussians(acc, { maxLevel: 3, thickness: 0.2 * s, colorTolerance: Math.min(1, 0.2 * Math.sqrt(s)), sparseSupport: 0 }).gaussians;
    if (gaussians.length <= target) break;
  }
  if (d > 0) {
    const minLong = (2 * Z17_WIDTH * k) / 512; // E027: under 2 px at the order's own zoom
    gaussians = gaussians.filter((g) => 4 * Math.max(...g.scales) >= minLong);
  }
  const inside = (a: number): number => Math.min(Math.max(a, 0), 1 - 1e-7);
  const splats = gaussians.map((g) => {
    const [u, v] = metresToUv(frame, g.position[0], -g.position[1]);
    return splatOfGaussian(g, inside(u), inside(v));
  });
  return d === 0 && splats.length > CAP ? keepLargest(splats, CAP) : splats;
}

/** E077: the tile of `order` from the splats of its children on disk (the order above), merged by moments in metres of this tile's frame. */
function pyramidTile(order: number, face: number, ix: number, iy: number, kids: readonly Listed[]): Splat[] {
  const addr = { order, face, ix, iy };
  const frame = hpxFrame(addr);
  const members = kids.flatMap((c) => {
    const splats = extractSurfelBlocks(new Uint8Array(readFileSync(`${out}/${c.order}/${c.face}/${c.ix}/${c.iy}.mlt`))).flatMap((b) => decodeSurfelBlock(b));
    return splats.map((sp) => {
      // The child's face coordinates are half the parent's, offset by which child it is.
      const [e, s] = uvToMetres(frame, (c.ix - 2 * ix + sp.x) / 2, (c.iy - 2 * iy + sp.y) / 2);
      return memberOf(sp, e, s);
    });
  });
  const target = Math.floor((order === ORDER - 1 ? 100000 : 160000) * AREA_RATIO);
  const inside = (a: number): number => Math.min(Math.max(a, 0), 1 - 1e-7);
  return mergeMembers(members, Z17_WIDTH * 2 ** (ORDER - order), { maxSplats: target }, true).map((sp) => {
    const [u, v] = metresToUv(frame, sp.x, sp.y);
    return { ...sp, x: inside(u), y: inside(v) };
  });
}

/** What a tile built from points depends on, besides the points. */
function recipe(): Record<string, string | number> {
  return { latitude: latitudeMode(), order: ORDER, lowest: Math.max(minOrder, PYRAMID_BELOW), cell: CELL, areaRatio: AREA_RATIO, cap: CAP };
}
function shardFilesOf(of: readonly { key: string; files: string[] }[]): ShardFile[] {
  return of.flatMap((s) => s.files.map((file) => {
    const st = statSync(`${work}/${s.key}/${file}`);
    return { name: `${s.key}/${file}`, size: st.size, mtimeMs: st.mtimeMs };
  }));
}

interface Listed { order: number; face: number; ix: number; iy: number; splats: number; bytes: number; low?: number }
let listed: Listed[] = [];
let worstFrame = 0;
const listedDir = `${out}/.listed`;
function writeTile(order: number, face: number, ix: number, iy: number, splats: Splat[]): void {
  worstFrame = Math.max(worstFrame, frameError({ order, face, ix, iy }));
  if (splats.length === 0) return;
  const bytes = wrapSurfelBlock(encodeSurfelBlock(splats));
  mkdirSync(`${out}/${order}/${face}/${ix}`, { recursive: true });
  writeFileSync(`${out}/${order}/${face}/${ix}/${iy}.mlt`, bytes);
  listed.push({ order, face, ix, iy, splats: splats.length, bytes: bytes.byteLength, low: splats.reduce((m, s) => Math.min(m, s.z), Infinity) });
}
// The orders from points: ORDER down to the lowest of them. The shards are dealt in groups, those under one tile of that lowest order.
const lowPoints = Math.max(minOrder, PYRAMID_BELOW);
if (PHASE === "all" || PHASE === "tiles") {
  const groups = new Map<string, { face: number; shards: { key: string; ix: number; iy: number; files: string[] }[] }>();
  const kg = 2 ** (ORDER - lowPoints);
  for (const [key, sh] of shards) {
    const gx = Math.floor(sh.ix / kg), gy = Math.floor(sh.iy / kg);
    const id = `${sh.face}_${gx}_${gy}`;
    const g = groups.get(id) ?? { face: sh.face, shards: [] };
    g.shards.push({ key, ix: sh.ix, iy: sh.iy, files: sh.files });
    groups.set(id, g);
  }
  let done = 0;
  // E080: a journal per slice, one line a finished group (its id, the tiles it listed, the worst frame error): a stopped slice goes on after the last
  // finished group (the tiles of a group that was cut off are written again, the same bytes) instead of from the start, and its listing is not lost.
  const mine = [...groups.keys()].filter((id) => { const [gx, gy] = id.split("_").slice(1).map(Number) as [number, number]; return (((gx * 73856093) ^ (gy * 19349663)) >>> 0) % SLICES === SLICE; });
  mkdirSync(listedDir, { recursive: true });
  const journal = `${listedDir}/slice-${SLICE}-of-${SLICES}.journal`;
  const sigOf = (g: { shards: { key: string; files: string[] }[] }): string => inputSignature(recipe(), shardFilesOf(g.shards));
  // A listing left by an earlier run of this slice must not pass for this one if this one stops.
  rmSync(`${listedDir}/slice-${SLICE}-of-${SLICES}.json`, { force: true });
  const finished = new Set<string>();
  if (existsSync(journal)) {
    for (const line of readFileSync(journal, "utf8").split("\n")) {
      if (line === "") continue;
      let j: { id: string; sig?: string; listed: Listed[]; worstFrame: number };
      try { j = JSON.parse(line); } catch { break; } // a line cut off by the stop: the group after the last whole line is done again
      const g = groups.get(j.id);
      if (!g || finished.has(j.id) || j.sig !== sigOf(g)) continue; // built from other shards or another recipe: built again
      finished.add(j.id); for (const t of j.listed) listed.push(t); worstFrame = Math.max(worstFrame, j.worstFrame);
    }
    done = finished.size;
  }
  console.error(`slice ${SLICE}/${SLICES}: ${mine.length} groups, ${finished.size} finished before`);
  for (const [id, g] of groups) {
    const [gx, gy] = id.split("_").slice(1).map(Number) as [number, number];
    if ((((gx * 73856093) ^ (gy * 19349663)) >>> 0) % SLICES !== SLICE) continue;
    if (finished.has(id)) continue;
    const listedBefore = listed.length;
    for (let order = ORDER; order >= lowPoints; order--) {
      const k = 2 ** (ORDER - order);
      const tiles = new Map<string, { ix: number; iy: number; under: typeof g.shards }>();
      for (const sh of g.shards) {
        const ix = Math.floor(sh.ix / k), iy = Math.floor(sh.iy / k);
        const t = tiles.get(`${ix}_${iy}`) ?? { ix, iy, under: [] };
        t.under.push(sh);
        tiles.set(`${ix}_${iy}`, t);
      }
      for (const t of tiles.values()) writeTile(order, g.face, t.ix, t.iy, buildTile(order, g.face, t.ix, t.iy, t.under));
    }
    appendFileSync(journal, JSON.stringify({ id, sig: sigOf(g), listed: listed.slice(listedBefore), worstFrame }) + "\n");
    if (++done % 100 === 0) console.error(`${done} of ${mine.length} groups of order ${lowPoints} tiles built (${listed.length} tiles)`);
  }
  console.error(`slice ${SLICE}/${SLICES}: ${done} groups, ${listed.length} tiles`);
  if (PHASE === "tiles") {
    mkdirSync(listedDir, { recursive: true });
    writeFileSync(`${listedDir}/slice-${SLICE}-of-${SLICES}.json`, JSON.stringify({ sig: inputSignature(recipe(), shardFilesOf([...shards].map(([key, sh]) => ({ key, files: sh.files })))), listed, worstFrame }));
    process.exit(0);
  }
}
if (PHASE === "pyramid") {
  listed = []; worstFrame = 0;
  const names = readdirSync(listedDir).filter((n) => n.endsWith(".json"));
  const problem = sliceSetProblem(names);
  if (problem) throw new Error(`${listedDir}: ${problem}; run EQ_PHASE=tiles for every slice (and remove listings of an older run) first`);
  const sigNow = inputSignature(recipe(), shardFilesOf([...shards].map(([key, sh]) => ({ key, files: sh.files }))));
  for (const f of names) {
    const d = JSON.parse(readFileSync(`${listedDir}/${f}`, "utf8")) as { sig?: string; listed: Listed[]; worstFrame: number };
    // equaltiles:take lists tiles without shards and without a signature.
    if (d.sig !== undefined && d.sig !== sigNow) throw new Error(`${listedDir}/${f}: built from other shards or another recipe than ${work} holds now; run EQ_PHASE=tiles again`);
    for (const t of d.listed) listed.push(t); // not push(...list): a spread of more than about 120,000 throws a RangeError (Nagasaki has 174,000 tiles of orders 13 to 15)
    worstFrame = Math.max(worstFrame, d.worstFrame);
  }
  console.error(`${listed.length} tiles from the slices`);
}
// E077: the orders below are made from their four children's tiles as written (D30).
for (let order = lowPoints - 1; order >= minOrder; order--) {
  const kidsOf = new Map<string, Listed[]>();
  for (const c of listed) if (c.order === order + 1) {
    const id = `${c.face}_${c.ix >> 1}_${c.iy >> 1}`;
    const l = kidsOf.get(id); if (l) l.push(c); else kidsOf.set(id, [c]);
  }
  for (const [id, kids] of kidsOf) {
    const [face, ix, iy] = id.split("_").map(Number) as [number, number, number];
    writeTile(order, face, ix, iy, pyramidTile(order, face, ix, iy, kids));
  }
  console.error(`order ${order}: ${kidsOf.size} tiles`);
}
if (PHASE === "all") rmSync(work, { recursive: true, force: true });

const tileFile = (t: Listed): string => `${out}/${t.order}/${t.face}/${t.ix}/${t.iy}.mlt`;
const internal = { compression: PmtilesCompression.Gzip, compress: (b: Uint8Array) => new Uint8Array(gzipSync(b)) };
const faces = [...new Set(listed.map((t) => t.face))].sort((a, b) => a - b);
const made = new Date();
const faceList: CatalogFace[] = [];
if (OUTPUT !== "equat") for (const face of faces) {
  const file = faceFileName(face);
  const inFace = listed.filter((t) => t.face === face);
  writePmtilesFile(`${out}/${file}`, inFace.map((t) => ({ z: t.order, x: t.ix, y: t.iy, read: () => new Uint8Array(readFileSync(tileFile(t))) })), {
    tileType: PmtilesTileType.Mlt, bounds, center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2, ORDER], internal,
    metadata: { name: `${name} ${FACE_NAMES[face]}`, attribution, healpix: healpixMetadata(face, latitudeMode()) },
  });
  faceList.push({ face, file, tiles: inFace.length, bytes: statSync(`${out}/${file}`).size });
}
const catalog = (list: CatalogFace[]) => makeCatalog({ made, attribution, latitude: latitudeMode(), minOrder, maxOrder: ORDER, bounds, faces: list });
if (OUTPUT !== "equat") writeFileSync(`${out}/index.json`, JSON.stringify(catalog(faceList), null, 2) + "\n");
let equatBytes = 0;
if (OUTPUT !== "faces") {
  const whole = catalog([]);
  equatBytes = writeEquatFile(`${out}/${EQUAT_FILE}`, listed.map((t) => ({
    face: t.face, order: t.order, ix: t.ix, iy: t.iy, length: t.bytes, read: () => new Uint8Array(readFileSync(tileFile(t))),
  })), {
    metadata: equatMetadata(name, { ...whole, tiles: listed.length }), bounds, center: whole.center,
    tileType: PmtilesTileType.Mlt, internal,
  });
}
const archiveBytes = faceList.reduce((s, f) => s + f.bytes, 0);
writeFileSync(`${out}/finest.json`, JSON.stringify({ scheme: "healpix-face", order: ORDER, cellMetres: CELL, tiles: listed.filter((t) => t.order === ORDER) }));
const perOrder = Object.fromEntries([...new Set(listed.map((t) => t.order))].map((o) => {
  const l = listed.filter((t) => t.order === o);
  const lows = l.flatMap((t) => (t.low === undefined ? [] : [t.low]));
  return [o, { tiles: l.length, splats: l.reduce((s, t) => s + t.splats, 0), bytes: l.reduce((s, t) => s + t.bytes, 0), maxBytes: l.reduce((m, t) => Math.max(m, t.bytes), 0), ...(lows.length > 0 ? { lowestMetres: lows.reduce((m, z) => Math.min(m, z), Infinity) } : {}) }];
}));
console.log(JSON.stringify({ points, faces: faceList.map((f) => f.file), tiles: listed.length, archiveBytes, equatBytes, worstFrameErrorMetres: worstFrame, perOrder }));
