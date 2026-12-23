import { test } from "node:test";
import assert from "node:assert/strict";
import { equatMetadata, faceFileName, healpixMetadata, makeCatalog, readCatalog } from "../src/equaltiles/catalog.js";

const bounds: [number, number, number, number] = [-74, 40.7, -73.9, 40.8];

test("a catalog has the fields of SPEC.md section 7 and totals its faces", () => {
  const c = makeCatalog({
    made: new Date("2026-12-15T00:00:00Z"), attribution: "a", minOrder: 9, maxOrder: 15, bounds,
    faces: [{ face: 3, file: faceFileName(3), tiles: 228, bytes: 100 }, { face: 4, file: faceFileName(4), tiles: 2, bytes: 5 }],
  });
  assert.equal(c.format, "mlt");
  assert.equal(c.tiles, 230);
  assert.equal(c.bytes, 105);
  assert.equal(c.faces[0]!.file, "face3.pmtiles");
  assert.equal(c.made, "2026-12-15T00:00:00.000Z");
});

test("the archive metadata names the face-coordinate scheme", () => {
  assert.deepEqual(healpixMetadata(3), { scheme: "healpix-face", face: 3, z: "Norder", x: "ix", y: "iy", tileY: "up", xy: "face" });
});

test("a catalog is read back; anything else is refused with its name", () => {
  const c = makeCatalog({ made: new Date(0), attribution: "a", minOrder: 9, maxOrder: 15, bounds, faces: [{ face: 3, file: "face3.pmtiles", tiles: 1, bytes: 1 }] });
  const r = readCatalog(JSON.parse(JSON.stringify(c)));
  assert.equal(r.faces.get(3), "face3.pmtiles");
  assert.equal(r.maxOrder, 15);
  assert.throws(() => readCatalog({ faces: { "3": "x" }, minOrder: 9, maxOrder: 15, bounds }, "old.json"), /old\.json: not an EqualTiles catalog/);
  assert.throws(() => readCatalog({ faces: [], minOrder: 0, maxOrder: 1 }), /needs "bounds"/);
});

test("the latitude is written as SPEC.md's lat and ellipsoid, with the older name beside it", () => {
  const make = (latitude?: "authalic") => makeCatalog({ made: new Date(0), attribution: "a", minOrder: 9, maxOrder: 15, bounds, faces: [], ...(latitude ? { latitude } : {}) });
  const a = make("authalic"), g = make();
  assert.deepEqual([a.lat, a.ellipsoid, a.latitude], ["authalic", "GRS80", "authalic"]);
  assert.deepEqual([g.lat, g.latitude], ["geodetic", undefined]);
  assert.equal(healpixMetadata(3, "authalic").lat, "authalic");
});

test("lat is read first, the older latitude if there is no lat, and an unknown value is refused", () => {
  const c = { faces: [], minOrder: 0, maxOrder: 1, bounds };
  assert.equal(readCatalog({ ...c, lat: "authalic", ellipsoid: "GRS80" }).latitude, "authalic");
  assert.equal(readCatalog({ ...c, latitude: "authalic" }).latitude, "authalic");
  assert.equal(readCatalog({ ...c, lat: "geodetic", latitude: "authalic" }).latitude, "geodetic");
  assert.equal(readCatalog(c).latitude, undefined);
  assert.throws(() => readCatalog({ ...c, lat: "conformal" }, "x.json"), /x\.json: unknown lat "conformal"/);
});

test("a catalog names the payload and the face coordinates; an archive from before D37 has neither", () => {
  const c = makeCatalog({ made: new Date(0), attribution: "a", minOrder: 9, maxOrder: 15, bounds, faces: [] });
  assert.deepEqual([c.encoding, c.xy], ["surfel-block-v6", "face"]);
  assert.equal(readCatalog(JSON.parse(JSON.stringify(c))).faceCoordinates, true);
  const old = { faces: [], minOrder: 0, maxOrder: 1, bounds };
  assert.equal(readCatalog(old).faceCoordinates, false);
  assert.equal(readCatalog({ ...old, encoding: "surfel-block-v6" }).faceCoordinates, false);
  assert.throws(() => readCatalog({ ...old, encoding: "surfel-block-v7" }, "x.json"), /x\.json: unknown encoding/);
  assert.throws(() => readCatalog({ ...old, xy: "frame" }, "x.json"), /x\.json: unknown xy/);
});

test("the .equat metadata is the catalog at the top level, without faces, bytes and the old latitude", () => {
  const c = makeCatalog({ made: new Date(0), attribution: "a", latitude: "authalic", minOrder: 5, maxOrder: 15, bounds: [1, 2, 3, 4], faces: [] });
  const m = equatMetadata("n", c) as Record<string, unknown>;
  assert.deepEqual([m.name, m.kind, m.encoding, m.xy, m.lat, m.ellipsoid, m.minOrder, m.maxOrder], ["n", "surfels", "surfel-block-v6", "face", "authalic", "GRS80", 5, 15]);
  assert.deepEqual(["faces", "bytes", "latitude"].filter((k) => k in m), []);
  assert.deepEqual(m.equaltiles, { spec: "0.1", extent: 8192, tileY: "up" });
});
