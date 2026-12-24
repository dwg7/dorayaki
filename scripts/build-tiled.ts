/**
 * The tile-aligned parallel build (E022 step 3, documents/build.md): the Kawazu recipe, one z17 tile per job.
 *
 *   npm run build:tiled -- <name> <zone> <file.las[@filters][,file2.las...]> [--workers N] [--centre lng,lat] [--keep]
 *
 * <zone> is a Japan plane rectangular zone (1 to 19) or a UTM zone (`utm31n`, `utm32s`; E047).
 *
 * Stages (every stage that is a set of jobs runs N child processes of this same script):
 *   plan     read the LAS headers;
 *   scatter  one job per input file: each point goes through TileFramer into the frame of its z17 tile and is appended to that tile's shard file
 *            data/tiled-work/<name>/shards/<x>_<y>/<file index>.bin (16-byte records, src/pointcloud/tile-shard.ts);
 *   tile     one job per z17 tile, the biggest first: its shards in file order -> buildTilePieces -> the final z17 tile, and the pieces of the lower zooms as gzipped float64;
 *   gather   the pieces joined by position into the lower-zoom tiles;
 *   archive  demo/tiles/<name>/ (tiles, tilejson.json, manifest.json) and demo/tiles/dorayaki-<name>.pmtiles, written from the tile files on disk one at a
 *            time (src/pmtiles-file.ts, E022 step 4): memory does not grow with the size of the archive.
 * A finished scatter file or tile job leaves a marker, so a rerun with the same work directory skips it. The recipe comes from the
 * environment: DORAYAKI_COLOR_MATCH (E033: a color-match table, colors brought to its reference project at scatter), DORAYAKI_NOCOLOR (drop | sea[:r,g,b]: points under 3 m whose LAS color is exactly 65535 in all three channels have none), DORAYAKI_MIN_Z (metres: points below it are not used at all; off by default), DORAYAKI_BUILD_COMMIT (recorded in the archive's metadata), DORAYAKI_ADAPTIVE_LEVELS (required), _THICKNESS, _COLOR, _SPARSE, _SPARSE_SCALE, DORAYAKI_ZOOM_CELL_SCALE, _THICKNESS_SCALE, _COLOR_SCALE (E023), DORAYAKI_CLASS_PLANE,
 * DORAYAKI_TILE_COMPRESSION, DORAYAKI_INFER_WALLS and _WALL_COLOR (E083, E084: inferred walls, off by default). The result does not depend on the number of workers (same bytes).
 * The work directory is removed at the end unless --keep is given.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

import { encodeDemoTile } from "../demo/src/demo-tile.js";
import { encodeClassPlane } from "../src/class-plane.js";
import { parseZone, zoneToLatLng } from "../src/geodesy/transverse-mercator.js";
import { TileFramer } from "../src/geodesy/tile-frame.js";
import { PmtilesCompression, PmtilesTileType } from "../src/pmtiles.js";
import { tilesetProvenance, tilesetSummary, type ScatterRecord } from "../src/tileset-metadata.js";
import { writePmtilesFile } from "../src/pmtiles-file.js";
import { PLANE_CLASS_SLOTS, planeClassSlot, planeOpacityOf, planeSlotToCode } from "../src/pointcloud/class-slots.js";
import { forEachLasRecord, parseLasHeader } from "../src/pointcloud/las.js";
import { colorMatcher, GroundGrid, sheetProject, type ColorMatchTable } from "../src/pointcloud/color-match.js";
import { colorOffsetter, type ColorOffsetTable } from "../src/pointcloud/color-offsets.js";
import { writeFileAtomic } from "../src/atomic-write.js";
import { isStale, markerProblem, piecePaths } from "../src/pointcloud/tile-ledger.js";
import { parseLasSpec } from "../src/pointcloud/las-spec.js";
import { buildTilePieces, type TileBuildConfig } from "../src/pointcloud/tile-build.js";
import { SHARD_RECORD_BYTES, forEachShardRecord, writeShardRecord } from "../src/pointcloud/tile-shard.js";
import { decodeSurfelBlock, surfelBlockByteLength, type Splat } from "../src/surfel-block.js";
import { concatFrames, extractSurfelBlocks } from "../src/mlt-frame.js";
import { inferredFrames } from "../src/inferred.js";
import { inferWalls, wallDefaults, type WallStats } from "../src/pointcloud/walls.js";
import { wallPointsOfTile } from "../src/pointcloud/wall-tile.js";
import { mergeChildren } from "../src/pointcloud/pyramid.js";
import { tileLatitude, tileLongitude, tileWidthMetres, type TileAddress } from "../src/tile-geometry.js";

const ZOOM = 17;
/** Zooms below z17 that are built from the z17 tiles (E024; `DORAYAKI_LOWER_ZOOMS=16,15,14,13`; default 16,15 as before). */
const LOWER_ZOOMS = (process.env.DORAYAKI_LOWER_ZOOMS ?? "16,15").split(",").map(Number).sort((a, b) => b - a);
if (LOWER_ZOOMS.some((z, i) => !Number.isInteger(z) || z >= 17 || z < 0 || LOWER_ZOOMS.indexOf(z) !== i)) throw new Error(`DORAYAKI_LOWER_ZOOMS must list distinct integers below 17, got ${process.env.DORAYAKI_LOWER_ZOOMS}`);
/**
 * D30, E040: zooms below the lowest built from the z17 tiles, each made from its four children's splats (src/pointcloud/pyramid.ts):
 * `DORAYAKI_PYRAMID_ZOOMS=12,11,10,9,8,7,6`, consecutive and going down from the lowest of DORAYAKI_LOWER_ZOOMS. At most
 * `DORAYAKI_PYRAMID_TARGET_SPLATS` (default 160000) a tile.
 */
