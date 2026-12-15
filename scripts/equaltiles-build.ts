/**
 * E069, E070 (experiment): the splats of LAS files on EqualTiles (HEALPix face) tiles, one Surfel Block (version 6, MLT frame 0xD0) per
 * tile, at every order from <min order> to 15, packed as one PMTiles archive per face (z = order, x = ix, y = iy).
 *
 *   npm run equaltiles:build -- <file.las[,file2.las ...]> <utm zone> <out dir> <name> [min order 9]
 *
 * Writes <out>/{order}/{face}/{ix}/{iy}.mlt, <out>/finest.json (the finest order's tiles), <out>/face{f}.pmtiles and
 * <out>/index.json (the catalog of EqualTiles SPEC.md, which the viewer opens). The points are first scattered to one shard per finest tile; a tile of any order is then
 * built from the shards under it, so memory follows voxels, not points. The merge recipe is the Midtown z17 build's: the voxel edge doubles
 * per order down, and the splat target and the z17 cap are scaled by the tile's area. With the flat per-tile frame alone (src/equaltiles/frame.ts)
 * orders under 9 would be off by more than a pixel at a tile corner: from order 12 down (E073) positions go through the exact projection first.
 *
 * Below order 13 (`EXACT_BELOW`) a point is placed by the exact projection, not by the tile's flat frame (E073), so orders under 9 can be built (try min order 6).
 * `DORAYAKI_ATTRIBUTION` is written into the archives and the manifest. `DORAYAKI_NOCOLOR=drop` leaves out the points under 3 m whose LAS color
 * is exactly 65535 in all three channels (no color, as in build:tiled). The width of a z17 tile, which the voxel edge, the splat target and the cap
 * follow, is taken at the centre latitude of the points (`DORAYAKI_Z17_WIDTH` sets it in metres: 231.66623 is the Midtown value of E069 and E070).
 */
import { appendFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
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
import { exactMetres, frameError, hpxFrame, lngLatToMercator, metresToUv, uvToMetres } from "../src/equaltiles/frame.js";
import { lonLatToXYF } from "../src/equaltiles/healpix.js";
import { faceFileName, healpixMetadata, makeCatalog, type CatalogFace } from "../src/equaltiles/catalog.js";
import { writePmtilesFile } from "../src/pmtiles-file.js";
import { PmtilesCompression, PmtilesTileType } from "../src/pmtiles.js";

const [inputs, zoneName, out, name, minOrderArg] = process.argv.slice(2);
if (!inputs || !zoneName || !out || !name) throw new Error("usage: equaltiles-build <file.las[,...]> <utm zone> <out dir> <name> [min order]");
const zone: Zone = Number.isFinite(Number(zoneName)) ? Number(zoneName) : zoneName;
const dropNoColor = process.env.DORAYAKI_NOCOLOR === "drop";
if (process.env.DORAYAKI_NOCOLOR && !dropNoColor) throw new Error("DORAYAKI_NOCOLOR: only drop is implemented here");
/** E074: the color work of build:tiled at scatter: DORAYAKI_COLOR_MATCH (E033), then DORAYAKI_COLOR_OFFSETS (E051) with DORAYAKI_COLOR_CODES (the build's list of sheet codes, one a line: a sheet's index in the table). */
const colorMatchTable: ColorMatchTable | undefined = process.env.DORAYAKI_COLOR_MATCH ? JSON.parse(readFileSync(process.env.DORAYAKI_COLOR_MATCH, "utf8")) as ColorMatchTable : undefined;
const colorOffsets = process.env.DORAYAKI_COLOR_OFFSETS ? ((path) => {
  const table = JSON.parse(readFileSync(path, "utf8")) as ColorOffsetTable;
  const bytes = readFileSync(`${path.replace(/[^/]*$/, "")}${table.field.file}`);
  return { table, field: new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
})(process.env.DORAYAKI_COLOR_OFFSETS) : undefined;
const sheetCodes = process.env.DORAYAKI_COLOR_CODES ? readFileSync(process.env.DORAYAKI_COLOR_CODES, "utf8").split("\n").map((l) => l.trim()).filter((l) => l !== "") : [];
if (colorOffsets && sheetCodes.length === 0) throw new Error("DORAYAKI_COLOR_OFFSETS needs DORAYAKI_COLOR_CODES");
const ORDER = 15;
const EXACT_BELOW = 13;
const minOrder = Number(minOrderArg ?? 9);
/** E074: orders below this one are made from their four children's splats as written (D30), not from the points again. Default: all from points. */
const PYRAMID_BELOW = Number(process.env.DORAYAKI_PYRAMID_BELOW ?? 0);
const N = 2 ** ORDER;
const attribution = process.env.DORAYAKI_ATTRIBUTION ?? "";
/** The z17 recipe's numbers follow the width of a z17 tile (231.67 m at Midtown, voxel edge 0.905 m); set after the scatter, from the centre latitude. */
let Z17_WIDTH = 0, CELL = 0, AREA_RATIO = 0, CAP = 0;
const FACE_NAMES = ["N0", "N1", "N2", "N3", "E0", "E1", "E2", "E3", "S0", "S1", "S2", "S3"];
/** A shard record: u, v in the finest tile and height as float32, then r, g, b. */
const RECORD = 15;

// Scatter: one shard per finest tile.
const work = `${out}/.shards`;
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const shards = new Map<string, { face: number; ix: number; iy: number }>();
let points = 0;
const bounds: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
for (const input of inputs.split(",")) {
  const las = readLas(readFileSync(input));
  if (!las.rgb) throw new Error(`${input}: the LAS file has no color`);
  let dropped = 0;
  const chunks = new Map<string, number[]>();
  const fu = new Float64Array(las.count), fv = new Float64Array(las.count);
  const cr = new Uint8Array(las.count * 3);
  // E033, E051: the sheet's project's colors brought to the reference project's by height class, then the sheet's offset and the regional field.
  const project = colorMatchTable ? sheetProject(input, colorMatchTable) : undefined;
  const match = colorMatchTable ? colorMatcher(colorMatchTable, project) : undefined;
  const sheetIndex2 = colorOffsets ? sheetCodes.indexOf(sheetCode(input)) : -1;
  if (colorOffsets && sheetIndex2 < 0) throw new Error(`${input}: not in ${process.env.DORAYAKI_COLOR_CODES}`);
  let ground: GroundGrid | undefined;
  if (match || colorOffsets) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < las.count; i++) { x0 = Math.min(x0, las.x[i]!); x1 = Math.max(x1, las.x[i]!); y0 = Math.min(y0, las.y[i]!); y1 = Math.max(y1, las.y[i]!); }
    ground = new GroundGrid(x0, y0, x1, y1);
    for (let i = 0; i < las.count; i++) ground.add(las.x[i]!, las.y[i]!, las.z[i]!);
    ground.finish();
  }
  let offsetAt: { tx: number; ty: number; f: ReturnType<typeof colorOffsetter> } | undefined;
  for (let i = 0; i < las.count; i++) {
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
    if (!list) { list = []; chunks.set(key, list); if (!shards.has(key)) shards.set(key, { face: p.face, ix, iy }); }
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
    appendFileSync(`${work}/${key}`, buf);
  }
  points += las.count - dropped;
  console.error(`scattered ${input}: ${las.count - dropped} points${dropNoColor ? ` (${dropped} without color left out)` : ""}`);
}
if (points === 0) throw new Error("no point was kept");
{
  const lat = (bounds[1] + bounds[3]) / 2;
  Z17_WIDTH = Number(process.env.DORAYAKI_Z17_WIDTH) || (EARTH_CIRCUMFERENCE_METRES * Math.cos((lat * Math.PI) / 180)) / 2 ** 17;
  CELL = (Z17_WIDTH / 512) * 2;
  AREA_RATIO = (4 * Math.PI * 6378137 ** 2) / (12 * 4 ** ORDER) / Z17_WIDTH ** 2;
  CAP = Math.floor(((2000000 - 72) / 12) * AREA_RATIO);
  console.error(`z17 tile width ${Z17_WIDTH.toFixed(3)} m, voxel edge ${CELL.toFixed(3)} m, area ratio ${AREA_RATIO.toFixed(3)}, cap ${CAP} splats`);
}

