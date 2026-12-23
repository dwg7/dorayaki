import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gzipSync } from "node:zlib";

import { faceFileName, makeCatalog } from "../src/equaltiles/catalog.js";
import { takeTiles } from "../src/equaltiles/take.js";
import { wrapSurfelBlock } from "../src/mlt-frame.js";
import { writePmtilesFile } from "../src/pmtiles-file.js";
import { PmtilesCompression, PmtilesTileType } from "../src/pmtiles.js";
import { encodeSurfelBlock } from "../src/surfel-block.js";

const tile = wrapSurfelBlock(encodeSurfelBlock([{ x: 0.5, y: 0.5, z: 10, r: 1, g: 2, b: 3, a: 255, sx: 1, sy: 1, sz: 0.1, qw: 1, qx: 0, qy: 0, qz: 0 }]));

test("takeTiles lays out the orders from `from` up, unchanged, with what the pyramid phase reads; a legacy bundle only from 13", () => {
  const dir = mkdtempSync(join(tmpdir(), "take-"));
  try {
    const at = [{ z: 12, x: 1, y: 2 }, { z: 13, x: 3, y: 5 }, { z: 14, x: 6, y: 10 }];
    writePmtilesFile(join(dir, faceFileName(1)), at.map((t) => ({ ...t, read: () => tile })), {
      tileType: PmtilesTileType.Mlt, bounds: [129.7, 33.1, 129.8, 33.2], center: [129.75, 33.15, 14], metadata: {},
      internal: { compression: PmtilesCompression.Gzip, compress: (b) => gzipSync(b) },
    });
    const catalog = makeCatalog({ made: new Date(0), attribution: "", latitude: "authalic", minOrder: 12, maxOrder: 14, bounds: [129.7, 33.1, 129.8, 33.2], faces: [{ face: 1, file: faceFileName(1), tiles: 3, bytes: 0 }] });
    writeFileSync(join(dir, "index.json"), JSON.stringify(catalog));
    const out = join(dir, "out"), work = join(out, ".shards");
    const taken = takeTiles(dir, out, work, 13);
    assert.deepEqual(taken.map((t) => [t.order, t.face, t.ix, t.iy, t.splats]).sort(), [[13, 1, 3, 5, 1], [14, 1, 6, 10, 1]]);
    assert.deepEqual(new Uint8Array(readFileSync(join(out, "13/1/3/5.mlt"))), tile);
    assert.equal(readFileSync(join(work, ".latitude"), "utf8"), "authalic\n");
    assert.equal(JSON.parse(readFileSync(join(out, ".listed/slice-0-of-1.json"), "utf8")).listed.length, 2);
    assert.throws(() => takeTiles(dir, out, work, 13), /already has a build/);
    writeFileSync(join(dir, "index.json"), JSON.stringify({ ...catalog, xy: undefined }));
    assert.throws(() => takeTiles(dir, join(dir, "o2"), join(dir, "w2"), 12), /bent x, y/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