const PYRAMID_ZOOMS = (process.env.DORAYAKI_PYRAMID_ZOOMS ?? "").split(",").filter((x) => x !== "").map(Number).sort((a, b) => b - a);
const PYRAMID_TARGET = Number(process.env.DORAYAKI_PYRAMID_TARGET_SPLATS ?? 160000);
{
  const lowest = LOWER_ZOOMS.length > 0 ? LOWER_ZOOMS[LOWER_ZOOMS.length - 1]! : ZOOM;
  if (PYRAMID_ZOOMS.some((z, i) => z !== lowest - 1 - i)) throw new Error(`DORAYAKI_PYRAMID_ZOOMS must go down one by one from ${lowest - 1}, got ${process.env.DORAYAKI_PYRAMID_ZOOMS}`);
  if (PYRAMID_ZOOMS.length > 0 && process.env.DORAYAKI_CLASS_PLANE === "1") throw new Error("DORAYAKI_PYRAMID_ZOOMS does not carry a class plane yet");
}
const MIN_ZOOM = PYRAMID_ZOOMS.length > 0 ? PYRAMID_ZOOMS[PYRAMID_ZOOMS.length - 1]! : LOWER_ZOOMS.length > 0 ? LOWER_ZOOMS[LOWER_ZOOMS.length - 1]! : ZOOM;
const classPlane = process.env.DORAYAKI_CLASS_PLANE === "1";
/**
 * E083, E084 (experimental, off by default): walls inferred from the roof outlines of the class 6 points down to the class 2
 * ground, added to the z17 tiles only, in their own frames with a provenance plane (src/inferred.ts). `DORAYAKI_INFER_WALL_COLOR`:
 * near (default: from observed points nearby) or flat (a placeholder gray).
 */
const inferredWalls = process.env.DORAYAKI_INFER_WALLS === "1";
const wallColor = process.env.DORAYAKI_INFER_WALL_COLOR ?? "near";
if (inferredWalls && wallColor !== "near" && wallColor !== "flat") throw new Error(`DORAYAKI_INFER_WALL_COLOR must be near or flat, got ${wallColor}`);
/** Points below this height in metres are left out at scatter, the local ground of the color match included (returns from under the ground or the sea, as far as -10,000 m; one in a tile also widens the step of its quantized heights). */
const minZ: number | undefined = process.env.DORAYAKI_MIN_Z ? Number(process.env.DORAYAKI_MIN_Z) : undefined;
if (minZ !== undefined && !Number.isFinite(minZ)) throw new Error(`DORAYAKI_MIN_Z must be a number of metres, got ${process.env.DORAYAKI_MIN_Z}`);
/** The first 16 hexadecimal digits of the SHA-256 of a file (or of several, one after another), for the archive's record of what it was made with. */
const fileHash = (...paths: string[]): string => paths.reduce((h, path) => h.update(readFileSync(path)), createHash("sha256")).digest("hex").slice(0, 16);
/** E033: a color-match table (`npm run color:stats`); each sheet's colors are brought to the reference project's as they are scattered. */
const colorMatchTable: ColorMatchTable | undefined = process.env.DORAYAKI_COLOR_MATCH ? JSON.parse(readFileSync(process.env.DORAYAKI_COLOR_MATCH, "utf8")) as ColorMatchTable : undefined;
/** No-color points (documents/operations.md): points whose LAS color is exactly white in all three channels (65535) have no color (the publisher fills missing orthophoto with it; some sheets are named `_nocolor`).
 * `drop` leaves out those below 3 m (the sea; the rest stay as they are); `sea` gives those below 3 m the water color (default 26,60,88, `sea:r,g,b`) and keeps the others as they are; unset keeps them (white). */
const noColor: { mode: "drop" | "sea"; sea: [number, number, number] } | undefined = process.env.DORAYAKI_NOCOLOR ? ((v) => {
  const [mode, rgb] = v.split(":");
  if (mode !== "drop" && mode !== "sea") throw new Error(`DORAYAKI_NOCOLOR: drop or sea[:r,g,b], not ${v}`);
  const sea = (rgb ? rgb.split(",").map(Number) : [26, 60, 88]) as [number, number, number];
  return { mode, sea };
})(process.env.DORAYAKI_NOCOLOR) : undefined;
/** E051: per-sheet and regional color offsets (scripts/color-seams), applied by the tile job to the colors in the shards. */
const colorOffsets: { table: ColorOffsetTable; field: Int8Array } | undefined = process.env.DORAYAKI_COLOR_OFFSETS ? ((path) => {
  const table = JSON.parse(readFileSync(path, "utf8")) as ColorOffsetTable;
  const bytes = readFileSync(`${path.replace(/[^/]*$/, "")}${table.field.file}`);
  return { table, field: new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) };
})(process.env.DORAYAKI_COLOR_OFFSETS.includes("/") ? process.env.DORAYAKI_COLOR_OFFSETS : `./${process.env.DORAYAKI_COLOR_OFFSETS}`) : undefined;

/** `16:2,15:1.5`: a number by zoom. */
function parseZoomNumbers(name: string, spec: string): Record<number, number> {
  const out: Record<number, number> = {};
  for (const part of spec.split(",")) {
    const m = /^(\d+):(\d+(?:\.\d+)?)$/.exec(part.trim());
    if (!m) throw new Error(`${name}: "${spec}" is not a list like 16:2,15:2`);
    out[Number(m[1])] = Number(m[2]);
  }
  return out;
}

function parseTargets(spec: string): number | Record<number, number> {
  if (/^\d+$/.test(spec)) return Number(spec);
  const out: Record<number, number> = {};
  for (const part of spec.split(",")) {
    const m = /^(\d+):(\d+)$/.exec(part.trim());
    if (!m) throw new Error(`DORAYAKI_ZOOM_TARGET_SPLATS: "${spec}" is not a number or a list like 16:45000,15:50000`);
    out[Number(m[1])] = Number(m[2]);
  }
  return out;
}

