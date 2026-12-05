import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import {
  compilePlan, parseShotScript, shotScriptOf,
  type CameraSpec, type CraneShot, type DirectorPlan, type DollyShot, type EyePose, type EyeShot, type HoldShot, type OrbitShot, type PlanBeat,
  type PlanFramingAt, type PlanLine, type PlanMotion, type PlanPlace, type PlanSubject, type PlanVia, type TrackShot, type TraverseShot,
} from "../camera/index.js";

type Schema = { [k: string]: unknown; $defs?: Record<string, Schema>; properties?: Record<string, Schema> };
const load = (name: string): Schema => JSON.parse(readFileSync(`camera/schema/${name}.schema.json`, "utf8")) as Schema;
const shotSchema = load("shot-script"), planSchema = load("director-plan");

const KNOWN = new Set(["$schema", "$defs", "$ref", "title", "description", "type", "const", "enum", "properties", "patternProperties", "additionalProperties", "required", "items", "minItems", "maxItems", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "oneOf", "anyOf"]);
/** The part of JSON Schema 2020-12 the two schemas use (no dependency for it); a keyword outside it fails. */
function errors(root: Schema, s: Schema, v: unknown, at = "$"): string[] {
  for (const k of Object.keys(s)) assert.ok(KNOWN.has(k), `the test's validator does not know ${k}`);
  const out: string[] = [];
  const fail = (why: string): void => { out.push(`${at}: ${why}`); };
  if (s.$ref) return errors(root, root.$defs![(s.$ref as string).replace("#/$defs/", "")]!, v, at);
  const isObject = typeof v === "object" && v !== null && !Array.isArray(v);
  const kind = Array.isArray(v) ? "array" : v === null ? "null" : typeof v === "number" && Number.isInteger(v) && s.type === "integer" ? "integer" : typeof v;
  if (s.type !== undefined && s.type !== kind) fail(`not ${String(s.type)}`);
  if ("const" in s && v !== s.const) fail(`not ${JSON.stringify(s.const)}`);
  if (s.enum && !(s.enum as unknown[]).includes(v)) fail("not one of the values");
  if (typeof v === "number") {
    if (s.minimum !== undefined && v < (s.minimum as number)) fail("too small");
    if (s.maximum !== undefined && v > (s.maximum as number)) fail("too large");
    if (s.exclusiveMinimum !== undefined && v <= (s.exclusiveMinimum as number)) fail("too small");
    if (s.exclusiveMaximum !== undefined && v >= (s.exclusiveMaximum as number)) fail("too large");
  }
  if (Array.isArray(v)) {
    if (s.minItems !== undefined && v.length < (s.minItems as number)) fail("too few items");
    if (s.maxItems !== undefined && v.length > (s.maxItems as number)) fail("too many items");
    if (s.items) v.forEach((x, i) => out.push(...errors(root, s.items as Schema, x, `${at}[${i}]`)));
  }
  if (isObject) {
    const o = v as Record<string, unknown>;
    for (const k of (s.required as string[]) ?? []) if (!(k in o)) fail(`${k} is required`);
    for (const [k, x] of Object.entries(o)) {
      const p = s.properties?.[k];
      if (p) out.push(...errors(root, p, x, `${at}.${k}`));
      else if (Object.keys((s.patternProperties as object) ?? {}).some((re) => new RegExp(re).test(k))) continue;
      else if (s.additionalProperties === false) fail(`${k} is not a key here`);
      else if (s.additionalProperties) out.push(...errors(root, s.additionalProperties as Schema, x, `${at}.${k}`));
    }
  }
  if (s.anyOf && !(s.anyOf as Schema[]).some((a) => errors(root, a, v, at).length === 0)) fail("matches none of anyOf");
  if (s.oneOf) {
    const all = (s.oneOf as Schema[]).map((a) => errors(root, a, v, at));
    // The errors of the branch of the same `type` say more than "matches none".
    const own = all.filter((e) => !e.some((x) => x.startsWith(`${at}.type: not`)));
    if (all.filter((e) => e.length === 0).length !== 1) { fail("does not match exactly one of oneOf"); out.push(...(own[0] ?? [])); }
  }
  return out;
}

const files = (dir: string): string[] => readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => join(dir, f));
const read = (f: string): unknown => JSON.parse(readFileSync(f, "utf8"));

