import assert from "node:assert/strict";
import { test } from "node:test";

import { compilePlan, type CompileContext, type DirectorPlan } from "../demo/src/director-plan.js";
import { parseRevisions, revisePlan } from "../demo/src/plan-revise.js";
import { buildTimeline, cameraOfMapView, parseShotScript, POI_MAX_PITCH_DEG, sampleTimeline } from "../demo/src/shot-player.js";

const H = 800;
const box = (lng: number, lat: number): Array<[number, number]> => [[lng - 0.003, lat - 0.002], [lng + 0.003, lat - 0.002], [lng + 0.003, lat + 0.002], [lng - 0.003, lat + 0.002]];
const sea: CompileContext = { width: 1280, height: H, ground: () => 0, isSea: () => true, top: () => 140 };
const tour = (): DirectorPlan => ({
  title: "t",
  subjects: { a: { name: "a", footprint: box(129.72, 33.15) }, mast: { name: "mast", footprint: box(129.70, 33.10), structure: { radius_m: 100 } }, b: { name: "b", footprint: box(129.63, 33.05), structure: { radius_m: 100 } } },
  places: { gap: { name: "gap", at: [129.70, 33.10] } },
  defaults: { pitch_deg: 75, max_ground_flow: 0.4, clearance_m: 100 },
  beats: [
    { purpose: "see a", subject: "a", framing: { fill: 0.6 }, motion: { type: "hold" }, timing: { duration_s: 6 } },
    { purpose: "round a", subject: "a", motion: { type: "orbit", sweep_deg: 200 } },
    { purpose: "a to b", subject: "a-b", motion: { type: "travel", via: [{ place: "gap", of: "mast", height_share: 0.5 }], look_on_the_way: ["mast"] } },
    { purpose: "round b", subject: "b", framing: { fill: 0.8, fill_by: "width", height_m: 100, from: { bearing_deg: 330 } }, motion: { type: "orbit", sweep_deg: -120 } },
  ],
});

test("E053: a travel looks at the middle of standing subjects, its destination too, and passes at a share of their height", () => {
  const r = compilePlan(tour(), sea);
  assert.deepEqual(r.diagnostics.filter((d) => d.severity === "error"), []);
  const travel = r.shots[2] as unknown as { pois: number[][]; path: number[][]; alt_m: number };
  assert.deepEqual(travel.pois, [[129.70, 33.10, 70, 840, 1680], [129.63, 33.05, 70, 840, 1680]]);
  assert.deepEqual(r.reports[2]!.structures!.map((s) => [s.name, s.foot_m, s.top_m]), [["mast", 0, 140], ["b", 0, 140]]);
  assert.ok(travel.path.some((p) => Math.abs(p[2]! + travel.alt_m - 70) < 0.2), "the camera at half the mast's height");
  const unknown = compilePlan(tour(), { ...sea, top: () => null });
  assert.ok(unknown.diagnostics.some((d) => d.severity === "error" && d.layer === "subject" && d.message.includes("structure.top_m")));
});

test("E053: turned to a point at the camera's height, the gaze is no flatter than the limit and the camera does not move", () => {
  const shot = (pois: number[][]) => parseShotScript({ shots: [{ type: "track", path: [[129.70, 33.10, 0], [129.70, 33.13, 0]], alt_m: 100, lead_m: 150, offset_m: 0, duration_s: 100, easing: "linear", ...(pois.length ? { pois } : {}) }] }).shots;
  const at = (pois: number[][], t: number) => {
    const tl = buildTimeline(shot(pois), cameraOfMapView({ lng: 129.70, lat: 33.10, zoom: 15, bearing: 0, pitch: 60 }, H), H, () => 0);
    const c = sampleTimeline(tl, t).camera;
    const rad = (c.pitch * Math.PI) / 180;
    return { c, height: (c.elevation ?? 0) + c.distance * Math.cos(rad) };
  };
  const mast = [[129.70, 33.125, 100, 1500, 3000]];
  const t = 20;
  assert.ok(at(mast, t).c.pitch <= POI_MAX_PITCH_DEG + 1e-6 && at(mast, t).c.pitch > at([], t).c.pitch);
  assert.ok(Math.abs(at(mast, t).height - at([], t).height) < 0.5);
  assert.throws(() => shot([[129.7, 33.1, 0, 500, 400]]), /far_m larger/);
});

test("E053: words become field changes, applied where a run of beats takes its camera from", () => {
  const plan = tour();
  const { reports } = compilePlan(plan, sea);
  const r = revisePlan(plan, parseRevisions("2 other-side; 2 lower; 3 lower; 4 slower; 4 lower"), reports);
  assert.deepEqual(r.refused, []);
  assert.deepEqual(r.changes.map((c) => [c.beat, c.field, c.to]), [
    [1, "framing.from", { bearing_deg: (reports[0]!.bearing + 180) % 360 }],
    [1, "framing.pitch_deg", 80],
    [3, "motion.clearance_m", 75], [3, "motion.via[0].height_share", 0.38],
    [4, "timing.pace", 0.75],
    [4, "framing.height_m", 75],
  ]);
  assert.equal(plan.beats[3]!.timing, undefined, "the plan given is not changed");
  const after = compilePlan(r.plan, sea);
  assert.deepEqual(after.diagnostics.filter((d) => d.severity === "error"), []);
  assert.ok(after.reports[0]!.height_m < reports[0]!.height_m && after.reports[1]!.height_m < reports[1]!.height_m, "lower, from the head of the run on");
  assert.equal(after.reports[3]!.height_m, 75);
  const seconds = (shots: unknown[]) => parseShotScript({ shots }).shots[3]!.duration_s;
  assert.ok(Math.abs(seconds(after.shots) / seconds(compilePlan(plan, sea).shots) - 1 / 0.75) < 0.08, "a slower orbit takes longer");
});

test("E053: what cannot be done is refused, not guessed", () => {
  const plan = tour();
  const { reports } = compilePlan(plan, sea);
  const r = revisePlan(plan, parseRevisions("3 closer; 9 lower"), reports);
  assert.equal(r.changes.length, 0);
  assert.equal(r.refused.length, 2);
  assert.throws(() => parseRevisions("2 prettier"), /a revision is/);
  const all = revisePlan(plan, parseRevisions("all slower"), reports);
  assert.equal(all.changes.length, 4);
});
