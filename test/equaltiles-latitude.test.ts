import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { authalicLatitude, geodeticLatitude, lonLatToXYF, setLatitudeMode, xyfToLonLat } from "../src/equaltiles/geo.js";
import { lonLatToXYF as sphere, xyfToLonLat as sphereBack } from "../src/equaltiles/healpix.js";
import { healpixMetadata, makeCatalog, readCatalog } from "../src/equaltiles/catalog.js";

afterEach(() => setLatitudeMode("geodetic"));

test("authalic latitude: the poles and the equator stay, the difference is at most 0.1283 degrees near 45", () => {
  assert.equal(authalicLatitude(0), 0);
  assert.equal(authalicLatitude(90), 90);
  assert.equal(authalicLatitude(-90), -90);
  let max = 0, at = 0;
  for (let d = 0; d <= 90; d += 0.1) { const diff = d - authalicLatitude(d); if (diff > max) { max = diff; at = d; } }
  assert.ok(Math.abs(max - 0.1283) < 0.0005 && Math.abs(at - 45) < 1, `max ${max} at ${at}`);
  assert.ok(Math.abs(33.2 - authalicLatitude(33.2) - 0.1175) < 0.001);
});

test("authalic latitude and back: exact to rounding (also at the poles' edge)", () => {
  for (let d = -90; d <= 90; d += 0.37) assert.ok(Math.abs(geodeticLatitude(authalicLatitude(d)) - d) < 1e-9, `${d}`);
  for (const d of [89.9999, -89.9999, 89.999, 0.0001, 33.179]) assert.ok(Math.abs(geodeticLatitude(authalicLatitude(d)) - d) < 1e-7, `${d}`);
});

test("geodetic is the default and is healpix.ts as it was; authalic moves a tile boundary by the latitude difference", () => {
  const a = lonLatToXYF(129.72, 33.18), b = sphere(129.72, 33.18);
  assert.deepEqual([a.face, a.x, a.y], [b.face, b.x, b.y]);
  setLatitudeMode("authalic");
  const c = lonLatToXYF(129.72, 33.18), d = sphere(129.72, authalicLatitude(33.18));
  assert.deepEqual([c.face, c.x, c.y], [d.face, d.x, d.y]);
  assert.notEqual(c.x, a.x);
});

test("there and back in both modes: face coordinates to longitude and geodetic latitude and again", () => {
  for (const mode of ["geodetic", "authalic"]) {
    setLatitudeMode(mode);
    for (const [lng, lat] of [[129.72, 33.18], [-73.975, 40.749], [139.7, 35.7], [10, -60], [-170, 80], [0.3, 0.2]] as const) {
      const p = lonLatToXYF(lng, lat), ll = xyfToLonLat(p.face, p.x, p.y);
      assert.ok(Math.abs(ll[0]! - lng) < 1e-9 && Math.abs(ll[1]! - lat) < 1e-9, `${mode} ${lng} ${lat} -> ${ll[0]} ${ll[1]}`);
    }
  }
  setLatitudeMode("geodetic");
  const m = xyfToLonLat(5, 0.3, 0.6), n = sphereBack(5, 0.3, 0.6);
  assert.deepEqual([m[0], m[1]], [n[0], n[1]]);
});

test("equal area on the ellipsoid: bands of equal face-area are bands of equal q (authalic mode), not of equal sin(geodetic latitude)", () => {
  // The tiles of the equatorial belt have equal y-spacing in z = sin(authalic latitude); the area of the ellipsoid between two latitudes is in
  // proportion to q, so equal z steps are equal areas only when z is the authalic latitude's sine.
  const E2 = (1 / 298.257223563) * (2 - 1 / 298.257223563), E = Math.sqrt(E2);
  const q = (s: number) => (1 - E2) * (s / (1 - E2 * s * s) - Math.log((1 - E * s) / (1 + E * s)) / (2 * E));
  const area = (lat0: number, lat1: number) => q(Math.sin((lat1 * Math.PI) / 180)) - q(Math.sin((lat0 * Math.PI) / 180));
  const zStep = (mode: "geodetic" | "authalic") => {
    setLatitudeMode(mode);
    const lat = (z: number) => xyfToLonLat(5, 0.5, 0.5 + z * 0.5)[1]!;   // a column of the equatorial face
    return [area(lat(0), lat(0.2)), area(lat(0.2), lat(0.4)), area(lat(0.4), lat(0.6))];
  };
  const spread = (a: number[]) => (Math.max(...a) - Math.min(...a)) / Math.min(...a);
  assert.ok(spread(zStep("authalic")) < 1e-6, "authalic: equal");
  assert.ok(spread(zStep("geodetic")) > 1e-4, "geodetic: not equal on the ellipsoid");
});

test("the catalog and the archive metadata say the latitude; without it the tileset is geodetic", () => {
  const base = { made: new Date(0), attribution: "x", minOrder: 5, maxOrder: 15, bounds: [0, 0, 1, 1] as [number, number, number, number], faces: [{ face: 1, file: "face1.pmtiles", tiles: 1, bytes: 1 }] };
  assert.equal(readCatalog(makeCatalog({ ...base, latitude: "authalic" })).latitude, "authalic");
  assert.equal(readCatalog(makeCatalog({ ...base, latitude: "geodetic" })).latitude, undefined);
  assert.equal(readCatalog(makeCatalog(base)).latitude, undefined);
  assert.equal((healpixMetadata(1, "authalic") as { latitude?: string }).latitude, "authalic");
  assert.equal((healpixMetadata(1) as { latitude?: string }).latitude, undefined);
});
