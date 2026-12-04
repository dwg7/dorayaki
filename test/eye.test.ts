import assert from "node:assert/strict";
import { test } from "node:test";

import { cameraAtEye, compileTour, EYE_LIMITS, EYE_LOOK_M, eyeOf, parseShotScript, reviseTour, timelineOnMap, type DirectorPlan, type MapView, type PlayerMap } from "../camera/index.js";

const viewport = { width: 1280, height: 800 };
const close = (a: number, b: number, tolerance: number, what = ""): void => assert.ok(Math.abs(a - b) <= tolerance, `${what} ${a} against ${b}`);

test("E059: the camera put at an eye stands there, whatever point of its view is the look-at", () => {
  for (const pitch of [0, 18, 52, 85]) for (const alt of [2, 53, 3000]) {
    const eye = { lng: 140.97, lat: 42.31, alt, bearing: 200, pitch };
    const c = cameraAtEye(eye, 1);
    assert.ok(c.distance >= EYE_LOOK_M[0] && c.distance <= EYE_LOOK_M[1]);
    const e = eyeOf(c);
    close(e.lng, eye.lng, 1e-7); close(e.lat, eye.lat, 1e-7); close(e.alt, alt, 1e-6);
    assert.equal(e.pitch, pitch); assert.equal(e.bearing, 200);
  }
});

const at: [number, number] = [10, 50], south: [number, number] = [10, 50 - 0.001];
const plan = (): DirectorPlan => ({
  title: "t", subjects: {},
  beats: [
    { purpose: "above", subject: "s", framing: { pitch_deg: 52, height_m: 50 }, motion: { type: "eye", at, bearing_deg: 180 }, timing: { duration_s: 3 } },
    { purpose: "down", subject: "s", framing: { pitch_deg: 0 }, motion: { type: "eye", at: south, alt_m: 12, bearing_deg: 180, rise_m: 16 } },
  ],
});

test("E059: an eye cuts and stands, then flies to the next within its limits, over a rise", () => {
  const tour = compileTour(plan(), { viewport, world: { ground: () => 2 } });
  const eyeAt = (t: number) => eyeOf(tour.sample(t).camera);
  close(eyeAt(0).alt, 52, 0.01); close(eyeAt(2.9).lat, at[1], 1e-7);
  close(eyeAt(tour.duration).alt, 12, 0.01); close(eyeAt(tour.duration).lat, south[1], 1e-7);
  assert.equal(eyeAt(tour.duration).pitch, 0);
  close(eyeAt(3 + (tour.duration - 3) / 2).alt, (52 + 12) / 2 + 16, 0.5, "the rise at the middle");
  let before = eyeAt(3.0001);
  for (let t = 3.1; t <= tour.duration; t += 0.1) {
    const now = eyeAt(t);
    assert.ok(Math.abs(now.pitch - before.pitch) / 0.1 <= EYE_LIMITS.pitch_dps + 0.1);
    const way = Math.hypot((now.lat - before.lat) * 111319, now.alt - before.alt);
    assert.ok(way / 0.1 <= EYE_LIMITS.speed_mps + 0.1, `${way / 0.1} m/s at ${t}`);
    before = now;
  }
  assert.equal(tour.reports[1]!.motion, "eye");
});

test("E059: an eye needs one height and a pitch, and a duration when it does not fly", () => {
  const p = plan();
  p.beats[0]!.framing = { pitch_deg: 52, height_m: 50 };
  (p.beats[0]!.motion as { alt_m?: number }).alt_m = 9;
  assert.throws(() => compileTour(p, { viewport }), /one of them/);
  const q = plan();
  delete q.beats[0]!.timing;
  assert.throws(() => compileTour(q, { viewport }), /duration_s/);
  const tour = compileTour(plan(), { viewport });
  const r = reviseTour(plan(), [{ beat: 1, word: "higher" }, { beat: 2, word: "lower" }, { beat: 2, word: "slower" }], tour);
  assert.deepEqual(r.changes.map((c) => c.field), ["framing.height_m", "timing.pace"]);
  assert.equal(r.refused.length, 1);
  assert.throws(() => parseShotScript({ shots: [{ type: "eye", to: { lng: 0, lat: 0, alt: 1, bearing: 0, pitch: 90 }, duration_s: 1 }] }), /between 0 and 85/);
});

test("E059: a script with an eye owns the height on a map without terrain", () => {
  let clamped = true;
  const map = {
    jumpTo: (_: MapView) => undefined, getCenter: () => ({ lng: 10, lat: 50 }), getZoom: () => 15, getPitch: () => 0, getBearing: () => 0, getMaxPitch: () => 85,
    getCanvas: () => ({ clientHeight: 800 }), setCenterClampedToGround: (v: boolean) => { clamped = v; }, getCenterClampedToGround: () => clamped,
    getContainer: () => ({ addEventListener: () => undefined, removeEventListener: () => undefined }),
  } as PlayerMap;
  const script = parseShotScript({ shots: [{ type: "eye", to: { lng: 10, lat: 50, alt: 30, bearing: 0, pitch: 40 }, duration_s: 1 }] });
  const { timeline, restore } = timelineOnMap(map, script);
  assert.equal(clamped, false);
  close(eyeOf(timeline.end).alt, 30, 1e-6);
  restore();
  assert.equal(clamped, true);
});
