import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { distanceForZoom, zoomForDistance } from "../demo/src/camera.js";
import {
  buildTimeline, cameraOfMapView, describePlayback, ease, mapViewOf, parseShotScript, playShots, sampleTimeline,
  TRACK_TANGENT_HALF_WIDTH_M, type CameraState, type MapView, type PlayerMap, type Shot,
} from "../demo/src/shot-player.js";

const H = 600;
const DEG = Math.PI / 180;
const start: CameraState = { lng: 129.72, lat: 33.179, distance: 700, pitch: 60, bearing: -30 };
const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps * Math.max(1, Math.abs(a), Math.abs(b));
const alt = (c: CameraState): number => c.distance * Math.cos(c.pitch * DEG);
const horiz = (c: CameraState): number => c.distance * Math.sin(c.pitch * DEG);
const shots = (list: unknown[]): Shot[] => parseShotScript({ shots: list }).shots;

test("zoom and camera distance convert both ways, and the map view round-trips", () => {
  for (const z of [13, 16.4, 18.5]) assert.ok(near(zoomForDistance(distanceForZoom(z, H, 33.18), H, 33.18), z));
  const v = mapViewOf(cameraOfMapView({ lng: 129.7, lat: 33.17, zoom: 16.4, pitch: 62, bearing: -30 }, H), H);
  assert.ok(near(v.zoom, 16.4) && v.pitch === 62 && v.bearing === -30 && v.center[0] === 129.7);
  assert.equal(mapViewOf({ ...start, pitch: 89 }, H, 85).pitch, 85);
});

test("easings run from 0 to 1, clamp outside, and easeInOut passes the middle at one half", () => {
  for (const e of ["linear", "easeIn", "easeOut", "easeInOut"] as const) {
    assert.equal(ease(e, 0), 0);
    assert.equal(ease(e, 1), 1);
    assert.equal(ease(e, -1), 0);
    assert.equal(ease(e, 2), 1);
  }
  assert.ok(near(ease("easeInOut", 0.5), 0.5));
  assert.ok(ease("easeIn", 0.3) < 0.3 && ease("easeOut", 0.3) > 0.3);
});

test("the script is pure data: unknown types, missing look-at, bad durations, easings and track paths are refused; extra keys are ignored", () => {
  assert.throws(() => parseShotScript({}), /shots/);
  assert.throws(() => shots([{ type: "pan", duration_s: 4, look_at: { lng: 0, lat: 0 } }]), /not played/);
  assert.throws(() => shots([{ type: "track", duration_s: 4, alt_m: 30, path: [[0, 0]] }]), /two/);
  assert.throws(() => shots([{ type: "track", duration_s: 4, alt_m: 30, path: [[0, 0], [0, 0]] }]), /no length/);
  assert.throws(() => shots([{ type: "track", duration_s: 4, alt_m: 30, path: [[0, 0, 5], [0.001, 0]] }]), /every path point/);
  assert.throws(() => shots([{ type: "track", duration_s: 4, alt_m: 30, path: [[0, 0], ["x", 0]] }]), /path point 2/);
  assert.throws(() => shots([{ type: "track", duration_s: 4, path: [[0, 0], [0.001, 0]] }]), /alt_m/);
  assert.throws(() => shots([{ type: "hold", duration_s: 4 }]), /look_at/);
  assert.throws(() => shots([{ type: "hold", duration_s: 0, look_at: { lng: 0, lat: 0 } }]), /positive/);
  assert.throws(() => shots([{ type: "hold", duration_s: 2, easing: "bounce", look_at: { lng: 0, lat: 0 } }]), /easing/);
  assert.throws(() => shots([{ type: "crane", duration_s: 2, look_at: { lng: 0, lat: 0 }, to: {} }]), /alt_m/);
  assert.throws(() => shots([{ type: "dolly", duration_s: 2, look_at: { lng: 0, lat: 0 }, to: { range_m: "near" } }]), /number/);
  const ok = shots([{ type: "hold", duration_s: 2, look_at: { lng: 1, lat: 2 }, intent: "x", subject: "y", _note: "z" }]);
  assert.equal(ok[0]!.easing, "easeInOut");
});

test("hold: a still camera at the given look-at point, zoom, pitch and bearing", () => {
  const tl = buildTimeline(shots([{ type: "hold", duration_s: 4, look_at: { lng: 129.7198, lat: 33.179 }, camera: { zoom: 16.4, pitch: 62, bearing: -30 } }]), start, H);
  const a = sampleTimeline(tl, 0).camera, b = sampleTimeline(tl, 3.9).camera;
  assert.deepEqual(a, b);
  const v = mapViewOf(a, H);
  assert.ok(near(v.zoom, 16.4) && v.pitch === 62 && v.bearing === -30 && v.center[0] === 129.7198);
});