test("every committed shot script and plan fits its schema", () => {
  const shots = files("demo/shots").filter((f) => "shots" in (read(f) as object));
  assert.ok(shots.length >= 10);
  for (const f of shots) assert.deepEqual(errors(shotSchema, shotSchema, read(f)), [], f);
  const plans = files("demo/plans");
  assert.ok(plans.length >= 5);
  for (const f of plans) assert.deepEqual(errors(planSchema, planSchema, read(f)), [], f);
});

test("what the compiler writes fits the shot schema", () => {
  const plans = files("demo/plans").filter((p) => p.includes("muroran"));
  assert.ok(plans.length >= 3);
  for (const f of plans) {
    const plan = read(f) as DirectorPlan;
    const result = compilePlan(plan, { width: 1280, height: 800, ground: () => 0, isSea: () => false });
    assert.deepEqual(errors(shotSchema, shotSchema, JSON.parse(JSON.stringify(shotScriptOf(plan, result, f)))), [], f);
  }
});

test("a mistyped key, a wrong value and a missing field are refused", () => {
  const hold = { type: "hold", look_at: { lng: 0, lat: 0 }, duration_s: 1 };
  assert.deepEqual(errors(shotSchema, shotSchema, { shots: [hold], _note: "n" }), []);
  for (const [bad, why] of [[{ ...hold, durations: 2 }, /not a key/], [{ ...hold, duration_s: 0 }, /too small/], [{ type: "hold", duration_s: 1 }, /look_at is required/], [{ type: "fly", duration_s: 1 }, /oneOf/], [{ type: "track", path: [[0, 0], [0, 1]], alt_m: 1 }, /anyOf/]] as const)
    assert.match(errors(shotSchema, shotSchema, { shots: [bad] }).join("; "), why);
  const plan = { title: "t", subjects: {}, beats: [{ purpose: "p", subject: "s", motion: { type: "follow" } }] };
  assert.match(errors(planSchema, planSchema, plan).join("; "), /line is required/);
});

/** Every key of a type, and no other: the compiler of the tests fails when a type gains or loses one, this test when the schema does not. */
const keys = <T>(k: Record<keyof T, true>): string[] => Object.keys(k).sort();
const of = (root: Schema, def: string, ...path: string[]): string[] => {
  let s = root.$defs![def]!;
  for (const p of path) s = s.properties![p]!;
  return Object.keys(s.properties!).sort();
};
const sorted = (a: string[]): string[] => [...a].sort();
/** In a script's JSON but not in the read shot's type. */
const NOTES = ["intent", "subject"];

test("the shot schema names the keys the shot types have", () => {
  const shot = (k: string[], extra: string[] = []): string[] => sorted([...k, ...NOTES, ...extra]);
  assert.deepEqual(of(shotSchema, "hold"), shot(keys<HoldShot>({ type: true, duration_s: true, easing: true, look_at: true, camera: true })));
  assert.deepEqual(of(shotSchema, "crane"), shot(keys<CraneShot>({ type: true, duration_s: true, easing: true, look_at: true, from: true, to: true })));
  assert.deepEqual(of(shotSchema, "traverse"), shot(keys<TraverseShot>({ type: true, duration_s: true, easing: true, from_look_at: true, to_look_at: true, camera: true })));
  assert.deepEqual(of(shotSchema, "orbit"), shot(keys<OrbitShot>({ type: true, duration_s: true, easing: true, look_at: true, camera: true, sweep_deg: true })));
  assert.deepEqual(of(shotSchema, "dolly"), shot(keys<DollyShot>({ type: true, duration_s: true, easing: true, look_at: true, to: true })));
  assert.deepEqual(of(shotSchema, "eye"), shot(keys<EyeShot>({ type: true, duration_s: true, easing: true, from: true, to: true, rise_m: true })));
  // `timing` is the reader's own; `speeds_mps` goes into it.
  assert.deepEqual(of(shotSchema, "track"), shot(keys<Omit<TrackShot, "timing">>({
    type: true, duration_s: true, easing: true, path: true, offset_m: true, alt_m: true, lead_m: true, lead_end_m: true, level_gaze: true, leads_m: true, drops_m: true,
    look_at: true, max_pitch_deg: true, frame_place: true, pois: true, pois_near_m: true, pois_far_m: true, motion: true,
  }), ["speeds_mps"]));
  assert.deepEqual(of(shotSchema, "camera"), keys<CameraSpec>({ zoom: true, pitch: true, bearing: true, alt_m: true, radius_m: true, range_m: true }));
  assert.deepEqual(of(shotSchema, "eyePose"), keys<EyePose>({ lng: true, lat: true, alt: true, bearing: true, pitch: true }));
});

