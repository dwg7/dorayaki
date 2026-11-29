import assert from "node:assert/strict";
import { test } from "node:test";

import { compilePlan, distanceForFill, dollyDuration, fillOf, type CompileContext, type DirectorPlan } from "../demo/src/director-plan.js";
import { zoomForDistance } from "../demo/src/camera.js";
import { buildTimeline, cameraOfMapView, parseShotScript, sampleTimeline } from "../demo/src/shot-player.js";

const W = 1280, H = 800;
const square: Array<[number, number]> = [[129.71, 33.15], [129.73, 33.15], [129.73, 33.165], [129.71, 33.165]];
/** Sea south of 33.15 (the subject's south edge), land north of it. */
const seaSouth: CompileContext = { width: W, height: H, ground: () => 0, isSea: (_lng, lat) => lat < 33.15 };
const plan = (beats: DirectorPlan["beats"]): DirectorPlan => ({ title: "t", subjects: { s: { name: "s", footprint: square } }, beats });

test("the solved distance gives the footprint the fill asked for", () => {
  const look = { lng: 129.72, lat: 33.1575 };
  for (const fill of [0.5, 0.9, 1.8]) {
    const d = distanceForFill(look, 0, 30, 70, square, fill, W, H);
    const got = fillOf({ ...look, zoom: zoomForDistance(d, H, look.lat), bearing: 30, pitch: 70, width: W, height: H, centreZ: 0 }, square);
    assert.ok(Math.abs(got - fill) < 1e-3, `fill ${fill}: ${got}`);
  }
});

test("from the sea: the camera stands over the sea, looking across it", () => {
  const r = compilePlan(plan([{ purpose: "p", subject: "s", framing: { fill: 0.9 }, motion: { type: "hold" }, timing: { duration_s: 4 } }]), seaSouth);
  assert.deepEqual(r.diagnostics, []);
  const b = r.reports[0]!;
  assert.ok(b.camera_over_sea && b.camera_at[1] < 33.15);
  assert.ok(b.bearing <= 60 || b.bearing >= 300, `looks north-ish: ${b.bearing}`);
  assert.equal(b.pitch, 70, "framing B by default");
});

test("a dolly keeps the bearing, and its duration is planned from the ground-flow limit", () => {
  assert.equal(dollyDuration(2000, 1000, 0.5, 60), Math.ceil(120 * Math.log(2)) / 10);
  const r = compilePlan(plan([
    { purpose: "wide", subject: "s", framing: { fill: 0.9 }, motion: { type: "hold" }, timing: { duration_s: 4 } },
    { purpose: "in", subject: "s", framing: { fill: 1.8 }, motion: { type: "dolly" } },
    { purpose: "rest", subject: "s", framing: { fill: 1.8 }, motion: { type: "hold" }, timing: { duration_s: 3 } },
  ]), seaSouth);
  const [a, b, c] = r.reports;
  assert.equal(b!.bearing, a!.bearing);
  assert.equal(c!.bearing, a!.bearing, "one subject from one side keeps its bearing");
  assert.equal(c!.range_m, b!.range_m, "the rest holds where the dolly ended");
  assert.equal(b!.duration_s, dollyDuration(a!.range_m, b!.range_m, 0.5, 70));
  // The compiled script plays: the dolly ends at the hold's range without a jump.
  const script = parseShotScript({ shots: r.shots });
  assert.deepEqual(script.warnings, []);
  const tl = buildTimeline(script.shots, cameraOfMapView({ lng: 129.72, lat: 33.15, zoom: 14, bearing: 0, pitch: 60 }, H), H);
  const end = sampleTimeline(tl, a!.duration_s + b!.duration_s - 1e-6).camera;
  assert.ok(Math.abs(end.distance - c!.range_m) < 1);
});

test("plan errors name their layer and stop the compile", () => {
  const r = compilePlan(plan([
    { purpose: "x", subject: "nowhere", framing: { fill: 1 }, motion: { type: "hold" }, timing: { duration_s: 2 } },
    { purpose: "y", subject: "s", framing: { fill: 1 }, motion: { type: "hold" } },
    { purpose: "z", subject: "s", framing: { fill: 1 }, motion: { type: "dolly" } },
  ]), seaSouth);
  assert.deepEqual(r.diagnostics.map((d) => [d.severity, d.layer, d.beat]), [["error", "subject", 0], ["error", "timing", 1], ["error", "motion", 2]]);
  const noSea = compilePlan(plan([{ purpose: "p", subject: "s", framing: { fill: 1 }, motion: { type: "hold" }, timing: { duration_s: 2 } }]), { ...seaSouth, isSea: () => false });
  assert.equal(noSea.diagnostics[0]!.layer, "framing");
  assert.equal(noSea.shots.length, 0);
});
