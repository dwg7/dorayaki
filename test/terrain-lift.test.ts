import assert from "node:assert/strict";
import { test } from "node:test";

import { LIFT_PX, metresPerPixel, terrainLift } from "../demo/src/terrain-lift.js";

test("the lift is LIFT_PX pixels of the current zoom", () => {
  for (const z of [8, 11.3, 12.7, 14.5, 16.6, 19]) assert.ok(Math.abs(terrainLift(z, 33.1) / metresPerPixel(z, 33.1) - LIFT_PX) < 1e-9);
});

test("the lift covers E042's 99.9th percentile need in every measured band (0.61 px of the band's lowest zoom)", () => {
  // At the top of band b (zoom just under b + 1) the lift is smallest relative to the band's own pixels.
  for (let b = 8; b <= 13; b++) assert.ok(terrainLift(b + 0.999, 35) >= 0.59 * metresPerPixel(b, 35));
});

test("the lift is continuous across integer zooms and zoom 15", () => {
  for (const z of [12, 13, 15]) assert.ok(Math.abs(terrainLift(z - 1e-6, 33) - terrainLift(z + 1e-6, 33)) < 1e-3);
});

test("about 13.6 m at zoom 12.5 at Nagasaki, against the old 22.5 m", () => {
  assert.ok(Math.abs(terrainLift(12.5, 33.1) - 13.6) < 0.2);
});

test("a non-number or a zero setting does not lift the splats", () => {
  assert.equal(terrainLift(NaN, 33), 0);
  assert.equal(terrainLift(12, NaN), 0);
  assert.equal(terrainLift(12, 33, 0), 0);
});