test("crane: the camera rises from alt to alt at its stand-off and bearing, holding the subject", () => {
  const tl = buildTimeline(shots([{ type: "crane", duration_s: 8, look_at: { lng: 129.705, lat: 33.17 }, from: { alt_m: 60 }, to: { alt_m: 900 } }]), start, H);
  const a = sampleTimeline(tl, 0).camera, m = sampleTimeline(tl, 4).camera, b = sampleTimeline(tl, 8).camera;
  assert.ok(near(alt(a), 60) && near(alt(b), 900));
  for (const c of [a, m, b]) {
    assert.ok(near(horiz(c), horiz(start)), "the stand-off is kept");
    assert.equal(c.bearing, start.bearing);
    assert.ok(c.lng === 129.705 && c.lat === 33.17);
  }
  assert.ok(a.pitch > m.pitch && m.pitch > b.pitch, "rising, it looks down more steeply");
});

test("traverse: the look-at point travels A to B, the camera settles at its end place and pulls back on the way", () => {
  const A = { lng: 129.705, lat: 33.17 }, B = { lng: 129.7198, lat: 33.179 };
  const tl = buildTimeline(shots([{ type: "traverse", duration_s: 10, easing: "easeInOut", from_look_at: A, to_look_at: B, camera: { alt_m: 600, bearing: -30, pitch: 55 } }]), start, H);
  const a = sampleTimeline(tl, 0).camera, m = sampleTimeline(tl, 5).camera, b = sampleTimeline(tl, 10).camera;
  assert.ok(a.lng === A.lng && a.lat === A.lat && near(b.lng, B.lng) && near(b.lat, B.lat));
  assert.ok(near(alt(b), 600) && near(b.pitch, 55) && near(b.bearing, -30));
  assert.ok(m.distance > Math.max(a.distance, b.distance), "pulled back in the middle");
  assert.ok(m.lng > A.lng && m.lng < B.lng);
});

test("orbit: a full circle at a fixed radius and height; alt + radius decide the pitch, with a warning when the script's pitch disagrees", () => {
  const script = parseShotScript({ shots: [{ type: "orbit", duration_s: 10, easing: "linear", look_at: { lng: 129.7198, lat: 33.179 }, camera: { alt_m: 400, radius_m: 800, pitch: 55 } }] });
  assert.equal(script.warnings.length, 1);
  const tl = buildTimeline(script.shots, start, H);
  for (const t of [0, 2.5, 5, 7.5, 10]) {
    const c = sampleTimeline(tl, t).camera;
    assert.ok(near(alt(c), 400) && near(horiz(c), 800));
  }
  assert.ok(near(sampleTimeline(tl, 10).camera.bearing - sampleTimeline(tl, 0).camera.bearing, 360));
  assert.ok(near(sampleTimeline(tl, 5).camera.bearing, start.bearing + 180));
});

test("dolly: along the view axis to the given range, pitch and bearing kept, steadily closer", () => {
  const tl = buildTimeline(shots([
    { type: "hold", duration_s: 1, look_at: { lng: 129.7198, lat: 33.179 }, camera: { range_m: 1500, pitch: 50, bearing: 10 } },
    { type: "dolly", duration_s: 6, easing: "easeOut", look_at: { lng: 129.7198, lat: 33.179 }, to: { range_m: 250 } },
  ]), start, H);
  let last = Infinity;
  for (const t of [1, 2, 3, 5, 7]) {
    const c = sampleTimeline(tl, t).camera;
    assert.ok(c.distance <= last + 1e-9 && c.pitch === 50 && c.bearing === 10);
    last = c.distance;
  }
  assert.ok(near(sampleTimeline(tl, 1).camera.distance, 1500) && near(sampleTimeline(tl, 7).camera.distance, 250));
});

test("a timeline joins its shots: duration is the sum, the index follows the shot, and past the end the last frame stays", () => {
  const tl = buildTimeline(shots([
    { type: "hold", duration_s: 2, look_at: { lng: 1, lat: 2 }, camera: { range_m: 500 } },
    { type: "dolly", duration_s: 3, look_at: { lng: 1, lat: 2 }, to: { range_m: 100 } },
  ]), start, H);
  assert.equal(tl.duration, 5);
  assert.equal(sampleTimeline(tl, 1).index, 0);
  assert.equal(sampleTimeline(tl, 2.5).index, 1);
  assert.deepEqual(sampleTimeline(tl, 99).camera, sampleTimeline(tl, 5).camera);
  assert.ok(near(sampleTimeline(tl, 99).camera.distance, 100));
});

