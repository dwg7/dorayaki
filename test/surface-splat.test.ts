import { test } from "node:test";
import assert from "node:assert/strict";
import { depthSlope } from "../demo/src/surface-splat.js";

/** A column-major perspective matrix (fov 45 degrees, aspect 1.5, near 0.1, far 100) times a translation of the eye. */
function perspective(): number[] {
  const f = 1 / Math.tan((45 * Math.PI) / 360), near = 0.1, far = 100;
  const C = (far + near) / (near - far), D = (2 * far * near) / (near - far);
  // x' = f/aspect x, y' = f y, z' = C z + D, w' = -z   (view space; the camera looks down -z)
  return [f / 1.5, 0, 0, 0, 0, f, 0, 0, 0, 0, C, -1, 0, 0, D, 0];
}

test("E067: depthSlope: z = k w + m for a perspective matrix, and a metre along the axis is one w unit", () => {
  const m = perspective();
  const { k, wPerMetre } = depthSlope(m);
  assert.ok(Math.abs(wPerMetre - 1) < 1e-12);
  // two points on the view axis at distances 5 and 8: z changes by k times the change of w
  const clip = (d: number): [number, number] => [m[10]! * -d + m[14]!, m[11]! * -d];
  const [z1, w1] = clip(5), [z2, w2] = clip(8);
  assert.ok(Math.abs((z2 - z1) / (w2 - w1) - k) < 1e-9);
});

test("E067: depthSlope: a rotated and scaled view gives the same k and the matching scale", () => {
  const m = perspective();
  const s = 3, a = 0.7, c = Math.cos(a), sn = Math.sin(a);
  // rotate the world about the y axis and scale by s before the projection: columns 0 and 2 of the 3x3 part mix, all scaled
  const R = [c * s, 0, -sn * s, 0, s, 0, sn * s, 0, c * s]; // 3x3 column-major
  const mat = (row: number): number[] => [0, 1, 2].map((col) => m[col * 4 + row]! );
  const out = new Array<number>(16).fill(0);
  for (let row = 0; row < 4; row++) {
    const [r0, r1, r2] = mat(row) as [number, number, number];
    for (let col = 0; col < 3; col++) out[col * 4 + row] = r0 * R[col * 3]! + r1 * R[col * 3 + 1]! + r2 * R[col * 3 + 2]!;
    out[12 + row] = m[12 + row]!;
  }
  const base = depthSlope(m), rot = depthSlope(out);
  assert.ok(Math.abs(rot.k - base.k) < 1e-9);
  assert.ok(Math.abs(rot.wPerMetre - s) < 1e-9);
});

test("E067: depthSlope of a degenerate matrix is zero, not NaN", () => {
  assert.deepEqual(depthSlope(new Array(16).fill(0)), { k: 0, wPerMetre: 0 });
});
