/**
 * E053: revisions in words (michiyuki's plan-revise.ts) on a director plan: change its fields, compile before and after, and show what
 * changed in real values. Writes the revised plan; check it with `npm run plan:compile -- <revised.json> <shots.json> --lint <tiles>`.
 *
 *   npm run plan:revise -- <plan.json> "<beat|all> <word>; ..." <revised plan.json> [--tiles <tileset dir>] [--size WxH] [--dem-cache data/dem]
 */
import { readFileSync, writeFileSync } from "node:fs";

import { flightStats, sampleFlight } from "michiyuki";
import { compilePlan, type CompileResult, type DirectorPlan } from "michiyuki";
import { groundOf } from "michiyuki";
import { parseRevisions, revisePlan } from "michiyuki";
import { buildTimeline, cameraOfMapView, parseShotScript, type Shot } from "michiyuki";
import { countingGround, DemTerrain } from "./dem-terrain.js";
import { heightsNear } from "./tile-tops.js";

/** director.md's comfort limit for the camera's turning, degrees per second. */
const COMFORT_BEARING_DPS = 15;
const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const [, v] = args.splice(i, 2);
  return v!;
};
const [W, H] = opt("--size", "1280x800").split("x").map(Number) as [number, number];
const demCache = opt("--dem-cache", "data/dem"), tiles = opt("--tiles", "");
const [planPath, words, outPath] = args;
if (!planPath || !words || !outPath) { console.error('usage: revise-plan <plan.json> "<beat|all> <word>; ..." <revised.json> [--tiles dir] [--size WxH] [--dem-cache dir]'); process.exit(1); }

const dem = new DemTerrain(demCache);
dem.zoom = 17;
const counted = countingGround(groundOf(dem));
const ground = counted.ground;
const ctx = {
  width: W, height: H, ground,
  isSea: (lng: number, lat: number): boolean => { const g = ground(lng, lat); return g !== null && g + dem.shiftM <= 0.5; },
  ...(tiles ? { top: (lng: number, lat: number, r: number) => heightsNear(tiles, lng, lat, r)?.top_m ?? null } : {}),
};
const compile = (plan: DirectorPlan): { result: CompileResult; seconds: Map<number, number>; shots: Shot[] } => {
  const result = compilePlan(plan, ctx);
  const errors = result.diagnostics.filter((d) => d.severity === "error");
  if (errors.length) { for (const d of errors) console.log(`  error ${d.layer}${d.beat === null ? "" : `, beat ${d.beat + 1}`}: ${d.message}`); process.exit(1); }
  const shots = parseShotScript({ shots: result.shots }).shots;
  return { result, shots, seconds: new Map(result.reports.map((r, k) => [r.beat, r.duration_s ?? shots[k]!.duration_s])) };
};

const plan = JSON.parse(readFileSync(planPath, "utf8")) as DirectorPlan;
const before = compile(plan);
const revised = revisePlan(plan, parseRevisions(words), before.result.reports);
for (const r of revised.refused) console.log(`  refused ${r}`);
if (!revised.changes.length) { console.log("nothing changed; not written"); process.exit(1); }
for (const c of revised.changes) console.log(`  beat ${c.beat} ${c.field}: ${JSON.stringify(c.from)} -> ${JSON.stringify(c.to)}`);
const after = compile(revised.plan);
console.log("what the camera does now (beats whose values changed):");
for (const a of after.result.reports) {
  const b = before.result.reports.find((r) => r.beat === a.beat)!;
  const pairs: Array<[string, number, number]> = [
    ["height m", b.height_m, a.height_m], ["range m", b.range_m, a.range_m], ["bearing", b.bearing, a.bearing],
    ["seconds", Math.round(before.seconds.get(a.beat)!), Math.round(after.seconds.get(a.beat)!)], ["lowest m over ground", b.min_clearance_m ?? 0, a.min_clearance_m ?? 0],
  ];
  const moved = pairs.filter(([, x, y]) => x !== y);
  if (moved.length) console.log(`  beat ${a.beat + 1} ${a.motion}: ${moved.map(([n, x, y]) => `${n} ${x} -> ${y}`).join(", ")}`);
}
// The flight's turning, which the linter does not check (director.md's comfort limit): a side changed under a travel can make it swing round.
const turning = (shots: Shot[]) => flightStats(sampleFlight(buildTimeline(shots, cameraOfMapView({ lng: 0, lat: 0, zoom: 14, bearing: 0, pitch: 60 }, H), H, ground), 0.1)).shots;
const was = turning(before.shots), now = turning(after.shots);
for (const r of now) {
  if (r.shot < 0) continue;
  const old = was.find((x) => x.shot === r.shot)!;
  if (r.maxBearingRate > COMFORT_BEARING_DPS && r.maxBearingRate > old.maxBearingRate + 1)
    console.log(`  warning flight, beat ${after.result.reports[r.shot]!.beat + 1}: turns at up to ${r.maxBearingRate.toFixed(1)} degrees per second (was ${old.maxBearingRate.toFixed(1)}; comfort ${COMFORT_BEARING_DPS})`);
}
for (const d of after.result.diagnostics) console.log(`  warning ${d.layer}${d.beat === null ? "" : `, beat ${d.beat + 1}`}: ${d.message}`);
if (counted.unknown()) { console.log(`not written: the ground was unknown in ${counted.unknown()} reads (the DEM source has no tile there)`); process.exit(1); }
writeFileSync(outPath, JSON.stringify(revised.plan, null, 1) + "\n");
console.log(`written ${outPath}; check it: npm run plan:compile -- ${outPath} <shots.json> --lint <tileset dir>`);
