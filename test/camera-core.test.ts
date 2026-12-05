import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { test } from "node:test";

import { compileTour, EARTH_CIRCUMFERENCE_METRES, reviseTour, TourError, type DirectorPlan } from "../camera/index.js";
import { EARTH_CIRCUMFERENCE_METRES as TILE_CIRCUMFERENCE } from "../src/tile-geometry.js";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []));
const imports = (path: string): Array<{ spec: string; typeOnly: boolean }> =>
  [...readFileSync(path, "utf8").matchAll(/(?:^(?:import|export)\s+(type\s+)?[^;]*?\bfrom\s+|\bimport\(\s*)"([^"]+)"/gm)].map((m) => ({ spec: m[2]!, typeOnly: m[1] !== undefined }));

test("the camera core imports nothing outside camera/ (MapLibre's types apart)", () => {
  const core = files("camera");
  assert.ok(core.length >= 11);
  for (const f of core) for (const { spec, typeOnly } of imports(f)) {
    if (spec === "maplibre-gl") assert.ok(typeOnly, `${f}: only types of maplibre-gl`);
    else assert.ok(/^\.\/[^/]+\.js$/.test(spec), `${f} imports ${spec}`);
  }
});

test("outside camera/ only camera/index.js is imported", () => {
  for (const f of ["src", "demo/src", "scripts", "test"].flatMap(files)) for (const { spec } of imports(f)) {
    if (!spec.startsWith(".")) continue;
    const target = normalize(join(dirname(f), spec));
    if (target.startsWith("camera/")) assert.equal(target, "camera/index.js", `${f} imports ${spec}`);
  }
});

test("the core's Earth is the tiles' Earth", () => assert.equal(EARTH_CIRCUMFERENCE_METRES, TILE_CIRCUMFERENCE));

const plan: DirectorPlan = {
  title: "t",
  subjects: { s: { name: "s", footprint: [[10, 50], [10.01, 50], [10.01, 50.006], [10, 50.006]] } },
  beats: [{ purpose: "see", subject: "s", framing: { fill: 0.8, from: { bearing_deg: 0 } }, motion: { type: "hold" }, timing: { duration_s: 5 } }],
};
const viewport = { width: 1280, height: 800 };

test("a plan compiles into a tour with nothing known about the world; what cannot be checked is said", () => {
  const tour = compileTour(plan, { viewport });
  assert.equal(tour.duration, 5);
  assert.equal(tour.sample(2).index, 0);
  assert.ok(Math.abs(tour.sample(2).camera.distance - tour.reports[0]!.range_m) < 1);
  const c = tour.check();
  assert.deepEqual(c.notChecked, ["clearance", "data-edge"]);
  assert.equal(c.lint, null);
  assert.deepEqual(c.turning, []);
});

test("with ground the clearance is checked, with data the edge too; the script of a tour compiles again; words revise", () => {
  const tour = compileTour(plan, { viewport, world: { ground: () => 0 } });
  assert.deepEqual(tour.check().notChecked, ["data-edge"]);
  const full = compileTour(plan, { viewport, world: { ground: () => 0, hasData: () => false } });
  assert.deepEqual(full.check().notChecked, []);
  assert.ok(full.check().diagnostics.some((d) => d.check === "look-at-no-data"));
  assert.equal(compileTour({ shots: tour.script.shots }, { viewport }).duration, 5);
  const revised = reviseTour(plan, [{ beat: 1, word: "closer" }], tour);
  assert.ok(compileTour(revised.plan, { viewport }).reports[0]!.range_m < tour.reports[0]!.range_m);
  assert.throws(() => compileTour({ ...plan, beats: [{ ...plan.beats[0]!, subject: "nowhere" }] }, { viewport }), TourError);
});
