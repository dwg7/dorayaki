/** The tours committed here, read and compiled with the camera (michiyuki, a dependency since 2026-12-05; its own tests are there). */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { buildTimeline, compilePlan, EARTH_CIRCUMFERENCE_METRES, mapViewOf, parseShotScript, sampleTimeline, type CameraState, type DirectorPlan } from "michiyuki";
import { EARTH_CIRCUMFERENCE_METRES as TILE_CIRCUMFERENCE } from "../src/tile-geometry.js";

const H = 600;
const start: CameraState = { lng: 129.72, lat: 33.179, distance: 700, pitch: 60, bearing: -30 };
const json = (f: string): unknown => JSON.parse(readFileSync(f, "utf8"));

test("the camera's Earth is the tiles' Earth", () => assert.equal(EARTH_CIRCUMFERENCE_METRES, TILE_CIRCUMFERENCE));

test("every committed shot script is read", () => {
  const scripts = readdirSync("demo/shots").filter((f) => f.endsWith(".json")).map((f) => json(`demo/shots/${f}`) as object).filter((s) => "shots" in s);
  assert.ok(scripts.length >= 10);
  for (const s of scripts) assert.ok(parseShotScript(s).shots.length > 0);
});

test("every committed director plan compiles (on flat ground; those that look from the sea get one)", () => {
  const plans = readdirSync("demo/plans");
  assert.ok(plans.length >= 5);
  for (const f of plans) {
    const r = compilePlan(json(`demo/plans/${f}`) as DirectorPlan, { width: 1280, height: 800, ground: () => 0, isSea: () => !f.startsWith("muroran"), top: () => 120 });
    assert.deepEqual(r.diagnostics.filter((d) => d.severity === "error"), [], f);
    assert.ok(r.shots.length > 0, f);
  }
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

test("the shipyards tour (demo/shots/shipyards.json) parses: three planned tracks and a crane, no warnings", () => {
  const script = parseShotScript(JSON.parse(readFileSync("demo/shots/shipyards.json", "utf8")));
  assert.deepEqual(script.shots.map((s) => s.type), ["track", "track", "track", "crane"]);
  assert.deepEqual(script.warnings, []);
});
