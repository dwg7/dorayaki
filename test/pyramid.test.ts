import assert from "node:assert/strict";
import { test } from "node:test";

import { keepLargest, mergeChildren } from "../src/pointcloud/pyramid.js";
import { rotationAxes } from "../src/splat.js";
import type { Splat } from "../src/surfel-block.js";

// A flat, level splat (normal up) of radius r metres at tile-local (x, y), height z.
const flat = (x: number, y: number, z: number, r: number, c = 100): Splat => ({ x, y, z, sx: r, sy: r, sz: 0.05, qw: 1, qx: 0, qy: 0, qz: 0, r: c, g: c, b: c, a: 242 });

test("pyramid (D30): four children's level ground becomes level splats on the parent, within the tile and the splat limit", () => {
  const parent = { z: 12, x: 3526, y: 1650 };
  const children = [0, 1].flatMap((dx) => [0, 1].map((dy) => {
    const splats: Splat[] = [];
    for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) splats.push(flat((i + 0.5) / 40, (j + 0.5) / 40, 10, 50));
    return { tile: { z: 13, x: parent.x * 2 + dx, y: parent.y * 2 + dy }, splats };
  }));
  const out = mergeChildren(parent, children, { maxSplats: 1000 });
  assert.ok(out.length > 0 && out.length <= 1000, `${out.length} splats`);
  for (const s of out) {
    assert.ok(s.x >= 0 && s.x < 1 && s.y >= 0 && s.y < 1);
    assert.ok(Math.abs(s.z - 10) < 1e-6, `height kept: ${s.z}`);
    // The smallest scale's axis is the normal: up.
    const axes = rotationAxes([s.qw, s.qx, s.qy, s.qz]);
    const sc = [s.sx, s.sy, s.sz];
    const k = sc.indexOf(Math.min(...sc));
    assert.ok(Math.abs(axes[k]![2]!) > 0.99, "normal up");
    assert.equal(s.r, 100);
  }
});

test("pyramid (D30): a coarser grid when the children hold too many cells; a tile that is not a child is refused", () => {
  const parent = { z: 10, x: 881, y: 412 };
  const splats: Splat[] = [];
  for (let i = 0; i < 100; i++) for (let j = 0; j < 100; j++) splats.push(flat((i + 0.5) / 100, (j + 0.5) / 100, 0, 20));
  const out = mergeChildren(parent, [{ tile: { z: 11, x: 1762, y: 824 }, splats }], { maxSplats: 300 });
  assert.ok(out.length <= 300 && out.length > 50, `${out.length}`);
  assert.throws(() => mergeChildren(parent, [{ tile: { z: 11, x: 1000, y: 824 }, splats }], { maxSplats: 300 }), /not a child/);
  assert.deepEqual(mergeChildren(parent, [], { maxSplats: 10 }), []);
});

test("keepLargest (D31): keeps the largest by area, in their order", () => {
  const s = [flat(0, 0, 0, 1), flat(0, 0, 0, 5), flat(0, 0, 0, 2), flat(0, 0, 0, 4)];
  assert.deepEqual(keepLargest(s, 2).map((x) => x.sx), [5, 4]);
  assert.equal(keepLargest(s, 10).length, 4);
});
