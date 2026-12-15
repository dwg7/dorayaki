import assert from "node:assert/strict";
import { test } from "node:test";
import { exactMercator, exactMetres, frameError, hpxFrame, metresToUv, uvToMetres } from "../src/equaltiles/frame.js";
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

test("exact placement through the flat frame keeps the interior exact at order 6 (E073)", () => {
  // Sasebo, order 6: a tile is 103 km wide and the flat frame alone is off by 668 m at a corner.
  const q = lonLatToXYF(129.7215, 33.1768);
  const o6 = { order: 6, face: q.face, ix: Math.floor(q.x * 64), iy: Math.floor(q.y * 64) };
  assert.ok(frameError(o6) > 100);
  const f = hpxFrame(o6);
  let worstInterior = 0;
  for (let i = 1; i < 20; i++) for (let j = 1; j < 20; j++) {
    const [east, south] = exactMetres(o6, f, i / 20, j / 20);
    const [u, v] = metresToUv(f, east, south);
    if (u < 0 || u >= 1 || v < 0 || v >= 1) continue; // the edge band: clamped by the builder
    const [e2, s2] = uvToMetres(f, u, v);
    worstInterior = Math.max(worstInterior, Math.hypot(e2 - east, s2 - south));
  }
  assert.ok(worstInterior < 1e-6, `interior error ${worstInterior} m`);
  // The flat frame alone puts the same points off by hundreds of metres.
  const [e0, s0] = uvToMetres(f, 0.9, 0.9), [e1, s1] = exactMetres(o6, f, 0.9, 0.9);
  assert.ok(Math.hypot(e0 - e1, s0 - s1) > 10);
});
