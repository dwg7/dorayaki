import assert from "node:assert/strict";
import { test } from "node:test";

import { groundOf } from "michiyuki";
import { loadedGround, type TerrainMap } from "../demo/src/loaded-ground.js";

test("the ground is unknown while the DEM is loading, and MapLibre's answer otherwise", () => {
  let demState = "loading", elevation = 0;
  const map: TerrainMap = {
    getTerrain: () => ({}),
    queryTerrainElevation: () => 0,
    terrain: { getElevationAndDEMStateForLngLat: () => ({ elevation, demState }) },
    _camera: { transform: { tileZoom: 10 } },
  };
  const ground = groundOf(loadedGround(map, (lng, lat) => ({ lng, lat, wrap: () => null })));
  assert.equal(ground(130, 32), null);
  demState = "loaded"; elevation = 1300;
  assert.equal(ground(130, 32), 1300);
  demState = "none"; elevation = 0;
  assert.equal(ground(130, 32), 0);
  assert.equal(groundOf(loadedGround({ getTerrain: () => ({}), queryTerrainElevation: () => 7 }, () => { throw new Error(); }))(130, 32), 7);
});
