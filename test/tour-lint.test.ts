import assert from "node:assert/strict";
import { test } from "node:test";

import { checkFrame, lintTimeline } from "../demo/src/tour-lint.js";
import { buildTimeline, cameraOfMapView, parseShotScript } from "../demo/src/shot-player.js";
import type { View } from "../demo/src/camera.js";

const W = 1280, H = 800;
const view = (over: Partial<View> = {}): View => ({ lng: 129.72, lat: 33.17, zoom: 16, bearing: 0, pitch: 60, width: W, height: H, centreZ: 0, ...over });
const everywhere = (): boolean => true;

test("clearance is the camera's height above the ground under it", () => {
  const flat = checkFrame(view(), { width: W, height: H, ground: () => 0, hasData: everywhere });
  const hill = checkFrame(view(), { width: W, height: H, ground: () => 100, hasData: everywhere });
  assert.ok(flat.clearance! > 0);
  assert.ok(Math.abs(flat.clearance! - hill.clearance! - 100) < 1e-6);
  assert.equal(checkFrame(view(), { width: W, height: H, ground: () => null, hasData: everywhere }).clearance, null, "unknown ground is not passed");
});

test("data edge: the look-at point and the share of the frame's ground with data", () => {
  const westOnly = (lng: number): boolean => lng < 129.72;
  const f = checkFrame(view({ pitch: 0 }), { width: W, height: H, ground: () => 0, hasData: westOnly });
  assert.equal(f.lookAtHasData, false);
  assert.ok(f.dataShare > 0.3 && f.dataShare < 0.7, `about half: ${f.dataShare}`);
  assert.equal(checkFrame(view(), { width: W, height: H, ground: () => 0, hasData: () => false }).dataShare, 0);
});

test("a dolly down into a hill is an error, a high one passes, and runs are reported once", () => {
  const start = cameraOfMapView({ lng: 129.72, lat: 33.17, zoom: 16, bearing: 0, pitch: 60 }, H);
  const shots = parseShotScript({ shots: [{ type: "dolly", duration_s: 2, look_at: { lng: 129.72, lat: 33.17 }, to: { range_m: 50 } }] }).shots;
  const timeline = buildTimeline(shots, start, H, () => 0);
  const low = lintTimeline(timeline, { width: W, height: H, ground: () => 60, hasData: everywhere });
  const clear = low.diagnostics.filter((d) => d.check === "clearance");
  assert.equal(clear.length, 1);
  assert.equal(clear[0]!.severity, "error");
  assert.ok(clear[0]!.worst < 0);
  const ok = lintTimeline(timeline, { width: W, height: H, ground: () => -100, hasData: everywhere });
  assert.deepEqual(ok.diagnostics, []);
});

test("the sea is not missing data: it is left out of the data share and the look-at check", () => {
  const seaEast = (lng: number): boolean => lng >= 129.72;
  const f = checkFrame(view({ pitch: 0 }), { width: W, height: H, ground: () => 0, hasData: (lng) => lng < 129.72, isSea: seaEast });
  assert.equal(f.lookAtSea, true);
  assert.equal(f.lookAtHasData, true, "looking at the sea is fine");
  assert.equal(f.dataShare, 1, "all the land in the frame has data");
  assert.ok(f.seaShare > 0.3 && f.seaShare < 0.7);
  const landGap = checkFrame(view({ pitch: 0 }), { width: W, height: H, ground: () => 0, hasData: () => false, isSea: seaEast });
  assert.equal(landGap.dataShare, 0, "land without data is still missing data");
});