test("the Sasebo example (demo/shots/sasebo.json) parses and plays: six shots with a planned track (E031, 3.17 km), about 150 s, inside the archive's bounds, one warning (the orbit's pitch)", () => {
  const script = parseShotScript(JSON.parse(readFileSync(new URL("../../demo/shots/sasebo.json", import.meta.url), "utf8")));
  assert.deepEqual(script.shots.map((s) => s.type), ["hold", "crane", "traverse", "orbit", "track", "dolly"]);
  assert.equal(script.warnings.length, 1);
  const tl = buildTimeline(script.shots, start, H);
  assert.ok(tl.duration > 130 && tl.duration < 170, `${tl.duration} s`); // 38 s of fixed shots and the track's planned seconds at time_scale 1
  for (let t = 0; t <= tl.duration; t += 0.5) {
    const c = sampleTimeline(tl, t).camera;
    assert.ok(c.lng >= 129.7018 && c.lng <= 129.7595 && c.lat >= 33.133 && c.lat <= 33.1835, `look-at outside the data at ${t} s`);
    assert.ok(Number.isFinite(mapViewOf(c, H).zoom));
  }
});

/** A map that records jumpTo, with a container whose listeners the test can fire, and a frame clock the test advances. */
function fakeMap() {
  const listeners = new Map<string, (event: { target: unknown }) => void>();
  const view = { lng: 129.72, lat: 33.179, zoom: 16, pitch: 60, bearing: 0 };
  const jumps: MapView[] = [];
  const map: PlayerMap = {
    jumpTo: (o) => { jumps.push(o); view.lng = o.center[0]; view.lat = o.center[1]; view.zoom = o.zoom; view.pitch = o.pitch; view.bearing = o.bearing; },
    getCenter: () => ({ lng: view.lng, lat: view.lat }), getZoom: () => view.zoom, getPitch: () => view.pitch, getBearing: () => view.bearing,
    getMaxPitch: () => 85, getCanvas: () => ({ clientHeight: H }),
    getContainer: () => ({ addEventListener: (type, l) => { listeners.set(type, l); }, removeEventListener: (type) => { listeners.delete(type); } }),
  };
  let pending: ((now: number) => void) | undefined;
  const frames = { request: (cb: (now: number) => void) => { pending = cb; return 1; }, cancel: () => { pending = undefined; } };
  const step = (now: number): void => { const cb = pending; pending = undefined; cb?.(now); };
  return { map, jumps, listeners, frames, step, hasFrame: () => pending !== undefined };
}

test("playShots: one jumpTo per frame to the end, then done; the listeners are removed", () => {
  const f = fakeMap();
  const ends: string[] = [];
  const started: number[] = [];
  playShots(f.map, parseShotScript({ shots: [
    { type: "hold", duration_s: 1, look_at: { lng: 129.72, lat: 33.18 }, camera: { zoom: 16, pitch: 50, bearing: 0 } },
    { type: "dolly", duration_s: 1, look_at: { lng: 129.72, lat: 33.18 }, to: { range_m: 200 } },
  ] }), { frames: f.frames, onEnd: (r) => ends.push(r), onShot: (i) => started.push(i) });
  assert.equal(f.listeners.size, 4);
  for (const now of [1000, 1500, 2100, 2600, 3000]) f.step(now);
  assert.deepEqual(ends, ["done"]);
  assert.deepEqual(started, [0, 1]);
  assert.equal(f.jumps.length, 5);
  assert.ok(near(distanceForZoom(f.jumps[4]!.zoom, H, 33.18), 200));
  assert.equal(f.listeners.size, 0);
  assert.ok(!f.hasFrame());
});

test("playShots: manual input stops at once and leaves the camera where it is", () => {
  const f = fakeMap();
  const ends: string[] = [];
  playShots(f.map, parseShotScript({ shots: [{ type: "orbit", duration_s: 10, look_at: { lng: 129.72, lat: 33.18 }, camera: { alt_m: 400, radius_m: 800 } }] }), { frames: f.frames, onEnd: (r) => ends.push(r) });
  f.step(0);
  f.step(2000);
  const before = f.jumps.length;
  f.listeners.get("pointerdown")!({ target: "map" });
  f.step(2100);
  assert.deepEqual(ends, ["user"]);
  assert.equal(f.jumps.length, before, "no frame after the input");
  assert.ok(!f.hasFrame());
});

