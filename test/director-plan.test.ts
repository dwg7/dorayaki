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
  const end = sampleTimeline(tl, a!.duration_s! + b!.duration_s! - 1e-6).camera;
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

// E046: orbit, travel, crane.
const yardA: Array<[number, number]> = [[129.715, 33.148], [129.725, 33.148], [129.725, 33.155], [129.715, 33.155]];
const yardB: Array<[number, number]> = [[129.625, 33.045], [129.635, 33.045], [129.635, 33.052], [129.625, 33.052]];
const tour = (): DirectorPlan => ({
  title: "two yards",
  subjects: { a: { name: "a", footprint: yardA }, b: { name: "b", footprint: yardB } },
  places: { bay: { name: "bay", at: [129.70, 33.10] }, tower: { name: "tower", at: [129.67, 33.07], alt_m: 50 } },
  defaults: { pitch_deg: 75, max_ground_flow: 0.4, clearance_m: 100 },
  beats: [
    { purpose: "round a", subject: "a", framing: { fill: 0.8, fill_by: "width" }, motion: { type: "orbit", sweep_deg: 200 } },
    { purpose: "a to b", subject: "a-b", motion: { type: "travel", via: [{ place: "bay" }, { place: "tower", height_m: 150, round: { radius_m: 250, sweep_deg: -360 } }], look_on_the_way: ["tower"] } },
    { purpose: "round b", subject: "b", framing: { fill: 0.8, fill_by: "width", height_m: 100, from: { bearing_deg: 330 } }, motion: { type: "orbit", sweep_deg: -120 } },
    { purpose: "up", subject: "b", framing: { height_m: 1500 }, motion: { type: "crane" } },
  ],
});
const allSea: CompileContext = { ...seaSouth, isSea: () => true };

test("E046: orbit, travel, orbit, crane compile into shots that join without a jump", () => {
  const r = compilePlan(tour(), allSea);
  assert.deepEqual(r.diagnostics.filter((d) => d.severity === "error"), []);
  assert.deepEqual(r.shots.map((s) => s.type), ["track", "track", "track", "crane"]);
  const script = parseShotScript({ shots: r.shots });
  assert.deepEqual(script.warnings, []);
  const tl = buildTimeline(script.shots, cameraOfMapView({ lng: 129.72, lat: 33.15, zoom: 15, bearing: 0, pitch: 70 }, H), H);
  let t = 0;
  for (const s of script.shots.slice(0, -1)) {
    t += s.duration_s;
    const before = sampleTimeline(tl, t - 1e-3).camera, after = sampleTimeline(tl, t + 1e-3).camera;
    const metres = Math.hypot((after.lng - before.lng) * 93000, (after.lat - before.lat) * 111000);
    assert.ok(metres < 2, `look-at jumps ${metres.toFixed(1)} m at ${t.toFixed(1)} s`);
    assert.ok(Math.abs(after.distance - before.distance) < 3, `distance jumps at ${t.toFixed(1)} s: ${before.distance} -> ${after.distance}`);
    assert.ok(Math.abs(((after.bearing - before.bearing + 540) % 360) - 180) < 1, `bearing jumps at ${t.toFixed(1)} s`);
  }
});

test("E046: the joints hold when the subject's ground differs from the ground under the camera (the Oshima quay's -12 m)", () => {
  const ground = (lng: number, lat: number): number => (Math.abs(lng - 129.63) < 0.004 && Math.abs(lat - 33.0485) < 0.003 ? -12 : 0);
  const r = compilePlan(tour(), { ...allSea, ground });
  const script = parseShotScript({ shots: r.shots });
  const groundAt = (lng: number, lat: number): number => ground(lng, lat);
  const tl = buildTimeline(script.shots, cameraOfMapView({ lng: 129.72, lat: 33.15, zoom: 15, bearing: 0, pitch: 70 }, H), H, groundAt);
  let t = 0;
  for (const s of script.shots.slice(0, -1)) {
    t += s.duration_s;
    const before = sampleTimeline(tl, t - 1e-3).camera, after = sampleTimeline(tl, t + 1e-3).camera;
    const height = (c: typeof before): number => c.distance * Math.cos((c.pitch * Math.PI) / 180) + (c.elevation ?? 0);
    assert.ok(Math.abs(height(after) - height(before)) < 0.5, `camera height jumps at ${t.toFixed(1)} s: ${height(before).toFixed(2)} -> ${height(after).toFixed(2)}`);
  }
});

