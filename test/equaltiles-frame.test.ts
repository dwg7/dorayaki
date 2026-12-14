import assert from "node:assert/strict";
import { test } from "node:test";
import { exactMercator, frameError, hpxFrame, metresToUv, uvToMetres } from "../src/equaltiles/frame.js";
import { lonLatToXYF } from "../src/equaltiles/healpix.js";

// Midtown Manhattan, order 15.
const p = lonLatToXYF(-73.9836, 40.7535);
const t = { order: 15, face: p.face, ix: Math.floor(p.x * 2 ** 15), iy: Math.floor(p.y * 2 ** 15) };

test("an EqualTiles frame follows the exact projection over its tile", () => {
  assert.equal(t.face, 3);
  assert.ok(frameError(t) < 0.05, `corner error ${frameError(t)} m`);
});

test("face coordinates go to metres and back", () => {
  const f = hpxFrame(t);
  const [east, south] = uvToMetres(f, 0.25, 0.75);
  const [u, v] = metresToUv(f, east, south);
  assert.ok(Math.abs(u - 0.25) < 1e-9 && Math.abs(v - 0.75) < 1e-9);
});

test("u points north-east and v north-west on the ground", () => {
  const c = exactMercator(t, 0.5, 0.5);
  const east = exactMercator(t, 1, 0.5), west = exactMercator(t, 0.5, 1);
  // Mercator y grows southward.
  assert.ok(east[0] > c[0] && east[1] < c[1]);
  assert.ok(west[0] < c[0] && west[1] < c[1]);
});