test("playShots: the returned function stops it", () => {
  const f = fakeMap();
  const ends: string[] = [];
  const stop = playShots(f.map, parseShotScript({ shots: [{ type: "hold", duration_s: 5, look_at: { lng: 129.72, lat: 33.18 }, camera: {} }] }), { frames: f.frames, onEnd: (r) => ends.push(r) });
  f.step(0);
  stop();
  stop();
  assert.deepEqual(ends, ["stopped"]);
});

test("look-at height: with the ground known, it runs smoothly from the ground at A to the ground at B, not over the bumps between", () => {
  const A = { lng: 129.705, lat: 33.17 }, B = { lng: 129.7198, lat: 33.179 };
  // Bumpy ground: 0 at A, 40 m at B, a 200 m hill half way.
  const groundAt = (lng: number): number => (lng <= A.lng + 1e-9 ? 0 : lng >= B.lng - 1e-9 ? 40 : 200);
  const tl = buildTimeline(shots([
    { type: "hold", duration_s: 2, look_at: A, camera: { range_m: 800 } },
    { type: "traverse", duration_s: 10, easing: "linear", to_look_at: B, camera: { range_m: 800 } },
    { type: "orbit", duration_s: 4, look_at: B, camera: { alt_m: 300, radius_m: 500 } },
  ]), { ...start, elevation: 0 }, H, groundAt);
  assert.equal(sampleTimeline(tl, 1).camera.elevation, 0);
  assert.ok(near(sampleTimeline(tl, 7).camera.elevation!, 20), "half way: half the difference, not the hill");
  assert.ok(near(sampleTimeline(tl, 12).camera.elevation!, 40));
  assert.ok(near(sampleTimeline(tl, 14).camera.elevation!, 40), "the orbit keeps B's height");
  assert.equal(mapViewOf(sampleTimeline(tl, 7).camera, H).elevation, sampleTimeline(tl, 7).camera.elevation);
  // Without groundAt there is no elevation, and the map keeps its own.
  assert.equal(buildTimeline(shots([{ type: "hold", duration_s: 1, look_at: A, camera: {} }]), start, H).end.elevation, undefined);
});

test("look-at height: an unknown ground carries the height over; a cut takes the ground at the new look-at point", () => {
  const tl = buildTimeline(shots([
    { type: "hold", duration_s: 1, look_at: { lng: 1, lat: 2 }, camera: {} },
    { type: "crane", duration_s: 1, look_at: { lng: 3, lat: 4 }, from: { alt_m: 60 }, to: { alt_m: 900 } },
  ]), { ...start, elevation: 12 }, H, (lng) => (lng === 3 ? 7 : null));
  assert.equal(sampleTimeline(tl, 0.5).camera.elevation, 12);
  assert.equal(sampleTimeline(tl, 1.5).camera.elevation, 7);
});

test("playShots with terrain: the map's clamping is switched off while playing, restored at the end, and jumpTo gets the elevation", () => {
  const f = fakeMap();
  let clamped = true;
  const map = { ...f.map, getTerrain: () => ({}), getCenterElevation: () => 5, queryTerrainElevation: () => 30, getCenterClampedToGround: () => clamped, setCenterClampedToGround: (v: boolean) => { clamped = v; } };
  const ends: string[] = [];
  playShots(map, parseShotScript({ shots: [{ type: "dolly", duration_s: 1, look_at: { lng: 129.72, lat: 33.18 }, to: { range_m: 300 } }] }), { frames: f.frames, onEnd: (r) => ends.push(r) });
  assert.equal(clamped, false);
  f.step(0);
  assert.equal(f.jumps[0]!.elevation, 30);
  f.step(1500);
  assert.deepEqual(ends, ["done"]);
  assert.equal(clamped, true);
});

/** Metres east and north of `o` to lng/lat (the same local approximation the player uses). */
const offset = (o: { lng: number; lat: number }, east: number, north: number): [number, number] =>
  [o.lng + east / (6378137 * DEG * Math.cos(o.lat * DEG)), o.lat + north / (6378137 * DEG)];
/** The camera's place in metres east and north of `o`, and its height above the look-at point. */
const cameraPlace = (c: CameraState, o: { lng: number; lat: number }): { east: number; north: number; up: number } => {
  const kx = 6378137 * DEG * Math.cos(o.lat * DEG), ky = 6378137 * DEG, h = horiz(c);
  return { east: (c.lng - o.lng) * kx - h * Math.sin(c.bearing * DEG), north: (c.lat - o.lat) * ky - h * Math.cos(c.bearing * DEG), up: alt(c) };
};

