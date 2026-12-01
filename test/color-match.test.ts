import assert from "node:assert/strict";
import { test } from "node:test";

import { colorMatcher, GroundGrid, heightClass, LabAccumulator, labToSrgb, sheetCode, sheetProject, srgbToLab, type ColorMatchTable } from "../src/pointcloud/color-match.js";

test("E033 Lab: sRGB -> Lab -> sRGB returns the same color; white and black at L 100 and 0", () => {
  for (const c of [[0, 0, 0], [255, 255, 255], [64, 128, 32], [200, 40, 90], [17, 190, 250]] as const) {
    const lab = srgbToLab(c[0], c[1], c[2]);
    assert.deepEqual(labToSrgb(lab[0], lab[1], lab[2]), [...c]);
  }
  assert.ok(Math.abs(srgbToLab(255, 255, 255)[0] - 100) < 0.01);
  assert.ok(Math.abs(srgbToLab(0, 0, 0)[0]) < 0.01);
});

test("E033 heightClass: ground under 0.5 m, raised over 2 m, the rest by the whole", () => {
  assert.equal(heightClass(0.2), "ground");
  assert.equal(heightClass(1), "all");
  assert.equal(heightClass(5), "raised");
});

test("E033 colorMatcher: the reference and unknown projects keep their colors; another project's class mean goes to the reference's", () => {
  const blue = new LabAccumulator(), ref = new LabAccumulator();
  for (let i = 0; i < 3000; i++) {
    const k = i % 30;
    blue.add(60 + k, 110 + k, 160 + k, "ground"); ref.add(90 + k, 100 + k, 70 + k, "ground");
    blue.add(40 + k, 90 + k, 120 + k, "raised"); ref.add(40 + k, 70 + k, 40 + k, "raised");
  }
  const table: ColorMatchTable = { reference: "sasebo", projects: { sasebo: ref.stats(), saikai: blue.stats() }, sheets: { "01JE8522": "saikai" } };
  assert.equal(colorMatcher(table, "sasebo"), undefined);
  assert.equal(colorMatcher(table, "elsewhere"), undefined);
  const m = colorMatcher(table, table.sheets[sheetCode("/x/01JE8522.las")])!;
  const near = (a: number[], b: number[], tol: number) => a.every((v, i) => Math.abs(v - b[i]!) <= tol);
  // The middle of each class maps to (about) the middle of the reference's class.
  assert.ok(near(m(75, 125, 175, 0.1), [105, 115, 85], 3), `${m(75, 125, 175, 0.1)}`);
  assert.ok(near(m(55, 105, 135, 8), [55, 85, 55], 3), `${m(55, 105, 135, 8)}`);
});

test("E033 GroundGrid: the lowest point within the window is the ground; a roof 6 m up is raised", () => {
  const g = new GroundGrid(0, 0, 100, 100);
  for (let e = 0; e < 100; e += 0.5) for (let n = 0; n < 100; n += 0.5) g.add(e, n, e > 40 && e < 50 && n > 40 && n < 50 ? 16 : 10);
  g.finish();
  assert.equal(g.above(20, 20, 10), 0);
  assert.equal(g.above(45, 45, 16), 6);
  assert.equal(heightClass(g.above(45, 45, 16)), "raised");
});

test("E045 sheetCode: the map sheet code whatever the project's file naming", () => {
  assert.equal(sheetCode("/x/01JE7723.las"), "01JE7723");
  assert.equal(sheetCode("/x/01ke5811_org.las"), "01KE5811");
  assert.equal(sheetCode("01JE5014_org.LAS"), "01JE5014");
  assert.equal(sheetCode("/x/01JE7723_nocolor.las"), "01JE7723");
  assert.equal(sheetCode("/x/sample.las"), "sample");
  assert.equal(sheetCode("/x/01JE77231.las"), "01JE77231");
});

test("E049 sheetProject: a project in the file name wins over the sheet map", () => {
  const table = { projects: { "nagasaki-si": {}, "isahaya-si_oomura-si": {} }, sheets: { "01KF8112": "isahaya-si_oomura-si" } } as unknown as Pick<ColorMatchTable, "projects" | "sheets">;
  assert.equal(sheetProject("/x/01KF8112.las", table), "isahaya-si_oomura-si");
  assert.equal(sheetProject("/x/01KF8112-nagasaki-si.las", table), "nagasaki-si");
  assert.equal(sheetProject("/x/01kf8112_org.las", table), "isahaya-si_oomura-si");
  assert.equal(sheetProject("/x/01KF8112-unknown.las", table), "isahaya-si_oomura-si");
  assert.equal(sheetProject("/x/01KF9999.las", table), undefined);
});