/** D31: splats per tile from bytes per tile, by zoom: the block's header and the frame (32 bytes allowed) come off first. */
function tileSplatsOfBytes(bytes: Readonly<Record<number, number>>): Record<number, number> {
  const record = surfelBlockByteLength(1) - surfelBlockByteLength(0);
  return Object.fromEntries(Object.entries(bytes).map(([z, b]) => [z, Math.floor((b - surfelBlockByteLength(0) - 32) / record)]));
}

function recipe(): TileBuildConfig {
  if (process.env.DORAYAKI_ADAPTIVE_LEVELS === undefined) throw new Error("DORAYAKI_ADAPTIVE_LEVELS is required (the tiled build always merges)");
  if (Number(process.env.DORAYAKI_ADAPTIVE_REFINE ?? 0) !== 0) throw new Error("DORAYAKI_ADAPTIVE_REFINE is not supported by the tiled build");
  return {
    zooms: [ZOOM, ...LOWER_ZOOMS],
    adaptive: {
      maxLevel: Number(process.env.DORAYAKI_ADAPTIVE_LEVELS),
      thickness: Number(process.env.DORAYAKI_ADAPTIVE_THICKNESS ?? 0.05),
      colorTolerance: Number(process.env.DORAYAKI_ADAPTIVE_COLOR ?? 0.1),
      sparseSupport: Number(process.env.DORAYAKI_ADAPTIVE_SPARSE ?? 0),
      sparseScale: Number(process.env.DORAYAKI_ADAPTIVE_SPARSE_SCALE ?? 1),
      ...(classPlane ? { opacityOf: planeOpacityOf } : {}),
    },
    ...(classPlane ? { classSlots: PLANE_CLASS_SLOTS } : {}),
    // E023: coarser zooms below z17 (all default to 1, which builds as before).
    cellScale: Number(process.env.DORAYAKI_ZOOM_CELL_SCALE ?? 1),
    // E025: a coarser cell at z17 itself (default 1).
    finestCellScale: Number(process.env.DORAYAKI_Z17_CELL_SCALE ?? 1),
    // E026: the largest merge step a target may take; E035: by zoom (`17:2`; a zoom not listed keeps 64).
    ...(process.env.DORAYAKI_MERGE_MAX_SCALE ? { maxMergeScale: /^\d+$/.test(process.env.DORAYAKI_MERGE_MAX_SCALE) ? Number(process.env.DORAYAKI_MERGE_MAX_SCALE) : parseZoomNumbers("DORAYAKI_MERGE_MAX_SCALE", process.env.DORAYAKI_MERGE_MAX_SCALE) } : {}),
    // E027: drop splats whose long axis is under k pixels at their zoom (`16:2,15:2,14:2,13:2`).
    ...(process.env.DORAYAKI_MIN_LONG_AXIS_PX ? { minLongAxisPx: parseZoomNumbers("DORAYAKI_MIN_LONG_AXIS_PX", process.env.DORAYAKI_MIN_LONG_AXIS_PX) } : {}),
    thicknessScale: Number(process.env.DORAYAKI_ZOOM_THICKNESS_SCALE ?? 1),
    colorScale: Number(process.env.DORAYAKI_ZOOM_COLOR_SCALE ?? 1),
    // E024: size as the criterion: splats per whole tile below z17 (`50000`, or `16:45000,15:50000`); a piece over its share is merged harder.
    ...(process.env.DORAYAKI_ZOOM_TARGET_SPLATS ? { targetSplats: parseTargets(process.env.DORAYAKI_ZOOM_TARGET_SPLATS) } : {}),
    // D31: the most bytes a z17 tile may take (`17:2000000`), as splats: over it the smallest splats go (pyramid.ts keepLargest).
    ...(process.env.DORAYAKI_MAX_TILE_BYTES ? { maxTileSplats: tileSplatsOfBytes(parseZoomNumbers("DORAYAKI_MAX_TILE_BYTES", process.env.DORAYAKI_MAX_TILE_BYTES)) } : {}),
  };
}

/** Fields of a splat in a piece file (x, y, z, sx, sy, sz, qw, qx, qy, qz, r, g, b, a). */
const PIECE_FIELDS = 14;
const gz = (b: Uint8Array) => new Uint8Array(gzipSync(b, { level: 9 }));
/** The block of a tile's splats and, with class planes, the plane (the class travels in the opacity byte until here). */
function encodeTile(splats: Splat[]): Uint8Array {
  if (!classPlane) return encodeDemoTile(splats, [splats.length]);
  const plane = encodeClassPlane(Uint8Array.from(splats, (s) => planeSlotToCode(s.a)), gz);
  return encodeDemoTile(splats.map((s) => ({ ...s, a: 242 })), [splats.length], plane);
}

const [mode, ...rest] = process.argv.slice(2);
if (mode === "scatter") scatterJob(rest);
else if (mode === "tile") tileJob(rest);
else await orchestrate([mode ?? "", ...rest]);

// ---------------------------------------------------------------------------------------------------------------- scatter