test("track: the look-at point runs along the path lead_m ahead, the camera stands offset_m to the right and alt_m above", () => {
  const o = { lng: 139.83, lat: 38.73 };
  // 1 km due east, then 1 km due north.
  const path = [offset(o, 0, 0), offset(o, 1000, 0), offset(o, 1000, 1000)];
  const tl = buildTimeline(shots([{ type: "track", duration_s: 20, easing: "linear", path, offset_m: 40, alt_m: 30, lead_m: 80 }]), start, H);
  // u = 0: the camera beside the start, looking 80 m ahead along the first leg; right of eastward travel is south.
  const c0 = sampleTimeline(tl, 0).camera, p0 = cameraPlace(c0, o);
  assert.ok(near((c0.lng - o.lng) * 6378137 * DEG * Math.cos(o.lat * DEG), 80, 1e-6), "look-at 80 m east");
  assert.ok(Math.abs(p0.east) < 1e-6 && Math.abs(p0.north + 40) < 1e-6 && near(p0.up, 30), JSON.stringify(p0));
  // Arc length runs evenly: half way, the camera is beside 960 m (on the first leg), the look-at point 40 m up the second.
  const c1 = sampleTimeline(tl, 10).camera, p1 = cameraPlace(c1, o);
  assert.ok(Math.abs(p1.east - 960) < 1e-6 && Math.abs(p1.north + 40) < 1e-6, JSON.stringify(p1));
  assert.ok(Math.abs((c1.lat - o.lat) * 6378137 * DEG - 40) < 1e-6, "look-at 40 m north on the second leg");
  // At the end: beside 1920 m (920 m north on the second leg), right of northward travel is east; the look-at point at the end.
  const c2 = sampleTimeline(tl, 20).camera, p2 = cameraPlace(c2, o);
  assert.ok(Math.abs(p2.east - 1040) < 1e-6 && Math.abs(p2.north - 920) < 1e-6, JSON.stringify(p2));
  assert.ok(near(c2.lng, path[2]![0]) && near(c2.lat, path[2]![1]));
  // Without groundAt the player does not set the height.
  assert.equal(c2.elevation, undefined);
});

test("track: the side is smoothed over the corner, a negative offset is the left, a lead longer than the path is shortened", () => {
  const o = { lng: 139.83, lat: 38.73 };
  const path = [offset(o, 0, 0), offset(o, 1000, 0), offset(o, 1000, 1000)];
  // At the corner, the direction is the mean of east and north over ±25 m: the camera stands south-east of it, not on a 90° jump.
  const tl = buildTimeline(shots([{ type: "track", duration_s: 2, easing: "linear", path, offset_m: -40, alt_m: 30 }]), start, H);
  const p = cameraPlace(sampleTimeline(tl, 1).camera, o), k = 40 / Math.SQRT2;
  assert.ok(Math.abs(p.east - (1000 - k)) < 1e-6 && Math.abs(p.north - k) < 1e-6, `left of north-east travel at the corner: ${JSON.stringify(p)}`);
  assert.equal(TRACK_TANGENT_HALF_WIDTH_M, 25);
  const long = buildTimeline(shots([{ type: "track", duration_s: 2, path, alt_m: 30, lead_m: 5000 }]), start, H);
  const a = sampleTimeline(long, 0).camera, b = sampleTimeline(long, 2).camera;
  assert.ok(near(a.lng, b.lng) && near(a.lat, b.lat) && near(a.lng, path[2]![0]), "the camera at the start, looking at the end, throughout");
});

test("track heights: the path's alt sets the look-at height; the camera stands alt_m above the path beside it; else the ground at the vertices", () => {
  const o = { lng: 139.83, lat: 38.73 };
  // A viaduct: 10 m, rising to 18 m over 100 m, then flat.
  const path = [[...offset(o, 0, 0), 10], [...offset(o, 100, 0), 18], [...offset(o, 400, 0), 18]];
  const tl = buildTimeline(shots([{ type: "track", duration_s: 4, easing: "linear", path, alt_m: 30, lead_m: 50 }]), { ...start, elevation: 0 }, H, () => 999);
  const c0 = sampleTimeline(tl, 0).camera;
  assert.ok(near(c0.elevation!, 14), "50 m along the ramp");
  assert.ok(near(alt(c0), 10 + 30 - 14), "the camera 30 m above the path beside it (10 m), above a look-at point at 14 m");
  assert.ok(near(sampleTimeline(tl, 4).camera.elevation!, 18));
  // No alt in the path: the ground at the vertices, interpolated along it (not sampled every frame).
  const flat = [offset(o, 0, 0), offset(o, 400, 0)];
  const g = buildTimeline(shots([{ type: "track", duration_s: 4, easing: "linear", path: flat, alt_m: 30 }]), start, H, (lng) => (lng === flat[0]![0] ? 0 : lng === flat[1]![0] ? 40 : 500));
  assert.ok(near(sampleTimeline(g, 2).camera.elevation!, 20));
});

