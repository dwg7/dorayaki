import assert from "node:assert/strict";
import { test } from "node:test";
import { zxyToTileId } from "pmtiles";

import { decodeSizeTable, encodeSizeTable, SIZE_UNIT } from "../demo/src/size-table.js";

const at = (z: number, x: number, y: number, bytes: number) => ({ id: zxyToTileId(z, x, y), bytes });

test("size table: sizes come back rounded up to the unit, and a tile it lacks is 0", () => {
  const table = decodeSizeTable(encodeSizeTable([at(17, 112000, 52000, 2_000_000), at(6, 55, 25, 1), at(16, 56000, 26000, SIZE_UNIT), at(21, 1_800_000, 850_000, 0)]));
  assert.equal(table.tiles, 4);
  assert.equal(table.get({ z: 6, x: 55, y: 25 }), SIZE_UNIT);
  assert.equal(table.get({ z: 16, x: 56000, y: 26000 }), SIZE_UNIT);
  assert.equal(table.get({ z: 17, x: 112000, y: 52000 }), Math.ceil(2_000_000 / SIZE_UNIT) * SIZE_UNIT);
  assert.equal(table.get({ z: 21, x: 1_800_000, y: 850_000 }), 0); // an id above 2^32
  assert.equal(table.get({ z: 17, x: 0, y: 0 }), 0);
});

test("size table: a tile too large for the smallest unit widens the unit", () => {
  const bytes = 10_000_000;
  const got = decodeSizeTable(encodeSizeTable([at(10, 1, 1, bytes)])).get({ z: 10, x: 1, y: 1 });
  assert.ok(got >= bytes && got < bytes * 1.01);
});

test("size table: empty, repeated ids, and malformed input", () => {
  assert.equal(decodeSizeTable(encodeSizeTable([])).tiles, 0);
  assert.throws(() => encodeSizeTable([{ id: 5, bytes: 1 }, { id: 5, bytes: 2 }]), /repeated/);
  const good = encodeSizeTable([{ id: 300, bytes: 100 }, { id: 90_000, bytes: 100 }]);
  assert.throws(() => decodeSizeTable(good.subarray(0, good.length - 1)), /size table/);
  assert.throws(() => decodeSizeTable(new Uint8Array([...good, 0])), /size table/);
  assert.throws(() => decodeSizeTable(new Uint8Array(12)), /not a size table/);
  const huge = good.slice();
  new DataView(huge.buffer).setUint32(8, 1e9, true);
  assert.throws(() => decodeSizeTable(huge), /count/);
});