function scatterJob([work, fiArg, zoneArg, specArg]: string[]): void {
  const fi = Number(fiArg), spec = parseLasSpec(specArg!);
  const framer = new TileFramer(parseZone(zoneArg!), ZOOM);
  const shards = `${work}/shards`;
  mkdirSync(shards, { recursive: true });
  // A tile whose shards change here loses its done marker, so it is built again: the shard file keeps its name (`<file index>.bin`), so the
  // marker's list of names alone would not tell. The walls of a tile also read its neighbors' shards.
  const forget = (key: string): void => {
    const [x, y] = key.split("_").map(Number) as [number, number];
    for (let dy = inferredWalls ? -1 : 0; dy <= (inferredWalls ? 1 : 0); dy++) for (let dx = inferredWalls ? -1 : 0; dx <= (inferredWalls ? 1 : 0); dx++) rmSync(`${work}/done/${x + dx}_${y + dy}.json`, { force: true });
  };
  // A crashed earlier run of this file leaves partial shards: start from none.
  for (const d of readdirSync(shards)) {
    if (!existsSync(`${shards}/${d}/${fi}.bin`)) continue;
    forget(d);
    rmSync(`${shards}/${d}/${fi}.bin`, { force: true });
  }
  const fd = openSync(spec.path, "r");
  const head = new Uint8Array(375); readSync(fd, head, 0, 375, 0);
  const header = parseLasHeader(head);
  if (header.rgbOffset === null) throw new Error(`expected RGB points in ${spec.path}`);
  const BUF = 1 << 20;
  const perTile = new Map<string, { buf: Uint8Array; view: DataView; n: number; path: string; width: number; total: number }>();
  const flush = (t: { buf: Uint8Array; n: number; path: string }) => { if (t.n > 0) appendFileSync(t.path, t.buf.subarray(0, t.n * SHARD_RECORD_BYTES)); t.n = 0; };
  const CHUNK = Math.floor(64_000_000 / header.recordLength);
  const buf = new Uint8Array(CHUNK * header.recordLength);
  let done = 0, kept = 0, clamped = 0, dropped = 0, recolored = 0, belowMinZ = 0;
  const t0 = performance.now();
  const readChunk = (from: number, n: number): void => {
    const want = n * header.recordLength;
    let got = 0;
    while (got < want) { const r = readSync(fd, buf, got, want - got, header.offsetToPoints + from * header.recordLength + got); if (r === 0) throw new Error(`${spec.path} ended after ${from} records`); got += r; }
  };
  // E033: the sheet's project's colors brought to the reference project's, by height class; the local ground comes from a first pass.
  const project = colorMatchTable ? sheetProject(spec.path, colorMatchTable) : undefined;
  const match = colorMatchTable ? colorMatcher(colorMatchTable, project) : undefined;
  let ground: GroundGrid | undefined;
  if (match) {
    ground = new GroundGrid(header.min[0], header.min[1], header.max[0], header.max[1]);
    for (let at = 0; at < header.count; at += CHUNK) {
      const n = Math.min(CHUNK, header.count - at);
      readChunk(at, n);
      forEachLasRecord(buf, header, n, (e, nn, z, c, _r, _g, _b, returns) => { if (spec.keep(c, returns) && !(minZ !== undefined && z < minZ)) ground!.add(e, nn, z); });
    }
    ground.finish();
  }
  while (done < header.count) {
    const n = Math.min(CHUNK, header.count - done);
    readChunk(done, n);
    forEachLasRecord(buf, header, n, (e, nn, z, c, r16, g16, b16, returns) => {
      if (!spec.keep(c, returns)) return;
      if (minZ !== undefined && z < minZ) { belowMinZ++; return; }
      let r = r16 >> 8, g = g16 >> 8, b = b16 >> 8;
      const uncolored = r16 === 65535 && g16 === 65535 && b16 === 65535;
      if (uncolored) {
        if (noColor?.mode === "drop" && z < 3) { dropped++; return; }
        if (noColor?.mode === "sea" && z < 3) { [r, g, b] = noColor.sea; recolored++; }
        else if (match) [r, g, b] = match(r, g, b, ground!.above(e, nn, z));
      } else if (match) [r, g, b] = match(r, g, b, ground!.above(e, nn, z));
      const loc = framer.locate(e, nn);
      if (loc.clamped) clamped++;
      const key = `${loc.x}_${loc.y}`;
      let t = perTile.get(key);
      if (!t) {
        mkdirSync(`${shards}/${key}`, { recursive: true });
        forget(key);
        const b0 = new Uint8Array(BUF);
        t = { buf: b0, view: new DataView(b0.buffer), n: 0, path: `${shards}/${key}/${fi}.bin`, width: loc.widthMetres, total: 0 };
        perTile.set(key, t);
      }
      // A point clamped into its tile after stepping can lie millimetres outside it, and float32 rounds a value just under the width up to the
      // width (resolution 2e-5 m at 250 m): keep every point 0.1 mm inside [0, width).
      const hi = t.width - 1e-4;
      writeShardRecord(t.view, t.n * SHARD_RECORD_BYTES, Math.min(hi, Math.max(0, loc.east)), Math.min(hi, Math.max(0, loc.south)), z, r, g, b, classPlane || inferredWalls ? planeClassSlot(c, returns) : -1);
      t.n++; t.total++; kept++;
      if (t.n * SHARD_RECORD_BYTES === BUF) flush(t);
    });
    done += n;
  }
  closeSync(fd);
  for (const t of perTile.values()) flush(t);
  const tiles: Record<string, number> = {};
  for (const [k, t] of perTile) tiles[k] = t.total;
  writeFileSync(`${work}/scatter-${fi}.json`, JSON.stringify({ file: spec.path, filters: specArg!.slice(spec.path.length), points: header.count, kept, clamped, ...(noColor ? { noColor: noColor.mode, dropped, recolored } : {}), ...(minZ !== undefined ? { minZ, belowMinZ } : {}), seconds: (performance.now() - t0) / 1000, tiles, ...(inferredWalls ? { inferWalls: true } : {}), ...(colorMatchTable ? { colorProject: project ?? null, colorMatched: !!match, colorTable: fileHash(process.env.DORAYAKI_COLOR_MATCH!) } : {}) }));
}

// ---------------------------------------------------------------------------------------------------------------- tile

