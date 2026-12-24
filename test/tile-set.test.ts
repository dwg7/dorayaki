/** The linter's tileset (scripts/tile-set.ts): an archive is read as tiles are asked about; a tile it lacks is marked missing. */
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { openTileSet } from "../scripts/tile-set.js";
import { toTileAddress } from "../src/equaltiles/address.js";
import { writeEquatFile } from "../src/equaltiles/equat-file.js";
import { lonLatToXYF, setLatitudeMode } from "../src/equaltiles/geo.js";
import { PmtilesCompression, PmtilesTileType } from "../src/pmtiles.js";

test("a .equat file and a tile directory answer the same questions", async () => {
  const dir = mkdtempSync(join(tmpdir(), "lint-tiles-"));
  try {
    setLatitudeMode("authalic");
    const at = { lng: 129.73, lat: 33.17 }, order = 15, n = 2 ** order;
    const p = lonLatToXYF(at.lng, at.lat);
    const ix = Math.floor(p.x * n), iy = Math.floor(p.y * n);
    const path = join(dir, "bundle.equat");
    writeEquatFile(path, [{ face: p.face, order, ix, iy, length: 3, read: () => new Uint8Array([1, 2, 3]) }], {
      metadata: { kind: "surfels", lat: "authalic", equaltiles: { spec: "0.1", extent: 8192, tileY: "up" } },
      bounds: [129.71, 33.16, 129.76, 33.19], center: [129.735, 33.175], tileType: PmtilesTileType.Mlt,
      internal: { compression: PmtilesCompression.None, compress: (b) => b },
    });
    const set = await openTileSet(path);
    const tile = set.tileAt(at.lng, at.lat);
    assert.deepEqual(tile, toTileAddress({ face: p.face, order, ix, iy }));
    const beside = toTileAddress({ face: p.face, order, ix: ix + 1, iy });
    assert.equal(set.need(tile), false);
    assert.equal(set.need(beside), false);
    assert.equal(await set.load(), 2);
    assert.equal(set.need(tile), true);
    assert.equal(set.size(tile), 3);
    assert.equal(set.index.has(beside), false);
    assert.equal(set.need(beside), false);
    assert.equal(await set.load(), 0);

    mkdirSync(join(dir, "tiles", "17", "1"), { recursive: true });
    writeFileSync(join(dir, "tiles", "17", "1", "2.mlt"), new Uint8Array(5));
    const listed = await openTileSet(join(dir, "tiles"));
    assert.equal(listed.size({ z: 17, x: 1, y: 2 }), 5);
    assert.equal(listed.known(), 1);
    assert.equal(await listed.load(), 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