test("track speeds_mps: a speed limit at each path point slows the planned flight there; the list must match the path", () => {
  const path = [[129.70, 33.15], [129.71, 33.15], [129.72, 33.15]];
  const motion = { cruise_mps: 40, accel_mps2: 2 };
  const free = parseShotScript({ shots: [{ type: "track", path, alt_m: 100, motion }] }).shots[0]!;
  const slow = parseShotScript({ shots: [{ type: "track", path, alt_m: 100, motion, speeds_mps: [40, 10, 40] }] }).shots[0]!;
  assert.ok(slow.duration_s > free.duration_s + 20, `slowed through the middle: ${slow.duration_s.toFixed(1)} s against ${free.duration_s.toFixed(1)} s`);
  assert.throws(() => parseShotScript({ shots: [{ type: "track", path, alt_m: 100, motion, speeds_mps: [40, 10] }] }), /speeds_mps/);
  assert.throws(() => parseShotScript({ shots: [{ type: "track", path, alt_m: 100, motion, speeds_mps: [40, 0, 40] }] }), /speeds_mps/);
});

test("track pois (E037): the gaze goes to a point of interest within pois_near_m, stays on the path beyond pois_far_m, and is let go once the point is behind", () => {
  const o = { lng: 139.83, lat: 38.73 };
  // A straight path east, 2 km; a point 200 m north of its middle.
  const path = [offset(o, 0, 0), offset(o, 2000, 0)];
  const [plng, plat] = offset(o, 1000, 200);
  const tl = buildTimeline(shots([{ type: "track", duration_s: 20, easing: "linear", path, alt_m: 100, lead_m: 300, pois: [[plng, plat, 50]], pois_near_m: 300, pois_far_m: 500 }]), start, H);
  // The base point runs over 0 .. 1700 m in 20 s: at 1000 m (t = 11.76 s) it is beside the point; at 0 m it is 1 km away.
  const beside = sampleTimeline(tl, (1000 / 1700) * 20).camera;
  assert.ok(near(beside.lng, plng, 1e-6) && near(beside.lat, plat, 1e-6), "beside it: looking at the point");
  assert.ok(near(beside.elevation ?? 50, 50) || beside.elevation === undefined);
  const far = sampleTimeline(tl, 0).camera;
  assert.ok(near(far.lat, o.lat, 1e-6), "far from it: looking along the path");
  const behind = sampleTimeline(tl, 20).camera; // 700 m past it, the point behind: the path again
  assert.ok(near(behind.lat, o.lat, 1e-6));
  assert.throws(() => parseShotScript({ shots: [{ type: "track", duration_s: 5, path, alt_m: 100, pois: [[1, 2, 3, 4]] }] }), /pois/);
});

test("track pois on a planned track (E039): the gaze turns to the point and back smoothly in time, and the ends keep the gaze along the path", () => {
  const o = { lng: 139.83, lat: 38.73 };
  // A straight path east, 3 km, flown at up to 30 m/s; a point 250 m north of its middle.
  const path = [offset(o, 0, 0), offset(o, 3000, 0)];
  const [plng, plat] = offset(o, 1500, 250);
  const tl = buildTimeline(shots([{ type: "track", path, alt_m: 100, lead_m: 300, pois: [[plng, plat, 50]], pois_near_m: 300, pois_far_m: 480,
    motion: { cruise_mps: 30, accel_mps2: 2 } }]), start, H);
  let top = 0, prev: number | undefined, turned = 0;
  for (let t = 0; t <= tl.duration; t += 0.1) {
    const b = sampleTimeline(tl, t).camera.bearing;
    if (prev !== undefined) top = Math.max(top, Math.abs(((b - prev + 540) % 360) - 180) / 0.1);
    turned = Math.max(turned, Math.abs(((b - 90 + 540) % 360) - 180));
    prev = b;
  }
  assert.ok(top < 15, `bearing rate at most ${top.toFixed(1)} deg/s`);
  assert.ok(turned > 45, `the gaze still turns to the point: ${turned.toFixed(0)} degrees off the path`);
  for (const t of [0, tl.duration]) assert.ok(near(sampleTimeline(tl, t).camera.lat, o.lat, 1e-6), `at ${t} s: along the path`);
});