function tileJob([work, x, y]: string[]): void {
  const tile: TileAddress = { z: ZOOM, x: Number(x), y: Number(y) };
  const t0 = performance.now();
  const dir = `${work}/shards/${x}_${y}`;
  const files = shardFiles(dir);
  const CHUNK = 1 << 20; // records
  const buf = new Uint8Array(CHUNK * SHARD_RECORD_BYTES);
  // The same bound again on reading: shards written by a run before that fix hold values rounded up to the width.
  const hi = tileWidthMetres(tile) - 1e-4;
  /** Every record of one tile's shards, in sheet order, with the shard's index. */
  const readShardsOf = (of: TileAddress, fn: (sheet: number, e: number, s: number, u: number, r: number, g: number, b: number, slot: number) => void): void => {
    const from = `${work}/shards/${of.x}_${of.y}`;
    if (of !== tile && !existsSync(from)) return;
    const top = tileWidthMetres(of) - 1e-4;
    for (const f of of === tile ? files : shardFiles(from)) {
      const sheet = parseInt(f);
      const each = (e: number, s: number, u: number, r: number, g: number, b: number, slot: number): void => fn(sheet, Math.min(e, of === tile ? hi : top), Math.min(s, of === tile ? hi : top), u, r, g, b, slot);
      const fd = openSync(`${from}/${f}`, "r");
      const total = statSync(`${from}/${f}`).size / SHARD_RECORD_BYTES;
      if (!Number.isInteger(total)) throw new Error(`${from}/${f}: size is not a whole number of records`);
      for (let done = 0; done < total;) {
        const n = Math.min(CHUNK, total - done), want = n * SHARD_RECORD_BYTES;
        let got = 0;
        while (got < want) { const r = readSync(fd, buf, got, want - got, done * SHARD_RECORD_BYTES + got); if (r === 0) throw new Error(`${from}/${f}: short read`); got += r; }
        forEachShardRecord(buf, n, each);
        done += n;
      }
      closeSync(fd);
    }
  };
  /** A tile's records with the E051 color offsets applied, when there are any. */
  const readColored: typeof readShardsOf = (of, fn) => {
    if (!colorOffsets) { readShardsOf(of, fn); return; }
    // E051: the height class of a point comes from the local ground of the tile's own points, so the shards are read twice.
    const width = tileWidthMetres(of);
    const correct = colorOffsetter(colorOffsets.table, colorOffsets.field, of.x, of.y, width);
    const ground = new GroundGrid(0, 0, width, width);
    readShardsOf(of, (_sheet, e, s, u) => ground.add(e, s, u));
    ground.finish();
    readShardsOf(of, (sheet, e, s, u, r, g, b, slot) => {
      const c = correct(sheet, e, s, ground.above(e, s, u), Math.round(r * 255), Math.round(g * 255), Math.round(b * 255));
      fn(sheet, e, s, u, c[0] / 255, c[1] / 255, c[2] / 255, slot);
    });
  };
  const pieces = buildTilePieces((feedPoint) => {
    readColored(tile, (_sheet, e, s, u, r, g, b, slot) => feedPoint(e, s, u, r, g, b, slot));
  }, tile, recipe());
  // E083: walls for the z17 tile, from its points and a margin of its neighbors'.
  let walls: { frames: Uint8Array[]; splats: number; stats: WallStats } | undefined;
  if (inferredWalls) {
    const points = wallPointsOfTile(tile, (of, fn) => readColored(of.x === tile.x && of.y === tile.y ? tile : of, (_sheet, e, s, u, r, g, b, slot) => fn(e, s, u, r, g, b, slot)));
    const width = tileWidthMetres(tile);
    const found = inferWalls(points.building, points.ground, width, { ...wallDefaults(width / 512), color: wallColor as "near" | "flat" });
    walls = { frames: inferredFrames(found.splats.map((s) => ({ ...s, a: 242 })), found.codes, gz), splats: found.splats.length, stats: found.stats };
  }
  const out = process.env.DORAYAKI_TILED_OUT!;
  // `sources`: the shard files this build read (D26: a later sheet that adds one makes the tile stale).
  const stats: Record<string, unknown> = { tile: `${x}/${y}`, points: pieces[0]!.points, voxels: pieces[0]!.voxels, sources: files, perZoom: {} as Record<number, number> };
  for (const p of pieces) {
    (stats.perZoom as Record<number, number>)[p.tile.z] = p.splats.length;
    if (p.mergeScale !== undefined) ((stats.mergeScale ??= {}) as Record<number, number>)[p.tile.z] = p.mergeScale;
    if (p.overTarget) ((stats.overTarget ??= {}) as Record<number, boolean>)[p.tile.z] = true;
    if (p.pruned !== undefined) ((stats.pruned ??= {}) as Record<number, number>)[p.tile.z] = p.pruned;
    if (p.tile.z === ZOOM) {
      const path = `${out}/${ZOOM}/${x}/${y}.mlt`;
      mkdirSync(dirname(path), { recursive: true });
      const observed = encodeTile(p.splats);
      const bytes = walls ? concatFrames([observed, ...walls.frames]) : observed;
      writeFileAtomic(path, bytes);
      if (walls) stats.walls = { splats: walls.splats, bytes: bytes.byteLength - observed.byteLength, ...walls.stats };
    } else {
      const d = `${work}/pieces/${p.tile.z}/${p.tile.x}/${p.tile.y}`;
      mkdirSync(d, { recursive: true });
      // Every field, full precision (float64: the same numbers JSON would carry), gzip level 1: JSON text of the pieces took 4.7 GB for 23 sheets and
      // filled the disk at 32 (E023 note in documents/datasets.md).
      const f = new Float64Array(p.splats.length * PIECE_FIELDS);
      p.splats.forEach((s, i) => f.set([s.x, s.y, s.z, s.sx, s.sy, s.sz, s.qw, s.qx, s.qy, s.qz, s.r, s.g, s.b, s.a], i * PIECE_FIELDS));
      writeFileAtomic(`${d}/${x}_${y}.f64.gz`, gzipSync(new Uint8Array(f.buffer), { level: 1 }));
    }
  }
  stats.seconds = (performance.now() - t0) / 1000;
  stats.maxRssMB = process.resourceUsage().maxRSS / 1024;
  // Last, and whole or not at all: a rerun takes this file's existence to mean the tile and its pieces are on the disk.
  writeFileAtomic(`${work}/done/${x}_${y}.json`, JSON.stringify(stats));
}

