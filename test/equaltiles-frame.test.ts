import assert from "node:assert/strict";
import { test } from "node:test";
import { exactMercator, exactMetres, frameError, frameWarp, hpxFrame, metresToUv, uvToMetres, WARP_BELOW, warpMetres } from "../src/equaltiles/frame.js";
import { lonLatToXYF, setLatitudeMode } from "../src/equaltiles/geo.js";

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

/** The largest distance over a tile between the exact position of a face coordinate, stored in 13 bits, and where a reader puts it. */
function worstPlacement(t: { order: number; face: number; ix: number; iy: number }, warped: boolean): { worst: number; step: number } {
  const f = hpxFrame(t);
  const warp = warped ? frameWarp(t, f) : undefined;
  let worst = 0;
  for (let i = 0; i <= 40; i++) for (let j = 0; j <= 40; j++) {
    const u = i === 40 ? 8191 / 8192 : i / 40, v = j === 40 ? 8191 / 8192 : j / 40;
    const su = Math.min(8191, Math.round(u * 8192)) / 8192, sv = Math.min(8191, Math.round(v * 8192)) / 8192; // as encoded
    const [east, south] = uvToMetres(f, su, sv);
    const [de, ds] = warp ? warpMetres(warp, su, sv) : [0, 0];
    const exact = exactMetres(t, f, su, sv);
    worst = Math.max(worst, Math.hypot(east + de - exact[0], south + ds - exact[1]));
  }
  return { worst, step: Math.hypot(f.uv[0], f.uv[1]) / 8192 };
}

for (const mode of ["authalic", "geodetic"] as const) {
  test(`face coordinates are placed within a 13 bit step at every order, Sasebo, ${mode} (D37)`, () => {
    setLatitudeMode(mode);
    try {
      const q = lonLatToXYF(129.7215, 33.1768);
      for (let order = 5; order <= 15; order++) {
        const n = 2 ** order;
        const tile = { order, face: q.face, ix: Math.floor(q.x * n), iy: Math.floor(q.y * n) };
        const { worst, step } = worstPlacement(tile, order < WARP_BELOW);
        assert.ok(worst < step / 2, `order ${order}: ${worst} m against a step of ${step} m`);
      }
    } finally { setLatitudeMode("geodetic"); }
  });
}

test("without the correction a low order is off by far more than a step", () => {
  const q = lonLatToXYF(129.7215, 33.1768);
  const { worst, step } = worstPlacement({ order: 6, face: q.face, ix: Math.floor(q.x * 64), iy: Math.floor(q.y * 64) }, false);
  assert.ok(worst > 10 * step, `${worst} m`);
});

test("the correction is exact at its nine nodes", () => {
  const q = lonLatToXYF(129.7215, 33.1768);
  const t6 = { order: 6, face: q.face, ix: Math.floor(q.x * 64), iy: Math.floor(q.y * 64) };
  const f = hpxFrame(t6), warp = frameWarp(t6, f);
  for (const u of [0, 0.5, 1]) for (const v of [0, 0.5, 1]) {
    const [e, s] = uvToMetres(f, u, v), [de, ds] = warpMetres(warp, u, v), exact = exactMetres(t6, f, u, v);
    assert.ok(Math.hypot(e + de - exact[0], s + ds - exact[1]) < 1e-6);
  }
});