/** The splats of one tile of `order`, from the finest shards under it. */
function buildTile(order: number, face: number, ix: number, iy: number, under: readonly { key: string; ix: number; iy: number }[]): Splat[] {
  const d = ORDER - order;
  const k = 2 ** d;
  const addr = { order, face, ix, iy };
  const frame = hpxFrame(addr);
  // E073: below order 13 the flat frame is off by 0.05 px or more at a tile corner (it doubles per order down): positions go in by the exact projection.
  const exact = order < EXACT_BELOW;
  const acc = new VoxelAccumulator(CELL * k, 16, 0);
  for (const s of under) {
    const buf = readFileSync(`${work}/${s.key}`);
    const dx = s.ix - ix * k, dy = s.iy - iy * k;
    for (let o = 0; o < buf.length; o += RECORD) {
      const pu = (dx + buf.readFloatLE(o)) / k, pv = (dy + buf.readFloatLE(o + 4)) / k;
      const [east, south] = exact ? exactMetres(addr, frame, pu, pv) : uvToMetres(frame, pu, pv);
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

/** E074: the tile of `order` from the splats of its children on disk (the order above), merged by moments in metres of this tile's frame. */
function pyramidTile(order: number, face: number, ix: number, iy: number, kids: readonly Listed[]): Splat[] {
  const addr = { order, face, ix, iy };
  const frame = hpxFrame(addr);
  const members = kids.flatMap((c) => {
    const cf = hpxFrame({ order: c.order, face: c.face, ix: c.ix, iy: c.iy });
    const splats = extractSurfelBlocks(new Uint8Array(readFileSync(`${out}/${c.order}/${c.face}/${c.ix}/${c.iy}.mlt`))).flatMap((b) => decodeSurfelBlock(b));
    return splats.map((sp) => {
      const [e, s] = uvToMetres(cf, sp.x, sp.y); // where the viewer puts it
      return memberOf(sp, (cf.originX + e / cf.metresPerUnit - frame.originX) * frame.metresPerUnit, (cf.originY + s / cf.metresPerUnit - frame.originY) * frame.metresPerUnit);
    });
  });
  const target = Math.floor((order === ORDER - 1 ? 100000 : 160000) * AREA_RATIO);
  const inside = (a: number): number => Math.min(Math.max(a, 0), 1 - 1e-7);
  return mergeMembers(members, Z17_WIDTH * 2 ** (ORDER - order), { maxSplats: target }, true).map((sp) => {
    const [u, v] = metresToUv(frame, sp.x, sp.y);
    return { ...sp, x: inside(u), y: inside(v) };
  });
}

interface Listed { order: number; face: number; ix: number; iy: number; splats: number; bytes: number }
const listed: Listed[] = [];
let worstFrame = 0;
for (let order = ORDER; order >= minOrder; order--) {
  const k = 2 ** (ORDER - order);
  const fromKids = order < PYRAMID_BELOW;
  const tiles = new Map<string, { face: number; ix: number; iy: number; under: { key: string; ix: number; iy: number }[] }>();
  const kidsOf = new Map<string, Listed[]>();
  if (fromKids) {
    for (const c of listed) if (c.order === order + 1) {
      const id = `${c.face}_${c.ix >> 1}_${c.iy >> 1}`;
      kidsOf.set(id, [...(kidsOf.get(id) ?? []), c]);
      if (!tiles.has(id)) tiles.set(id, { face: c.face, ix: c.ix >> 1, iy: c.iy >> 1, under: [] });
    }
  } else for (const [key, s] of shards) {
    const ix = Math.floor(s.ix / k), iy = Math.floor(s.iy / k);
    const id = `${s.face}_${ix}_${iy}`;
    const t = tiles.get(id) ?? { face: s.face, ix, iy, under: [] };
    t.under.push({ key, ix: s.ix, iy: s.iy });
    tiles.set(id, t);
  }
  for (const t of tiles.values()) {
    worstFrame = Math.max(worstFrame, frameError({ order, face: t.face, ix: t.ix, iy: t.iy }));
    const splats = fromKids ? pyramidTile(order, t.face, t.ix, t.iy, kidsOf.get(`${t.face}_${t.ix}_${t.iy}`)!) : buildTile(order, t.face, t.ix, t.iy, t.under);
    if (splats.length === 0) continue;
    const bytes = wrapSurfelBlock(encodeSurfelBlock(splats));
    mkdirSync(`${out}/${order}/${t.face}/${t.ix}`, { recursive: true });
    writeFileSync(`${out}/${order}/${t.face}/${t.ix}/${t.iy}.mlt`, bytes);
    listed.push({ order, face: t.face, ix: t.ix, iy: t.iy, splats: splats.length, bytes: bytes.byteLength });
  }
  console.error(`order ${order}: ${tiles.size} tiles`);
}
rmSync(work, { recursive: true, force: true });

const faceList: CatalogFace[] = [];
for (const face of [...new Set(listed.map((t) => t.face))].sort((a, b) => a - b)) {
  const file = faceFileName(face);
  const inFace = listed.filter((t) => t.face === face);
  writePmtilesFile(`${out}/${file}`, inFace.map((t) => ({
    z: t.order, x: t.ix, y: t.iy, read: () => new Uint8Array(readFileSync(`${out}/${t.order}/${t.face}/${t.ix}/${t.iy}.mlt`)),
  })), {
    tileType: PmtilesTileType.Mlt, bounds, center: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2, ORDER],
    internal: { compression: PmtilesCompression.Gzip, compress: (b) => new Uint8Array(gzipSync(b)) },
    metadata: { name: `${name} ${FACE_NAMES[face]}`, attribution, healpix: healpixMetadata(face) },
  });
  faceList.push({ face, file, tiles: inFace.length, bytes: statSync(`${out}/${file}`).size });
}
const archiveBytes = faceList.reduce((s, f) => s + f.bytes, 0);
writeFileSync(`${out}/index.json`, JSON.stringify(makeCatalog({ made: new Date(), attribution, minOrder, maxOrder: ORDER, bounds, faces: faceList }), null, 2) + "\n");
writeFileSync(`${out}/finest.json`, JSON.stringify({ scheme: "healpix-face", order: ORDER, cellMetres: CELL, tiles: listed.filter((t) => t.order === ORDER) }));
const perOrder = Object.fromEntries([...new Set(listed.map((t) => t.order))].map((o) => {
  const l = listed.filter((t) => t.order === o);
  return [o, { tiles: l.length, splats: l.reduce((s, t) => s + t.splats, 0), bytes: l.reduce((s, t) => s + t.bytes, 0), maxBytes: Math.max(...l.map((t) => t.bytes)) }];
}));
console.log(JSON.stringify({ points, faces: faceList.map((f) => f.file), tiles: listed.length, archiveBytes, worstFrameErrorMetres: worstFrame, perOrder }));