/** A tile directory's shard files in sheet order. */
function shardFiles(dir: string): string[] {
  return readdirSync(dir).filter((f) => f.endsWith(".bin")).sort((a, b) => parseInt(a) - parseInt(b));
}

// ---------------------------------------------------------------------------------------------------------------- orchestrator

/** Run `jobs` (argument lists of this script) with at most `workers` processes at once; fail on the first failure. */
async function runJobs(jobs: string[][], workers: number, env: NodeJS.ProcessEnv = {}): Promise<void> {
  const self = fileURLToPath(import.meta.url);
  let next = 0, failed: Error | undefined;
  const worker = async (): Promise<void> => {
    while (!failed && next < jobs.length) {
      const args = jobs[next++]!;
      await new Promise<void>((resolve) => {
        const child = spawn(process.execPath, ["--max-old-space-size=2560", self, ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "inherit", "pipe"] });
        let err = "";
        child.stderr.on("data", (d) => { err += d; });
        child.on("close", (code) => { if (code !== 0) failed ??= new Error(`job ${args.slice(0, 3).join(" ")} exited with ${code}: ${err.slice(-800)}`); resolve(); });
      });
    }
  };
  await Promise.all(Array.from({ length: Math.min(workers, jobs.length) }, worker));
  if (failed) throw failed;
}

