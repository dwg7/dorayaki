import assert from "node:assert/strict";
import { test } from "node:test";

import { equalTilesIndex, placeEqualTile } from "../demo/src/equaltiles-source.js";
import { selectBudgetedTiles } from "../demo/src/mixed-selection.js";
import { fromTileAddress, hpxTilePoint, toTileAddress } from "../src/equaltiles/address.js";
import { lonLatToXYF } from "../src/equaltiles/geo.js";

const at = (lng: number, lat: number, order: number) => {
  const p = lonLatToXYF(lng, lat), n = 2 ** order;
  return toTileAddress({ order, face: p.face, ix: Math.floor(p.x * n), iy: Math.floor(p.y * n) });
};

test("an EqualTiles tile as a z/x/y address: there and back, and halving gives the parent", () => {
  for (const [lng, lat] of [[-73.975, 40.749], [139.7, 35.7], [10, -60], [-170, 80]] as const) {
    const t = at(lng, lat, 15);
    assert.deepEqual(toTileAddress(fromTileAddress(t)), t);
    for (let order = 14; order >= 9; order--) {
      const d = 15 - order;
      assert.deepEqual(at(lng, lat, order), { z: t.z - d, x: t.x >> d, y: t.y >> d });
    }
  }
});

test("the index lists the data's tiles under a view, and the budgeted selection covers it without overlap", () => {
  const bounds: [number, number, number, number] = [-73.99, 40.735, -73.96, 40.758];
  const index = equalTilesIndex(bounds, 9, 15, new Set([3]));
  assert.deepEqual(index.zooms, [11, 12, 13, 14, 15, 16, 17]);
  assert.ok(index.has(at(-73.975, 40.749, 15)));
  assert.ok(!index.has(at(-73.9, 40.749, 15)), "outside the data");
  assert.ok(index.within(bounds, 17).some((t) => t.x === at(-73.975, 40.749, 15).x && t.y === at(-73.975, 40.749, 15).y));
  const view = { lng: -73.975, lat: 40.749, zoom: 17, bearing: 29, pitch: 60, width: 1200, height: 800, centreZ: 0 };
  const chosen = selectBudgetedTiles(index, bounds, view, { maxBytes: 40e6, maxSplats: 4e6, priorBytes: () => 500_000 });
  assert.ok(chosen.some((t) => t.z === 17), "close up, the finest order");
  for (const a of chosen) for (const b of chosen) if (a.z < b.z) assert.ok(!(b.x >> (b.z - a.z) === a.x && b.y >> (b.z - a.z) === a.y));
});

test("the placement takes the block's (u, v) to the tile's corners on Web Mercator", () => {
  const t = at(-73.975, 40.749, 15);
  const { model, xy } = placeEqualTile(t, true);
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
    const X = model[0]! * (xy[0] * u + xy[2] * v) + model[12]!;
    const Y = model[5]! * (xy[1] * u + xy[3] * v) + model[13]!;
    const [lng, lat] = hpxTilePoint(t, u, v);
    assert.ok(Math.abs(X - (lng + 180) / 360) < 1e-8);
    assert.ok(Math.abs(Y - (0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI))) < 1e-8);
  }
});
