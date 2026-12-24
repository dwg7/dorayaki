import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

import type { RangeResponse, Source } from "pmtiles";

import { openEquat } from "../demo/src/equat-reader.js";
import { isEquatUrl, loadEquat } from "../demo/src/equaltiles-source.js";
import { toTileAddress } from "../src/equaltiles/address.js";
import { writeEquatFile } from "../src/equaltiles/equat-file.js";
import { lonLatToXYF, setLatitudeMode } from "../src/equaltiles/geo.js";
import { extractSurfelBlocks, wrapSurfelBlock } from "../src/mlt-frame.js";
import { PmtilesCompression, PmtilesTileType } from "../src/pmtiles.js";
import { decodeSurfelBlock, encodeSurfelBlock } from "../src/surfel-block.js";

/** A file in memory; `fail` makes the next reads fail. */
function memory(file: Uint8Array) {
  const state = { reads: 0, fail: 0 };
  const open = (): Source => ({
    getKey: () => "memory",
    async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
      state.reads++;
      signal?.throwIfAborted();
      if (state.fail > 0) { state.fail--; throw new Error("network"); }
      return { data: file.slice(offset, offset + length).buffer };
    },
  });
  return { state, open };
}

const splats = (bytes: Uint8Array) => extractSurfelBlocks(bytes).flatMap((b) => decodeSurfelBlock(b));

