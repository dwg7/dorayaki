import assert from "node:assert/strict";
import { test } from "node:test";

import { compileTour, FOLLOW_MAX_GRADIENT, parseShotScript, reviseTour, TourError, type DirectorPlan } from "../camera/index.js";

const DEG = Math.PI / 180;
const M_PER_DEG = 6378137 * DEG;
const viewport = { width: 1280, height: 800 };
/** About 8 km due north. */
const plan = (): DirectorPlan => ({
  title: "t", subjects: {},
  lines: { road: { name: "road", path: [[10, 50], [10, 50 + 8000 / M_PER_DEG]] } },
  beats: [{ purpose: "along the road", subject: "road", framing: { height_m: 200, pitch_deg: 60 }, motion: { type: "follow", line: "road" } }],
});
const north = (lat: number): number => (lat - 50) * M_PER_DEG;
/** The camera's metres north and its height above sea level. */
const eye = (c: { lat: number; distance: number; pitch: number; bearing: number; elevation?: number }): { n: number; up: number } =>
  ({ n: north(c.lat) - c.distance * Math.sin(c.pitch * DEG) * Math.cos(c.bearing * DEG), up: (c.elevation ?? 0) + c.distance * Math.cos(c.pitch * DEG) });

test("E057: a follow's gaze runs the whole line, at the framing's height and pitch", () => {
  const tour = compileTour(plan(), { viewport, world: { ground: () => 0 } });
  const lead = 200 * Math.tan(60 * DEG);
  const a = tour.sample(0).camera, b = tour.sample(tour.duration).camera;
  assert.ok(Math.abs(north(a.lat)) < 5, `starts at the line's start, ${north(a.lat)}`);
  assert.ok(Math.abs(north(b.lat) - 8000) < 5, `ends at its end, ${north(b.lat)}`);
  for (let t = 0; t <= tour.duration; t += tour.duration / 20) {
    const c = tour.sample(t).camera;
    assert.ok(Math.abs(c.pitch - 60) < 0.2 && Math.abs(eye(c).up - 200) < 1);
    assert.ok(Math.abs(north(c.lat) - eye(c).n - lead) < 2, "the camera behind on the line");
  }
  // 0.5 of 200 m is 100 m/s.
  const speed = (north(tour.sample(tour.duration / 2 + 0.5).camera.lat) - north(tour.sample(tour.duration / 2 - 0.5).camera.lat));
  assert.ok(Math.abs(speed - 100) < 1, `${speed}`);
  assert.equal(tour.reports[0]!.motion, "follow");
  assert.ok(Math.abs(tour.reports[0]!.length_m! - 8000) < 5);
});

test("E057: over a hill the camera stays at least its height over the ground to where it looks, climbing gently, the pitch held", () => {
  const ground = (_: number, lat: number): number => 150 * Math.exp(-(((north(lat) - 1800) / 150) ** 2));
  const tour = compileTour(plan(), { viewport, world: { ground } });
  let before: { n: number; up: number } | null = null;
  for (let t = 0; t <= tour.duration; t += 0.2) {
    const c = tour.sample(t).camera, e = eye(c);
    assert.ok(Math.abs(c.pitch - 60) < 0.2);
    for (let n = e.n; n <= north(c.lat); n += 20) assert.ok(e.up - ground(10, 50 + n / M_PER_DEG) > 199, `${e.up} at ${e.n}, ground at ${n}`);
    if (before && e.n - before.n > 1) assert.ok(Math.abs(e.up - before.up) / (e.n - before.n) <= FOLLOW_MAX_GRADIENT + 0.01);
    before = e;
  }
});

test("E057: speed_mps caps a follow, pace scales it, and words revise only its height and pace", () => {
  const p = plan();
  (p.beats[0]!.motion as { speed_mps?: number }).speed_mps = 40;
  const tour = compileTour(p, { viewport });
  const slow = reviseTour(p, [{ beat: 1, word: "slower" }, { beat: 1, word: "lower" }, { beat: 1, word: "closer" }], tour);
  assert.deepEqual(slow.changes.map((c) => c.field), ["timing.pace", "framing.height_m"]);
  assert.equal(slow.refused.length, 1);
  const q = structuredClone(p);
  q.beats[0]!.timing = { pace: 0.5 };
  assert.ok(compileTour(q, { viewport }).duration > tour.duration * 1.7);
});

test("E057: a follow without its line or height does not compile; level_gaze must be a boolean", () => {
  const p = plan();
  delete p.beats[0]!.framing;
  assert.throws(() => compileTour(p, { viewport }), (e) => e instanceof TourError && /height_m/.test(e.message));
  const q = plan();
  q.lines = {};
  assert.throws(() => compileTour(q, { viewport }), /unknown line/);
  const shot = { type: "track", path: [[10, 50], [10, 50.01]], offset_m: 0, alt_m: 10, lead_m: 5, duration_s: 1, level_gaze: 1 };
  assert.throws(() => parseShotScript({ shots: [shot] }), /level_gaze/);
});