test("the shipyards tour (demo/shots/shipyards.json) parses: three planned tracks and a crane, no warnings", () => {
  const script = parseShotScript(JSON.parse(readFileSync("demo/shots/shipyards.json", "utf8")));
  assert.deepEqual(script.shots.map((s) => s.type), ["track", "track", "track", "crane"]);
  assert.deepEqual(script.warnings, []);
});

test("playShots with the caller's groundAt and no terrain: the player owns the height, from groundAt", () => {
  const f = fakeMap();
  let clamped = true;
  const map = { ...f.map, getCenterClampedToGround: () => clamped, setCenterClampedToGround: (v: boolean) => { clamped = v; } };
  playShots(map, parseShotScript({ shots: [{ type: "dolly", duration_s: 1, look_at: { lng: 129.72, lat: 33.18 }, to: { range_m: 300 } }] }), { frames: f.frames, groundAt: () => 12 });
  assert.equal(clamped, false);
  f.step(0);
  assert.equal(f.jumps[0]!.elevation, 12);
  f.step(1500);
  assert.equal(clamped, true);
  // Without groundAt and without terrain, nothing changes: no elevation.
  const g = fakeMap();
  playShots(g.map, parseShotScript({ shots: [{ type: "hold", duration_s: 1, look_at: { lng: 129.72, lat: 33.18 }, camera: {} }] }), { frames: g.frames });
  g.step(0);
  assert.equal(g.jumps[0]!.elevation, undefined);
});

test("playShots: onFrame reports the time played; input the control ignores does not stop it", () => {
  const f = fakeMap();
  const ends: string[] = [];
  const frames: Array<[number, number]> = [];
  playShots(f.map, parseShotScript({ shots: [{ type: "hold", duration_s: 2, look_at: { lng: 129.72, lat: 33.18 }, camera: {} }] }), {
    frames: f.frames, onEnd: (r) => ends.push(r), onFrame: (t, d) => frames.push([t, d]), ignoreInput: (e) => e.target === "control",
  });
  f.step(0);
  f.listeners.get("pointerdown")!({ target: "control" });
  f.step(1000);
  assert.deepEqual(ends, []);
  f.step(2500);
  assert.deepEqual(frames, [[0, 2], [1, 2], [2, 2]]);
  assert.deepEqual(ends, ["done"]);
});

test("describePlayback: the status line, the button and the progress for each state", () => {
  const playing = describePlayback({ kind: "playing", index: 1, count: 5, type: "crane", time: 12.7, duration: 38 });
  assert.equal(playing.text, "▶ Playing 2/5 · crane · 12 / 38 s");
  assert.equal(playing.button, "Stop");
  assert.ok(near(playing.progress, 12.7 / 38));
  assert.deepEqual(describePlayback({ kind: "done", duration: 38 }), { text: "■ Finished (38 s)", button: "Replay", progress: 1 });
  assert.equal(describePlayback({ kind: "user", time: 20, duration: 38 }).text, "⏸ Stopped by your input at 20 / 38 s");
  assert.equal(describePlayback({ kind: "stopped", time: 5, duration: 38 }).button, "Replay");
  assert.equal(describePlayback({ kind: "loading" }).button, undefined);
  assert.deepEqual(describePlayback({ kind: "ready", count: 5, duration: 38 }), { text: "Camera tour: 5 shots, 38 s", button: "Play tour", progress: 0 });
  assert.equal(describePlayback({ kind: "error", message: "x" }).button, undefined);
  assert.equal(playing.lamp, "green");
  const waiting = describePlayback({ kind: "buffering", elapsed: 5.2, wait: 4.1 });
  assert.equal(waiting.lamp, "amber");
  // From a minute on, m:ss (a 14-minute tour read "874 s").
  assert.equal(describePlayback({ kind: "ready", count: 4, duration: 874.7 }).text, "Camera tour: 4 shots, 14:34");
  assert.equal(describePlayback({ kind: "playing", index: 0, count: 4, type: "track", time: 65.2, duration: 874.7 }).text, "▶ Playing 1/4 · track · 1:05 / 14:34");
  assert.equal(waiting.text, "Loading tiles before the tour · 5 s, about 5 s more");
  assert.equal(waiting.button, "Stop");
  assert.ok(near(waiting.progress, 5.2 / 9.3));
  assert.equal(describePlayback({ kind: "buffering", elapsed: 0.5, wait: Infinity }).text, "Loading tiles before the tour · 0 s, measuring the line");
  assert.equal(describePlayback({ kind: "buffering", elapsed: 2, wait: 370 }).text, "Loading tiles before the tour · 2 s, measuring the line", "no estimate in the first 4 s");
  assert.equal(describePlayback({ kind: "buffering", elapsed: 6, wait: 90 }).text, "Loading tiles before the tour · 6 s, more than a minute");
});

