import assert from "node:assert/strict";
import { test } from "node:test";

import { equalTilesIndex, faceRanges, placeEqualTile } from "../demo/src/equaltiles-source.js";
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

test("F4: the face ranges of a rectangle reach the edge of each face it crosses (London, over the 0 meridian)", () => {
  for (const box of [[-0.1, 51.45, 0.1, 51.55], [-0.02, 51.5, 0.013, 51.51], [89.9, 10, 90.1, 12]] as const) {
    const [w, s, e, n] = box;
    const dense = new Map<number, [number, number, number, number]>();
    for (let i = 0; i <= 400; i++) for (let j = 0; j <= 400; j++) {
      const p = lonLatToXYF(w + ((e - w) * i) / 400, s + ((n - s) * j) / 400);
      const r = dense.get(p.face);
      if (!r) dense.set(p.face, [p.x, p.y, p.x, p.y]);
      else { r[0] = Math.min(r[0], p.x); r[1] = Math.min(r[1], p.y); r[2] = Math.max(r[2], p.x); r[3] = Math.max(r[3], p.y); }
    }
    const got = faceRanges([w, s, e, n]);
    assert.deepEqual([...got.keys()].sort(), [...dense.keys()].sort());
    for (const [face, d] of dense) {
      const g = got.get(face)!;
      const extent = Math.max(d[2] - d[0], d[3] - d[1]);
      for (let k = 0; k < 4; k++) {
        // the range holds what a dense sampling finds, to a thousandth of the extent
        const slack = 0.002 * extent + 1e-9;
        if (k < 2) assert.ok(g[k]! <= d[k]! + slack, `face ${face} [${box}] low side ${k}: ${g[k]} against ${d[k]}`);
        else assert.ok(g[k]! >= d[k]! - slack, `face ${face} [${box}] high side ${k}: ${g[k]} against ${d[k]}`);
      }
    }
  }
});