async function orchestrate(argv: string[]): Promise<void> {
  const flags = new Map<string, string>();
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--keep") flags.set("keep", "1");
    else if (a === "--workers" || a === "--centre") flags.set(a.slice(2), argv[++i] ?? "");
    else positional.push(a);
  }
  const [name, zoneArg, fileArg] = positional;
  if (!name || !zoneArg || !fileArg) throw new Error("usage: build-tiled <name> <zone> <file.las[@filters][,file2.las ...]> [--workers N] [--centre lng,lat] [--keep]");
  const workers = Number(flags.get("workers") ?? 4);
  const config = recipe();
  const specs = fileArg.split(",");
  const work = `data/tiled-work/${name}`;
  const out = `demo/tiles/${name}`;
  mkdirSync(`${work}/done`, { recursive: true });
  const stage: Record<string, number> = {};
  const clock = async <T>(label: string, f: () => Promise<T> | T): Promise<T> => { const t = performance.now(); const r = await f(); stage[label] = (performance.now() - t) / 1000; return r; };

  // plan
  // Only the first file's header is read, and only without --centre: with --centre and finished scatter markers the LAS files may be gone
  // (produce:opennagasaki with INCREMENTAL=1 scatters each sheet and removes its LAS before the tile jobs).
  const firstHead = (): ReturnType<typeof parseLasHeader> => { const fd = openSync(parseLasSpec(specs[0]!).path, "r"); const h = new Uint8Array(375); readSync(fd, h, 0, 375, 0); closeSync(fd); return parseLasHeader(h); };
  const centreArg = flags.get("centre");
  const origin = centreArg ? { lng: Number(centreArg.split(",")[0]), lat: Number(centreArg.split(",")[1]) }
    : ((h) => zoneToLatLng(parseZone(zoneArg), (h.min[1] + h.max[1]) / 2, (h.min[0] + h.max[0]) / 2))(firstHead());

  // scatter
  // A finished scatter is known by its place in the list alone: the list must still hold the same file at that place (a list may only grow at its end).
  for (let fi = 0; ; fi++) {
    if (!existsSync(`${work}/scatter-${fi}.json`)) { if (fi >= specs.length) break; continue; }
    const was = JSON.parse(readFileSync(`${work}/scatter-${fi}.json`, "utf8")) as { file: string; filters?: string };
    const spec = fi < specs.length ? parseLasSpec(specs[fi]!) : undefined;
    if (!spec || basename(was.file) !== basename(spec.path) || (was.filters !== undefined && was.filters !== specs[fi]!.slice(spec.path.length))) {
      throw new Error(`${work}: file ${fi} was scattered from ${basename(was.file)}${was.filters ?? ""}, now ${specs[fi] ? basename(specs[fi]!) : "there is none"}; only append to the list, or use a new name`);
    }
  }
  await clock("scatter", () => runJobs(
    specs.flatMap((s, fi) => (existsSync(`${work}/scatter-${fi}.json`) ? [] : [["scatter", work, String(fi), zoneArg, s]])), workers));
  const scatterStats = specs.map((_, fi) => JSON.parse(readFileSync(`${work}/scatter-${fi}.json`, "utf8")) as ScatterRecord & { points: number; kept: number; clamped: number; seconds: number });
  // Shards scattered without the walls carry no classes for them, and a work directory must not mix the two.
  if (scatterStats.some((s) => !!(s as { inferWalls?: boolean }).inferWalls !== inferredWalls)) {
    throw new Error(`${work} was scattered with DORAYAKI_INFER_WALLS=${inferredWalls ? "0" : "1"}; use the same setting or a new name`);
  }
  const shardBytes = scatterStats.reduce((n, s) => n + s.kept * SHARD_RECORD_BYTES, 0);

  // tile jobs, biggest first
  // A tile that lost every point (a sheet scattered again with DORAYAKI_NOCOLOR=drop left nothing in it): its tile, marker and pieces go, and it is not built.
  const emptied: string[] = [];
  for (const d of readdirSync(`${work}/shards`)) {
    if (readdirSync(`${work}/shards/${d}`).some((f) => f.endsWith(".bin"))) continue;
    const [x, y] = d.split("_").map(Number) as [number, number];
    rmSync(`${work}/done/${d}.json`, { force: true });
    rmSync(`${out}/${ZOOM}/${x}/${y}.mlt`, { force: true });
    for (const piece of piecePaths(x, y, LOWER_ZOOMS, ZOOM)) rmSync(`${work}/${piece}`, { force: true });
    rmSync(`${work}/shards/${d}`, { recursive: true, force: true });
    emptied.push(d);
  }
  if (emptied.length > 0) console.log(`${emptied.length} tile(s) have no points left and are dropped`);
  const tiles = readdirSync(`${work}/shards`).map((d) => {
    const bytes = readdirSync(`${work}/shards/${d}`).reduce((n, f) => n + statSync(`${work}/shards/${d}/${f}`).size, 0);
    const [x, y] = d.split("_").map(Number) as [number, number];
    return { x, y, bytes };
  }).sort((a, b) => b.bytes - a.bytes || a.x - b.x || a.y - b.y);
  // D26: a tile built before a later sheet added shards to it is built again; its z17 tile and its pieces of the lower zooms go first.
  // A marker is also checked against the disk: it must parse, and the z17 tile and every piece it stands for must be there.
  let rebuilt = 0, damaged = 0;
  for (const t of tiles) {
    const markerPath = `${work}/done/${t.x}_${t.y}.json`;
    if (!existsSync(markerPath)) continue;
    const dir = `${work}/shards/${t.x}_${t.y}`;
    const files = readdirSync(dir).filter((f) => f.endsWith(".bin"));
    let newest = Math.max(...files.map((f) => statSync(`${dir}/${f}`).mtimeMs));
    // E083: the walls read the neighbors' shards too.
    if (inferredWalls) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const near = `${work}/shards/${t.x + dx}_${t.y + dy}`;
      if ((dx || dy) && existsSync(near)) for (const f of shardFiles(near)) newest = Math.max(newest, statSync(`${near}/${f}`).mtimeMs);
    }
    let marker: { sources?: string[] } | undefined;
    try { marker = JSON.parse(readFileSync(markerPath, "utf8")) as { sources?: string[] }; } catch { marker = undefined; }
    const tilePath = `${out}/${ZOOM}/${t.x}/${t.y}.mlt`;
    const pieces = piecePaths(t.x, t.y, LOWER_ZOOMS, ZOOM);
    const problem = markerProblem(marker, existsSync(tilePath) ? statSync(tilePath).size : undefined, pieces.filter((p) => !existsSync(`${work}/${p}`)), ZOOM);
    if (problem) {
      if (++damaged <= 10) console.log(`tile ${t.x}/${t.y}: ${problem}; building it again`);
    } else if (!isStale(files, marker, newest, statSync(markerPath).mtimeMs)) continue;
    else rebuilt++;
    rmSync(markerPath);
    rmSync(tilePath, { force: true });
    for (const p of pieces) rmSync(`${work}/${p}`, { force: true });
  }
  if (rebuilt > 0) console.log(`D26: ${rebuilt} tile(s) changed their shards since they were built; building them again`);
  if (damaged > 0) console.log(`${damaged} tile(s) had a marker without all of its output; building them again`);
  await clock("tiles", () => runJobs(
    tiles.flatMap((t) => (existsSync(`${work}/done/${t.x}_${t.y}.json`) ? [] : [["tile", work, String(t.x), String(t.y)]])), workers, { DORAYAKI_TILED_OUT: out }));
  const jobStats = tiles.map((t) => JSON.parse(readFileSync(`${work}/done/${t.x}_${t.y}.json`, "utf8")) as { points: number; seconds: number; maxRssMB: number; perZoom: Record<number, number> });

  // gather
  const archiveTiles: TileAddress[] = [];
  const manifestTiles: Array<TileAddress & { levels: number[]; bytes: number }> = [];
  const perZoom: Record<number, { tiles: number; splats: number; bytes: number }> = {};
  const wallStats = inferredWalls ? (jobStats as unknown as Array<{ walls?: WallStats & { splats: number; bytes: number } }>).reduce(
    (a, j) => { for (const [k, v] of Object.entries(j.walls ?? {})) a[k] = (a[k] ?? 0) + (v as number); return a; }, {} as Record<string, number>) : undefined;
  const add = (t: TileAddress, bytes: number, splats: number): void => {
    archiveTiles.push(t);
    manifestTiles.push({ ...t, levels: [splats], bytes });
    const pz = (perZoom[t.z] ??= { tiles: 0, splats: 0, bytes: 0 });
    pz.tiles++; pz.splats += splats; pz.bytes += bytes;
  };
  await clock("gather", () => {
    tiles.forEach((t, i) => {
      add({ z: ZOOM, x: t.x, y: t.y }, statSync(`${out}/${ZOOM}/${t.x}/${t.y}.mlt`).size, jobStats[i]!.perZoom[ZOOM]!);
    });
    for (const z of LOWER_ZOOMS) {
      for (const xd of readdirSync(`${work}/pieces/${z}`)) for (const yd of readdirSync(`${work}/pieces/${z}/${xd}`)) {
        const d = `${work}/pieces/${z}/${xd}/${yd}`;
        const splats: Splat[] = [];
        // In the order of the source tiles (y, then x), so the tile does not depend on which job finished first.
        const parts = readdirSync(d).filter((f) => f.endsWith(".f64.gz")).map((f) => f.replace(".f64.gz", "").split("_").map(Number) as [number, number]).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
        if (parts.length === 0) continue; // every source tile of it was dropped
        for (const [sx, sy] of parts) {
          const raw = gunzipSync(readFileSync(`${d}/${sx}_${sy}.f64.gz`));
          const f = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)); // a copy: the buffer is not 8-byte aligned
          for (let i = 0; i < f.length; i += PIECE_FIELDS) {
            splats.push({ x: f[i]!, y: f[i + 1]!, z: f[i + 2]!, sx: f[i + 3]!, sy: f[i + 4]!, sz: f[i + 5]!, qw: f[i + 6]!, qx: f[i + 7]!, qy: f[i + 8]!, qz: f[i + 9]!, r: f[i + 10]!, g: f[i + 11]!, b: f[i + 12]!, a: f[i + 13]! });
          }
        }
        const t = { z, x: Number(xd), y: Number(yd) };
        const data = encodeTile(splats);
        mkdirSync(`${out}/${z}/${t.x}`, { recursive: true });
        writeFileSync(`${out}/${z}/${t.x}/${t.y}.mlt`, data);
        add(t, data.byteLength, splats.length);
      }
    }
    // D30: the pyramid below, each tile from its children's tiles as written.
    for (const z of PYRAMID_ZOOMS) {
      const children = archiveTiles.filter((t) => t.z === z + 1);
      const parents = new Map<string, TileAddress>();
      for (const c of children) parents.set(`${c.x >> 1}/${c.y >> 1}`, { z, x: c.x >> 1, y: c.y >> 1 });
      for (const p of [...parents.values()].sort((a, b) => a.x - b.x || a.y - b.y)) {
        const kids = children.filter((c) => c.x >> 1 === p.x && c.y >> 1 === p.y).sort((a, b) => a.y - b.y || a.x - b.x)
          .map((c) => ({ tile: c, splats: extractSurfelBlocks(new Uint8Array(readFileSync(`${out}/${c.z}/${c.x}/${c.y}.mlt`))).flatMap((b) => decodeSurfelBlock(b)) }));
        const splats = mergeChildren(p, kids, { maxSplats: PYRAMID_TARGET });
        const data = encodeTile(splats);
        mkdirSync(`${out}/${z}/${p.x}`, { recursive: true });
        writeFileSync(`${out}/${z}/${p.x}/${p.y}.mlt`, data);
        add(p, data.byteLength, splats.length);
      }
    }
    archiveTiles.sort((a, b) => a.z - b.z || a.x - b.x || a.y - b.y);
    manifestTiles.sort((a, b) => a.z - b.z || a.x - b.x || a.y - b.y);
  });

  // archive
  await clock("archive", () => {
    const top = manifestTiles.filter((t) => t.z === ZOOM);
    // Loops, not Math.min(...list): a spread of more than about 100,000 numbers throws a RangeError (Nagasaki's z17 has 80,351 tiles).
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const t of top) { minX = Math.min(minX, t.x); maxX = Math.max(maxX, t.x); minY = Math.min(minY, t.y); maxY = Math.max(maxY, t.y); }
    const o = { z: ZOOM, x: minX, y: minY };
    const bounds: [number, number, number, number] = [tileLongitude(o, 0), tileLatitude(o, maxY - minY + 1), tileLongitude(o, maxX - minX + 1), tileLatitude(o, 0)];
    const stats = { inputs: specs, workers, points: scatterStats.reduce((n, s) => n + s.kept, 0), tiles: manifestTiles.length, maxzoomTiles: top.length, perZoom, tileBytes: manifestTiles.reduce((n, t) => n + t.bytes, 0), ...(wallStats ? { inferredWalls: { color: wallColor, ...wallStats } } : {}) };
    const manifest = {
      name: `${name}: tile-aligned build, aggregated z${LOWER_ZOOMS.join(",")}, maxzoom z${ZOOM}`,
      attribution: process.env.DORAYAKI_ATTRIBUTION ?? "点群: 静岡県 VIRTUAL SHIZUOKA (CC BY) を加工して作成", // `DORAYAKI_ATTRIBUTION` for other sources
      verticalDatum: "orthometric height (標高), metres, as in the source LAS",
      centre: [origin.lng, origin.lat] as [number, number], maxzoom: ZOOM, tiles: manifestTiles, bounds, stats,
    };
    writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
    writeFileSync(`${out}/tilejson.json`, JSON.stringify({ tilejson: "3.0.0", name: manifest.name, attribution: manifest.attribution, tiles: ["{z}/{x}/{y}.mlt"], minzoom: MIN_ZOOM, maxzoom: ZOOM, bounds, center: [origin.lng, origin.lat, ZOOM] }, null, 2) + "\n");
    const gzipTiles = process.env.DORAYAKI_TILE_COMPRESSION === "gzip";
    const tileFile = (t: TileAddress): string => `${out}/${t.z}/${t.x}/${t.y}.mlt`;
    const archiveBytes = writePmtilesFile(`demo/tiles/dorayaki-${name}.pmtiles`, archiveTiles.map((t) => ({
      ...t, read: () => (gzipTiles ? gz(readFileSync(tileFile(t))) : new Uint8Array(readFileSync(tileFile(t)))),
    })), {
      tileType: PmtilesTileType.Mlt, bounds, ...(gzipTiles ? { tileCompression: PmtilesCompression.Gzip } : {}), center: [origin.lng, origin.lat, ZOOM],
      internal: { compression: PmtilesCompression.Gzip, compress: (b) => new Uint8Array(gzipSync(b)) },
      metadata: {
        name: manifest.name, attribution: manifest.attribution,
        dorayaki: tilesetSummary(manifest, tilesetProvenance(scatterStats, {
          builder: process.env.DORAYAKI_BUILD_COMMIT,
          colorOffsets: colorOffsets ? fileHash(process.env.DORAYAKI_COLOR_OFFSETS!, `${dirname(process.env.DORAYAKI_COLOR_OFFSETS!)}/${colorOffsets.table.field.file}`) : undefined,
        })),
        // E083: an archive with inferred splats says so.
        ...(wallStats ? { dorayakiInferred: { walls: true, color: wallColor, splats: wallStats.splats ?? 0, zooms: [ZOOM] } } : {}),
      },
    });
    console.log(JSON.stringify({
      ...stats, pmtilesBytes: archiveBytes, shardBytes, seconds: stage,
      tileJobs: { count: jobStats.length, secondsSum: jobStats.reduce((n, s) => n + s.seconds, 0), maxRssMB: jobStats.reduce((m, s) => Math.max(m, s.maxRssMB), 0) },
      scatterClamped: scatterStats.reduce((n, s) => n + s.clamped, 0), tileWidthMetres: tileWidthMetres({ z: ZOOM, x: tiles[0]!.x, y: tiles[0]!.y }),
    }, null, 2));
  });
  if (!flags.has("keep")) rmSync(work, { recursive: true, force: true });
}