test("E046: an orbit after a hold and a dolly on the same subject starts where the dolly left the camera", () => {
  const p = tour();
  p.beats.unshift(
    { purpose: "wide", subject: "a", framing: { fill: 0.6 }, motion: { type: "hold" }, timing: { duration_s: 4 } },
    { purpose: "in", subject: "a", framing: { fill: 1.2 }, motion: { type: "dolly" } },
  );
  delete p.beats[2]!.framing; // the orbit keeps the dolly's stand-off
  const r = compilePlan(p, allSea);
  assert.deepEqual(r.diagnostics.filter((d) => d.severity === "error"), []);
  const script = parseShotScript({ shots: r.shots });
  const tl = buildTimeline(script.shots, cameraOfMapView({ lng: 129.72, lat: 33.15, zoom: 15, bearing: 0, pitch: 70 }, H), H);
  let t = 0;
  for (const s of script.shots.slice(0, 3)) {
    t += s.duration_s;
    const before = sampleTimeline(tl, t - 1e-3).camera, after = sampleTimeline(tl, t + 1e-3).camera;
    assert.ok(Math.abs(after.distance - before.distance) < 2, `distance jumps at ${t.toFixed(1)} s: ${before.distance} -> ${after.distance}`);
    assert.ok(Math.abs(((after.bearing - before.bearing + 540) % 360) - 180) < 0.5, `bearing jumps at ${t.toFixed(1)} s: ${before.bearing} -> ${after.bearing}`);
    assert.ok(Math.abs(after.pitch - before.pitch) < 0.5, `pitch jumps at ${t.toFixed(1)} s`);
  }
});

test("E046: the orbit ends looking out along the travel; the next orbit starts at the travel's end lead, its own stand-off", () => {
  const r = compilePlan(tour(), allSea);
  const [a, , b, up] = r.reports;
  const look = a!.look_at;
  const out = (Math.atan2((129.70 - look[0]) * Math.cos((33.15 * Math.PI) / 180), 33.10 - look[1]) * 180 / Math.PI + 360) % 360;
  assert.ok(Math.abs(a!.bearing - out) < 1, `ends looking at the first place: ${a!.bearing} vs ${out}`);
  const travel = r.shots[1] as unknown as { lead_m: number; lead_end_m?: number; alt_m: number; pois?: number[][] };
  const orbitB = r.shots[2] as unknown as { path: number[][] };
  assert.equal(travel.alt_m, a!.height_m, "the travel keeps the first orbit's height above the path");
  assert.deepEqual(travel.pois, [[129.67, 33.07, 50]]);
  const cosLat = Math.cos((b!.look_at[1] * Math.PI) / 180);
  const startR = Math.hypot((orbitB.path[0]![0]! - b!.look_at[0]) * 111320 * cosLat, (orbitB.path[0]![1]! - b!.look_at[1]) * 111320);
  const endLead = travel.lead_end_m ?? travel.lead_m;
  assert.ok(Math.abs(startR - endLead) < 5, `starts at the travel's end lead: ${startR} vs ${endLead}`);
  assert.ok(Math.abs(b!.range_m - Math.hypot(endLead, b!.height_m)) < 2, "and keeps that stand-off");
  assert.equal(b!.height_m, 100);
  assert.equal(up!.height_m, 1500);
  assert.equal(up!.duration_s, Math.ceil(((3 * Math.log(15)) / 0.4) * 10) / 10, "the crane's time comes from the ground-flow limit");
});

test("E046: fill by width follows the distance where the frame's height share does not", () => {
  const look = { lng: 129.63, lat: 33.0485 };
  const near = distanceForFill(look, 0, 330, 82, yardB, 1.2, W, H, "width");
  const far = distanceForFill(look, 0, 330, 82, yardB, 0.6, W, H, "width");
  assert.ok(far > 1.6 * near, `halving the width fill backs off: ${near} -> ${far}`);
});

test("E046: a travel needs orbits at both ends; unknown places are errors in the motion layer", () => {
  const p = tour();
  p.beats[1] = { purpose: "x", subject: "a-b", motion: { type: "travel", via: [{ place: "nowhere" }] } };
  const r = compilePlan(p, allSea);
  assert.ok(r.diagnostics.some((d) => d.severity === "error" && d.layer === "motion" && d.beat === 1 && d.message.includes("nowhere")));
  const q = tour();
  q.beats.splice(0, 1);
  const s = compilePlan(q, allSea);
  assert.ok(s.diagnostics.some((d) => d.severity === "error" && d.layer === "motion" && d.beat === 0));
});