test("every motion key in the shot schema is read", () => {
  const motion = { cruise_mps: 11, lateral_accel_mps2: 12, accel_mps2: 13, heading_dps: 14, round_m: 15, time_scale: 16 };
  assert.deepEqual(of(shotSchema, "motion"), Object.keys(motion).sort());
  const read = parseShotScript({ shots: [{ type: "track", path: [[0, 0], [0, 0.01]], alt_m: 10, motion }] }).shots[0] as TrackShot;
  assert.deepEqual(Object.values(read.motion!).sort(), Object.values(motion).sort());
});

test("the plan schema names the keys the plan types have", () => {
  type M<K extends PlanMotion["type"]> = Extract<PlanMotion, { type: K }>;
  assert.deepEqual(Object.keys(planSchema.properties!).filter((k) => k !== "$schema").sort(), keys<DirectorPlan>({ title: true, intent: true, subjects: true, places: true, lines: true, defaults: true, beats: true }));
  assert.deepEqual(of(planSchema, "subject"), keys<PlanSubject>({ name: true, footprint: true, look_at: true, structure: true }));
  assert.deepEqual(of(planSchema, "subject", "structure"), keys<NonNullable<PlanSubject["structure"]>>({ radius_m: true, top_m: true }));
  assert.deepEqual(of(planSchema, "place"), keys<PlanPlace>({ name: true, at: true, alt_m: true }));
  assert.deepEqual(of(planSchema, "line"), keys<PlanLine>({ name: true, path: true }));
  assert.deepEqual(of(planSchema, "via"), keys<PlanVia>({ place: true, height_m: true, of: true, height_share: true, max_ground_flow: true, round: true }));
  assert.deepEqual(of(planSchema, "framingAt"), keys<PlanFramingAt>({ point: true, height_m: true, pitch_deg: true }));
  assert.deepEqual(of(planSchema, "beat"), keys<PlanBeat>({ purpose: true, subject: true, framing: true, motion: true, timing: true }));
  assert.deepEqual(of(planSchema, "framing"), keys<NonNullable<PlanBeat["framing"]>>({ fill: true, fill_by: true, pitch_deg: true, from: true, height_m: true }));
  assert.deepEqual(of(planSchema, "timing"), keys<NonNullable<PlanBeat["timing"]>>({ duration_s: true, pace: true }));
  assert.deepEqual(of(planSchema, "defaults"), keys<NonNullable<DirectorPlan["defaults"]>>({ pitch_deg: true, from: true, max_ground_flow: true, clearance_m: true, max_bearing_rate_dps: true }));
  assert.deepEqual(of(planSchema, "hold"), keys<M<"hold">>({ type: true }));
  assert.deepEqual(of(planSchema, "dolly"), keys<M<"dolly">>({ type: true }));
  assert.deepEqual(of(planSchema, "crane"), keys<M<"crane">>({ type: true }));
  assert.deepEqual(of(planSchema, "orbit"), keys<M<"orbit">>({ type: true, sweep_deg: true }));
  assert.deepEqual(of(planSchema, "travel"), keys<M<"travel">>({ type: true, via: true, look_on_the_way: true, clearance_m: true }));
  assert.deepEqual(of(planSchema, "follow"), keys<M<"follow">>({ type: true, line: true, speed_mps: true, framing_at: true }));
  assert.deepEqual(of(planSchema, "eye"), keys<M<"eye">>({ type: true, at: true, bearing_deg: true, alt_m: true, speed_mps: true, rise_m: true }));
  // Every motion has its branch.
  const motions = keys<Record<PlanMotion["type"], true>>({ hold: true, dolly: true, orbit: true, travel: true, crane: true, follow: true, eye: true });
  const branches = (planSchema.$defs!.beat!.properties!.motion!.oneOf as Array<{ $ref: string }>).map((r) => r.$ref.replace("#/$defs/", ""));
  assert.deepEqual(branches.sort(), motions);
});
