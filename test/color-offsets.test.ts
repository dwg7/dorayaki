import assert from "node:assert/strict";
import { test } from "node:test";

import { srgbToLab } from "../src/pointcloud/color-match.js";
import { colorOffsetter, type ColorOffsetTable } from "../src/pointcloud/color-offsets.js";

const zero = [0, 0, 0, 0, 0, 0, 0, 0, 0];
// tile (100, 200), 250 m wide: cells x 500..504, y 1000..1004 -> field cells x 250..252, y 500..502
const table = (sheets: number[][]): ColorOffsetTable => ({ version: 1, field: { x0: 250, y0: 500, width: 3, height: 3, unit: 0.1, file: "f" }, sheets });

test("E051: a zero table leaves every color as it is", () => {
  const f = colorOffsetter(table([zero]), new Int8Array(27), 100, 200, 250);
  for (const [r, g, b] of [[0, 0, 0], [255, 255, 255], [17, 130, 201]] as [number, number, number][]) assert.deepEqual(f(0, 10, 10, 0, r, g, b), [r, g, b]);
});

test("E051: a sheet's offset moves only that sheet and that height class", () => {
  const f = colorOffsetter(table([zero, [10, 0, 0, 0, 0, 0, 0, 0, 0]]), new Int8Array(27), 100, 200, 250);
  assert.deepEqual(f(0, 10, 10, 0, 80, 90, 70), [80, 90, 70]);
  assert.deepEqual(f(1, 10, 10, 5, 80, 90, 70), [80, 90, 70]);
  const moved = f(1, 10, 10, 0, 80, 90, 70);
  assert.ok(Math.abs(srgbToLab(...moved)[0] - srgbToLab(80, 90, 70)[0] - 10) < 0.7);
});

test("E051: the field is looked up by the point's place, and is nothing outside its grid", () => {
  const field = new Int8Array(27); field[(2 * 3 + 2) * 3] = 80; // the south-east field cell: +8 in L
  const f = colorOffsetter(table([zero]), field, 100, 200, 250);
  assert.deepEqual(f(0, 10, 10, 0, 80, 90, 70), [80, 90, 70]);
  assert.ok(f(0, 240, 240, 0, 80, 90, 70)[1] > 100);
  assert.deepEqual(colorOffsetter(table([zero]), field, 900, 200, 250)(0, 240, 240, 0, 80, 90, 70), [80, 90, 70]);
});

test("E051: a sheet missing from the table and a field of the wrong size are errors", () => {
  assert.throws(() => colorOffsetter(table([zero]), new Int8Array(26), 100, 200, 250), /field holds/);
  assert.throws(() => colorOffsetter(table([zero]), new Int8Array(27), 100, 200, 250)(1, 0, 0, 0, 1, 2, 3), /no entry/);
});