test("playShots: onAhead reports the views 1.5 and 3 s ahead, about every 500 ms, and none past the end", () => {
  const f = fakeMap();
  const calls: Array<{ at: number; zooms: number[] }> = [];
  let now = 0;
  playShots(f.map, parseShotScript({ shots: [
    { type: "hold", duration_s: 2, look_at: { lng: 129.72, lat: 33.18 }, camera: { range_m: 2000 } },
    { type: "dolly", duration_s: 2, look_at: { lng: 129.72, lat: 33.18 }, to: { range_m: 200 } },
  ] }), { frames: f.frames, onAhead: (views) => calls.push({ at: now, zooms: views.map((v) => v.zoom) }) });
  for (now of [0, 200, 600, 1200, 3500]) f.step(now);
  // 200 ms is too soon after 0; at 3.5 s both views would be past the 4 s script, so there is no call.
  assert.deepEqual(calls.map((c) => c.at), [0, 600, 1200]);
  assert.equal(calls[0]!.zooms.length, 2);
  assert.ok(calls[0]!.zooms[1]! > calls[0]!.zooms[0]!, "3 s ahead the dolly has moved in");
  assert.equal(calls[2]!.zooms.length, 1, "at 1.2 s only the view 1.5 s ahead is within the script");
});

test("playShots: the playback rate scales the tour's clock, 0 pauses, a negative rate plays backward and waits at the start, seek jumps", () => {
  const f = fakeMap();
  const ends: string[] = [];
  const times: number[] = [];
  const shots = parseShotScript({ shots: [{ type: "orbit", duration_s: 10, easing: "linear", look_at: { lng: 129.72, lat: 33.18 }, camera: { alt_m: 400, radius_m: 800 } }] });
  const h = playShots(f.map, shots, { frames: f.frames, onEnd: (r) => ends.push(r), onFrame: (t) => times.push(t), rate: 2 });
  assert.equal(h.duration, 10);
  f.step(0); f.step(1000);
  assert.ok(near(h.time(), 2), "2x: two tour seconds in one");
  h.setRate(0); f.step(3000);
  assert.ok(near(h.time(), 2), "paused");
  h.setRate(-1); f.step(4000);
  assert.ok(near(h.time(), 1), "backward");
  f.step(9000);
  assert.equal(h.time(), 0, "waits at the start");
  assert.deepEqual(ends, [], "going back to the start does not end the tour");
  h.seek(7.5); f.step(9000);
  assert.ok(near(times[times.length - 1]!, 7.5));
  // The camera after a seek is the timeline's camera at that time, however it got there.
  const at = mapViewOf(sampleTimeline(buildTimeline(shots.shots, cameraOfMapView({ lng: 129.72, lat: 33.179, zoom: 16, pitch: 60, bearing: 0 }, H), H), 7.5).camera, H);
  assert.ok(near(f.jumps[f.jumps.length - 1]!.bearing, at.bearing));
  h.setRate(1); f.step(12000);
  assert.deepEqual(ends, ["done"]);
});

test("playShots: a negative rate at the start plays from the end", () => {
  const f = fakeMap();
  const h = playShots(f.map, parseShotScript({ shots: [{ type: "hold", duration_s: 5, look_at: { lng: 129.72, lat: 33.18 }, camera: {} }] }), { frames: f.frames, rate: -2 });
  f.step(0);
  assert.equal(h.time(), 5);
  f.step(1000);
  assert.ok(near(h.time(), 3));
  h();
});

test("describePlayback: the rate is shown while playing", () => {
  const base = { kind: "playing" as const, index: 0, count: 2, type: "track" as const, time: 10, duration: 100 };
  assert.match(describePlayback({ ...base, rate: 2 }).text, /^▶▶ 2×/);
  assert.match(describePlayback({ ...base, rate: -4 }).text, /^◀◀ 4×/);
  assert.match(describePlayback({ ...base, rate: 0 }).text, /^⏸ Paused/);
  assert.match(describePlayback(base).text, /^▶ Playing/);
});
