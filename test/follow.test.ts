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

/** A line due north through four points, 2 km apart. */
const places = (): DirectorPlan => ({
  title: "t", subjects: {},
  lines: { road: { name: "road", path: [0, 2000, 4000, 6000].map((m): [number, number] => [10, 50 + m / M_PER_DEG]) } },
  beats: [{ purpose: "past the places", subject: "road", framing: { height_m: 400, pitch_deg: 50 }, motion: { type: "follow", line: "road", framing_at: [{ point: 2, height_m: 200, pitch_deg: 65 }, { point: 3, height_m: 300 }] } }],
});

test("E058: a follow takes the framing given at a point as the gaze reaches it, the beat's elsewhere, the gaze only going forward", () => {
  const tour = compileTour(places(), { viewport, world: { ground: () => 0 } });
  const seen: Array<{ n: number; up: number; pitch: number }> = [];
  for (let t = 0; t <= tour.duration; t += 0.1) { const c = tour.sample(t).camera; seen.push({ n: north(c.lat), up: eye(c).up, pitch: c.pitch }); }
  const at = (n: number) => seen.reduce((a, b) => (Math.abs(b.n - n) < Math.abs(a.n - n) ? b : a));
  for (const [n, h, p] of [[0, 400, 50], [2000, 200, 65], [4000, 300, 50], [6000, 400, 50]] as const) {
    const v = at(n);
    assert.ok(Math.abs(v.n - n) < 10 && Math.abs(v.up - h) < 12 && Math.abs(v.pitch - p) < 1, `at ${n}: ${v.n.toFixed(0)} ${v.up.toFixed(0)} ${v.pitch.toFixed(1)}`);
  }
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i]!.n >= seen[i - 1]!.n - 0.01);
  assert.ok(Math.abs(seen.at(-1)!.n - 6000) < 10);
  assert.deepEqual(tour.reports[0]!.framed!.map((f) => [f.point, f.height_m, f.pitch_deg]), [[1, 400, 50], [2, 200, 65], [3, 300, 50], [4, 400, 50]]);
});

test("E058: a framing that changes too fast, or names no point of the line, does not compile; heights along the line are revised too", () => {
  const p = places();
  const m = p.beats[0]!.motion as { framing_at: Array<{ point: number; height_m?: number; pitch_deg?: number }> };
  const tour = compileTour(p, { viewport });
  const lower = reviseTour(p, [{ beat: 1, word: "lower" }], tour);
  assert.deepEqual(lower.changes.map((c) => c.field), ["motion.framing_at[0].height_m", "motion.framing_at[1].height_m", "framing.height_m"]);
  m.framing_at = [{ point: 2, height_m: 2000, pitch_deg: 80 }];
  assert.throws(() => compileTour(p, { viewport }), /changes too fast between points/);
  m.framing_at = [{ point: 5, height_m: 200 }];
  assert.throws(() => compileTour(p, { viewport }), /points 1 to 4/);
});

test("E058: leads_m and drops_m are read per path point; a lead shrinking faster than the path runs is refused", () => {
  const shot = { type: "track", path: [[10, 50], [10, 50 + 1000 / M_PER_DEG]], offset_m: 0, alt_m: 100, duration_s: 1, easing: "linear", leads_m: [100, 300], drops_m: [100, 100] };
  const s = parseShotScript({ shots: [shot] }).shots[0] as { lead_m: number; lead_end_m?: number };
  assert.equal(s.lead_m, 100);
  // The base at b looks 100 + 0.2 b ahead; its gaze reaches the end where b + that = 1000: b = 750, the lead there 250.
  assert.ok(Math.abs(s.lead_end_m! - 250) < 1, `${s.lead_end_m}`);
  assert.throws(() => parseShotScript({ shots: [{ ...shot, leads_m: [1500, 100] }] }), /gaze would go back/);
  assert.throws(() => parseShotScript({ shots: [{ ...shot, drops_m: [100] }] }), /each path point/);
});
