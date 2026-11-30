import { test } from "node:test";
import assert from "node:assert/strict";

import { parseZone, zoneProjection, zoneToLatLng } from "../src/geodesy/transverse-mercator.js";
import { jprcsToLatLng } from "../src/geodesy/jprcs.js";
import { TileFramer, exactTileUnits, planePointOfTileUnits } from "../src/geodesy/tile-frame.js";

// Reference values: PROJ 9 cs2cs (EPSG:25831 and EPSG:32755 to EPSG:4326), 2026-11-30.
const CASES: [string, number, number, number, number][] = [
  ["utm31n", 594000, 5752000, 51.9108038505, 4.3665700421], // Rotterdam
  ["utm31n", 300000, 5000000, 45.1251538487, 0.4568765102], // 200 km west of the central meridian
  ["utm55s", 700000, 6000000, -36.1240958321, 149.2223913854], // southern hemisphere
];

test("UTM zones convert to latitude and longitude as PROJ does, to better than a millimetre", () => {
  for (const [zone, e, n, lat, lng] of CASES) {
    const g = zoneToLatLng(zone, n, e);
    assert.ok(Math.abs(g.lat - lat) < 1e-8, `${zone} lat ${g.lat} vs ${lat}`);
    assert.ok(Math.abs(g.lng - lng) < 1e-8, `${zone} lng ${g.lng} vs ${lng}`);
  }
});

test("plane rectangular zones are the same Transverse Mercator", () => {
  assert.deepEqual(zoneToLatLng(8, -96006.9375, 28793.027), jprcsToLatLng(8, -96006.9375, 28793.027));
});

test("zones parse and unknown zones are rejected", () => {
  assert.equal(parseZone("8"), 8);
  assert.equal(parseZone("UTM31N"), "utm31n");
  assert.equal(zoneProjection("utm31n").lng0, 3);
  assert.equal(zoneProjection("utm55s").falseNorthing, 10000000);
  for (const z of [0, 20, "utm0n", "utm61n", "utm31", "rd"]) assert.throws(() => zoneProjection(z), RangeError);
  assert.throws(() => new TileFramer("utm99n", 17), RangeError);
});

test("the framer works in a UTM zone: tile centres found, points placed in their tile", () => {
  const [e, n] = planePointOfTileUnits("utm31n", 17, 67125.5, 43180.5);
  const [u, v] = exactTileUnits("utm31n", 17, e, n);
  assert.ok(Math.abs(u - 67125.5) < 1e-9 && Math.abs(v - 43180.5) < 1e-9);
  const framer = new TileFramer("utm31n", 17);
  for (let i = 0; i < 200; i++) {
    const pe = 594000 + ((i * 37) % 1000), pn = 5752000 + ((i * 91) % 1000);
    const loc = framer.locate(pe, pn);
    const [pu, pv] = exactTileUnits("utm31n", 17, pe, pn);
    assert.equal(loc.clamped, false);
    assert.ok(Math.abs(loc.x + loc.east / loc.widthMetres - pu) * loc.widthMetres < 0.005);
    assert.ok(Math.abs(loc.y + loc.south / loc.widthMetres - pv) * loc.widthMetres < 0.005);
  }
});
