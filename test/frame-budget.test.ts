import assert from "node:assert/strict";
import { test } from "node:test";

import { FrameBudget } from "../demo/src/frame-budget.js";

/** Frames of `splats` splats at `ns` nanoseconds each, one every 16 ms, from `from` for `seconds`. */
function run(b: FrameBudget, ns: number, splats: number, from: number, seconds: number): number {
  let t = from;
  for (; t < from + seconds * 1000; t += 16) b.observe((ns * splats) / 1e6, splats, t);
  return t;
}

test("frame budget: before any sample it is the initial budget, clamped", () => {
  assert.equal(new FrameBudget({ targetMs: 33, initial: 4e6, max: 5e6 }).splats, 4e6);
  assert.equal(new FrameBudget({ targetMs: 33, initial: 9e6, max: 5e6 }).splats, 5e6);
  assert.equal(new FrameBudget({ targetMs: 33, initial: 4e6, max: 5e6 }).nsPerSplat, undefined);
  assert.throws(() => new FrameBudget({ targetMs: 0, initial: 1, max: 1 }), RangeError);
});

test("frame budget: a slow device is lowered at once to what fits the target", () => {
  const b = new FrameBudget({ targetMs: 33, mapMs: 5, initial: 4e6, max: 8e6 });
  run(b, 10, 4e6, 0, 5); // 10 ns a splat: 28 ms of room is 2.8 million splats
  assert.ok(Math.abs(b.splats - 2.8e6) < 0.1e6, `${b.splats}`);
  assert.ok(Math.abs(b.nsPerSplat! - 10) < 0.01);
});

test("frame budget: a fast device is raised slowly, 10 % a second, up to the ceiling", () => {
  const b = new FrameBudget({ targetMs: 33, mapMs: 5, initial: 4e6, max: 6e6 });
  let t = run(b, 4, 4e6, 0, 1); // 4 ns: 7 million would fit
  const first = b.splats;
  assert.ok(first <= 4.4e6 + 1, `rise limited: ${first}`);
  t = run(b, 4, 4e6, t, 10);
  assert.equal(b.splats, 6e6); // the ceiling
});

test("frame budget: inside the dead band nothing changes", () => {
  const b = new FrameBudget({ targetMs: 33, mapMs: 5, initial: 2.8e6, max: 8e6 });
  run(b, 10.5, 2.8e6, 0, 5); // 28 ms / 10.5 ns = 2.67 million: 5 % off
  assert.equal(b.splats, 2.8e6);
});

test("frame budget: a single heavy frame does not move the budget far (smoothed)", () => {
  const b = new FrameBudget({ targetMs: 33, mapMs: 5, initial: 2.8e6, max: 8e6 });
  let t = run(b, 10, 2.8e6, 0, 5);
  b.observe(100, 2.8e6, t); // one 100 ms frame
  t += 16;
  assert.ok(b.splats > 2.5e6, `${b.splats}`);
});

test("frame budget: frames with few splats, frozen budgets and bad times are ignored; reset forgets the cost", () => {
  const b = new FrameBudget({ targetMs: 33, initial: 4e6, max: 8e6 });
  b.observe(50, 1000, 0);
  b.observe(0, 4e6, 1);
  b.observe(NaN, 4e6, 2);
  assert.equal(b.nsPerSplat, undefined);
  b.freeze();
  b.observe(40, 4e6, 3);
  assert.equal(b.nsPerSplat, undefined);
  b.thaw();
  run(b, 10, 4e6, 10, 5);
  assert.notEqual(b.splats, 4e6);
  b.reset();
  assert.equal(b.splats, 4e6);
  assert.equal(b.nsPerSplat, undefined);
});

test("frame budget: it falls at once after a rise (lowered fast)", () => {
  const b = new FrameBudget({ targetMs: 33, mapMs: 5, initial: 4e6, max: 8e6 });
  let t = run(b, 4, 4e6, 0, 12);
  const high = b.splats;
  t = run(b, 12, high, t, 4); // the cost triples
  assert.ok(b.splats < high * 0.7, `${high} -> ${b.splats}`);
});

test("frame budget: the dear first frames of a load, then a still view, leave no cost behind", () => {
  const b = new FrameBudget({ targetMs: 33, mapMs: 5, initial: 4e6, max: 8e6 });
  run(b, 15, 1.2e6, 0, 0.4); // a load: 15 ns a splat for 0.4 s, then the camera stands still
  assert.equal(b.nsPerSplat, undefined); // not trusted
  assert.equal(b.splats, 4e6); // the budget did not move
  run(b, 8, 3e6, 60_000, 5); // a minute later the camera moves: 8 ns
  assert.ok(Math.abs(b.nsPerSplat! - 8) < 0.5, `${b.nsPerSplat}`);
  assert.ok(b.splats > 3e6, `${b.splats}`);
});

test("frame budget: a frame counts by its splats, so small frames do not set the cost", () => {
  const b = new FrameBudget({ targetMs: 33, mapMs: 5, initial: 4e6, max: 8e6 });
  let t = 0;
  for (let i = 0; i < 100; i++, t += 16) { b.observe(i % 2 ? 0.8 : 8, i % 2 ? 100_000 : 1e6, t); } // 8 ns a splat in both, alternating sizes
  assert.ok(Math.abs(b.nsPerSplat! - 8) < 0.01, `${b.nsPerSplat}`);
});
