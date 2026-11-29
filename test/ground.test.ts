import assert from "node:assert/strict";
import { test } from "node:test";

import { groundOf } from "../demo/src/ground.js";

test("D32: the ground is the terrain where the map has terrain", () => {
  const g = groundOf({ getTerrain: () => ({}), queryTerrainElevation: ({ lng }) => lng * 2 });
  assert.equal(g(10, 33), 20);
});

test("D32: 0 m where the map has no terrain, whatever the query would say", () => {
  const g = groundOf({ getTerrain: () => null, queryTerrainElevation: () => 99 });
  assert.equal(g(10, 33), 0);
});

test("D32: unknown (null) where the terrain's tile has not arrived", () => {
  for (const h of [null, undefined, NaN]) {
    const g = groundOf({ getTerrain: () => ({}), queryTerrainElevation: () => h });
    assert.equal(g(10, 33), null);
  }
});

test("D32: terrain added later is followed", () => {
  let terrain: unknown = null;
  const g = groundOf({ getTerrain: () => terrain, queryTerrainElevation: () => 42 });
  assert.equal(g(0, 0), 0);
  terrain = {};
  assert.equal(g(0, 0), 42);
});