function bundle(metadata: Record<string, unknown>, tiles: { face: number; order: number; ix: number; iy: number; data: Uint8Array }[]): Uint8Array {
  const dir = mkdtempSync(join(tmpdir(), "equat-source-"));
  try {
    const path = join(dir, "bundle.equat");
    writeEquatFile(path, tiles.map((t) => ({ ...t, length: t.data.byteLength, read: () => t.data })), {
      metadata, bounds: [129.72, 33.17, 129.73, 33.18], center: [129.725, 33.175],
      tileType: PmtilesTileType.Mlt, internal: { compression: PmtilesCompression.Gzip, compress: (b) => gzipSync(b) },
    });
    return new Uint8Array(readFileSync(path));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const METADATA = { kind: "surfels", encoding: "surfel-block-v6", xy: "face", lat: "authalic", attribution: "someone", equaltiles: { spec: "0.1", extent: 8192, tileY: "up" } };
const tile = wrapSurfelBlock(encodeSurfelBlock([{ x: 0.25, y: 0.75, z: 12, r: 1, g: 2, b: 3, a: 255, sx: 1, sy: 1, sz: 0.1, qw: 1, qx: 0, qy: 0, qz: 0 }]));

test("a view's tiles are chosen, read from the .equat file and decoded, without a browser", async () => {
  setLatitudeMode("authalic");
  const at = lonLatToXYF(129.725, 33.175);
  const order = 15, ix = Math.floor(at.x * 2 ** order), iy = Math.floor(at.y * 2 ** order);
  const { open, state } = memory(bundle(METADATA, [{ face: at.face, order, ix, iy, data: tile }]));
  setLatitudeMode("geodetic"); // the loader takes it from the file
  const source = await loadEquat("bundle.equat?v=1", "https://x.test/", open);
  assert.deepEqual([source.minzoom, source.maxzoom, source.attribution], [order + 2, order + 2, "someone"]);
  const wanted = toTileAddress({ order, face: at.face, ix, iy });
  assert.ok(source.index.within([129.72, 33.17, 129.73, 33.18], order + 2).some((t) => t.x === wanted.x && t.y === wanted.y));
  assert.deepEqual(splats((await source.read!(wanted))!), splats(tile));
  assert.equal(await source.read!({ ...wanted, x: wanted.x + 1 }), null);
  assert.equal(state.reads, 1, "a small file is read whole by the first request");
});

test("with leaf directories: a failed leaf read is tried again, an aborted tile does not fail the others", async () => {
  // Lengths that do not compress away, so that the directory does not fit in the first 16 KiB.
  const tiles = Array.from({ length: 30000 }, (_, i) => ({ face: 1, order: 15, ix: i % 200, iy: Math.floor(i / 200), data: new Uint8Array(1 + (Math.imul(Math.imul(i, 0x9e3779b1) ^ (i >>> 3), 0x85ebca6b) >>> 24)).fill(i % 251) }));
  const { open, state } = memory(bundle(METADATA, tiles));
  const archive = await openEquat(open());
  assert.ok(archive.header.leafLength > 0);
  const t = tiles[12345]!;
  state.fail = 1;
  await assert.rejects(archive.tile(t.face, t.order, t.ix, t.iy), /network/);
  assert.deepEqual(await archive.tile(t.face, t.order, t.ix, t.iy), t.data);
  const u = tiles[29999]!; // in another leaf
  const stop = new AbortController();
  const aborted = archive.tile(u.face, u.order, u.ix, u.iy, stop.signal);
  const other = archive.tile(u.face, u.order, u.ix, u.iy);
  stop.abort();
  await assert.rejects(aborted);
  assert.deepEqual(await other, u.data);
});

test("a bundle of another kind is refused by name", async () => {
  const { open } = memory(bundle({ ...METADATA, kind: "elevation" }, [{ face: 1, order: 5, ix: 0, iy: 0, data: tile }]));
  await assert.rejects(loadEquat("b.equat", "https://x.test/", open), /"elevation" is not surfels/);
});

test("a file written by hfu/equat's `equat pack` is read (test/fixtures/equat-pack)", async () => {
  const file = new Uint8Array(readFileSync("test/fixtures/equat-pack/bundle.equat"));
  const archive = await openEquat(memory(file).open());
  assert.equal(archive.metadata.kind, "surfels");
  assert.deepEqual([archive.header.minOrder, archive.header.maxOrder, archive.header.faceMask], [5, 6, 2]);
  assert.deepEqual(splats((await archive.tile(1, 6, 7, 9))!).map((s) => s.r), [20]);
  const source = await loadEquat("bundle.equat", "https://x.test/", memory(file).open);
  assert.equal(source.attribution, "fixture");
});

test("isEquatUrl: by the file's name", () => {
  for (const u of ["a/bundle.equat", "https://x.test/b.equat?v=2"]) assert.ok(isEquatUrl(u), u);
  for (const u of ["a/index.json", "a/b.pmtiles", "equat/tilejson.json"]) assert.ok(!isEquatUrl(u), u);
});

test("F1: an aborted tile gives up at once while its leaf is still being read, and the read goes on for the tile that shares it", async () => {
  const tiles = Array.from({ length: 30000 }, (_, i) => ({ face: 1, order: 15, ix: i % 200, iy: Math.floor(i / 200), data: new Uint8Array(1 + (Math.imul(Math.imul(i, 0x9e3779b1) ^ (i >>> 3), 0x85ebca6b) >>> 24)).fill(i % 251) }));
  const file = bundle(METADATA, tiles);
  const slow: Source = {
    getKey: () => "slow",
    async getBytes(offset: number, length: number): Promise<RangeResponse> {
      if (offset > 16384) await new Promise((r) => setTimeout(r, 150)); // past the first 16 KiB: a leaf or a tile, slowly
      return { data: file.slice(offset, offset + length).buffer };
    },
  };
  const archive = await openEquat(slow);
  const u = tiles[29999]!;
  const stop = new AbortController();
  const aborted = archive.tile(u.face, u.order, u.ix, u.iy, stop.signal);
  const other = archive.tile(u.face, u.order, u.ix, u.iy);
  const t0 = performance.now();
  setTimeout(() => stop.abort(), 10);
  await assert.rejects(aborted);
  assert.ok(performance.now() - t0 < 100, `rejected after ${performance.now() - t0} ms, not after the leaf read`);
  assert.deepEqual(await other, u.data);
});
