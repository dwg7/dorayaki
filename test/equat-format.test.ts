import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";

import { equatHead, equatTile, equatTileId, readDirectory, readEquatHeader, type EquatOptions } from "../src/equaltiles/equat.js";
import { writeEquatFile, type EquatFileTile } from "../src/equaltiles/equat-file.js";
import { PmtilesCompression, PmtilesTileType } from "../src/pmtiles.js";

const options: EquatOptions = {
  metadata: { kind: "surfels", lat: "authalic", equaltiles: { spec: "0.1", extent: 8192, tileY: "up" } },
  bounds: [129.71, 33.16, 129.76, 33.19],
  center: [129.735, 33.175],
  tileType: PmtilesTileType.Mlt,
  internal: { compression: PmtilesCompression.Gzip, compress: (b) => gzipSync(b) },
};

test("TileIDs are Norder ascending, then face, then Morton with ix in the even bits (SPEC: UNIQ = TileID + 4)", () => {
  assert.equal(equatTileId(0, 0, 0, 0), 0);
  assert.equal(equatTileId(11, 0, 0, 0), 11);
  assert.equal(equatTileId(0, 1, 0, 0), 12);
  assert.equal(equatTileId(0, 1, 1, 0), 13);
  assert.equal(equatTileId(0, 1, 0, 1), 14);
  assert.equal(equatTileId(0, 1, 1, 1), 15);
  assert.equal(equatTileId(1, 1, 0, 0), 16);
  assert.equal(equatTileId(0, 2, 2, 1) + 4, 4 * 4 ** 2 + 6);
  assert.equal(equatTileId(1, 15, 0, 0) + 4, 4 * 4 ** 15 + 4 ** 15);
  for (const [face, order, ix, iy] of [[0, 0, 0, 0], [1, 13, 5000, 8191], [11, 24, 2 ** 24 - 1, 12345], [3, 15, 32767, 0]] as const) {
    assert.deepEqual(equatTile(equatTileId(face, order, ix, iy)), { face, order, ix, iy });
  }
  assert.throws(() => equatTileId(12, 1, 0, 0), RangeError);
  assert.throws(() => equatTileId(0, 1, 2, 0), RangeError);
  assert.throws(() => equatTileId(0, 25, 0, 0), RangeError);
});

test("the header has the SPEC's fixed offsets and reads back", () => {
  const ids = [equatTileId(1, 5, 1, 2), equatTileId(1, 6, 3, 4), equatTileId(3, 6, 0, 0)];
  const { head, tileDataLength } = equatHead(ids.map((tileId, i) => ({ tileId, length: 10 + i })), options);
  assert.deepEqual([...head.subarray(0, 8)], [0x65, 0x71, 0x75, 0x61, 0x74, 0, 0, 1]);
  assert.equal(tileDataLength, 33);
  const h = readEquatHeader(head);
  assert.deepEqual(
    [h.rootOffset, h.metadataOffset, h.addressedTiles, h.tileEntries, h.tileContents, h.dataLength],
    [144, 144 + h.rootLength, 3, 3, 3, 33],
  );
  assert.equal(h.dataOffset, head.byteLength);
  assert.deepEqual([head[0x60], head[0x61], head[0x62], head[0x63], head[0x64], head[0x65], head[0x76]], [1, 2, 1, 6, 5, 6, 5]);
  assert.equal(h.faceMask, 0b1010);
  assert.deepEqual(h.bounds, options.bounds);
  assert.deepEqual(h.center, options.center);
  assert.equal(head.subarray(0x81, 144).every((b) => b === 0), true);
  assert.deepEqual(JSON.parse(gunzipSync(head.subarray(h.metadataOffset, h.metadataOffset + h.metadataLength)).toString()), options.metadata);
  assert.deepEqual(readDirectory(gunzipSync(head.subarray(144, 144 + h.rootLength))).map((e) => [e.tileId, e.offset, e.length, e.runLength]),
    [[ids[0], 0, 10, 1], [ids[1], 10, 11, 1], [ids[2], 21, 12, 1]]);
});

test("a file that is not .equat, an unknown version and a short header are refused", () => {
  const { head } = equatHead([{ tileId: 0, length: 1 }], options);
  assert.throws(() => readEquatHeader(head.subarray(0, 100)), /shorter/);
  const other = head.slice();
  other.set([0x50, 0x4d, 0x54], 0);
  assert.throws(() => readEquatHeader(other), /magic/);
  const later = head.slice();
  later[7] = 2;
  assert.throws(() => readEquatHeader(later), /version 2/);
  assert.throws(() => equatHead([{ tileId: 5, length: 1 }, { tileId: 5, length: 1 }], options), /duplicate or unsorted/);
  assert.throws(() => equatHead([], options), /no tiles/);
});

test("many tiles get leaf directories, and the root fits in the first 16 KiB", () => {
  const index = Array.from({ length: 60000 }, (_, i) => ({ tileId: equatTileId(1, 15, 0, 0) + i * 3, length: 1 + (Math.imul(i, 0x9e3779b1) >>> 16) })); // lengths that do not compress away
  const { head } = equatHead(index, options);
  const h = readEquatHeader(head);
  assert.ok(h.leafLength > 0 && 144 + h.rootLength <= 16384);
  const dir = (from: number, length: number) => readDirectory(gunzipSync(head.subarray(from, from + length)));
  const leaves = dir(h.rootOffset, h.rootLength).flatMap((e) => {
    assert.equal(e.runLength, 0);
    return dir(h.leafOffset + e.offset, e.length);
  });
  assert.equal(leaves.length, index.length);
  let offset = 0;
  leaves.forEach((e, i) => {
    assert.equal(e.tileId, index[i]!.tileId);
    assert.equal(e.offset, offset);
    offset += e.length;
  });
});

test("writeEquatFile stores the tiles in TileID order and leaves nothing behind when a tile fails", () => {
  const dir = mkdtempSync(join(tmpdir(), "equat-"));
  try {
    const path = join(dir, "t.equat");
    const tile = (face: number, order: number, ix: number, iy: number, byte: number): EquatFileTile =>
      ({ face, order, ix, iy, length: 3, read: () => new Uint8Array([byte, byte, byte]) });
    const tiles = [tile(1, 6, 1, 1, 3), tile(1, 5, 0, 0, 1), tile(1, 6, 1, 0, 2)];
    const size = writeEquatFile(path, tiles, options);
    const file = readFileSync(path);
    const h = readEquatHeader(file);
    assert.equal(file.byteLength, size);
    assert.deepEqual([...file.subarray(h.dataOffset)], [1, 1, 1, 2, 2, 2, 3, 3, 3]);
    assert.throws(() => writeEquatFile(join(dir, "bad.equat"), [{ ...tiles[0]!, length: 4 }], options), /3 bytes, 4 were listed/);
    assert.deepEqual(readdirSync(dir), ["t.equat"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
