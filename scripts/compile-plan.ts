/**
 * E044: compile a director plan (michiyuki's director-plan.ts) into a shot script, over the demo's ground (D32) on MapLibre's terrain as E042
 * found it (scripts/dem-terrain.ts). With `--lint <tileset dir>`, the compiled script goes through the tour linter (scripts/measure-tour-
 * demand.ts) and is written only when the linter passes: a plan that fails the linter is not shipped (D33, proposed).
 *
 *   npm run plan:compile -- <plan.json> <out shots.json> [--size 1280x800] [--dem-cache data/dem] [--dem-shift 2] [--map-zoom 17] [--lint <tileset dir>] [--tiles <tileset dir>] [--json report.json]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { compilePlan, shotScriptOf, zoomOfRange, type DirectorPlan } from "michiyuki";
import { groundOf } from "michiyuki";
import { buildTimeline, cameraOfMapView, mapViewOf, parseShotScript, sampleTimeline, type Shot } from "michiyuki";
import { countingGround, DEM_URL, DemTerrain } from "./dem-terrain.js";
import { heightsNear } from "./tile-tops.js";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const [, v] = args.splice(i, 2);
  return v!;
};
const [W, H] = opt("--size", "1280x800").split("x").map(Number) as [number, number];
const demCache = opt("--dem-cache", "data/dem");
// E059: how far the DEM is lowered, as the page that plays the tour lowers its terrain (the demo: 2 m; a map that does not: 0).
const demShift = Number(opt("--dem-shift", "2"));
const lintDir = opt("--lint", "");
// E053: the tiles standing subjects are measured in (default: the tileset linted against).
// Only a tile directory has tops to read (scripts/tile-tops.ts); a linted archive is not one.
const tilesGiven = opt("--tiles", "");
const isDirectory = (p: string): boolean => existsSync(p) && statSync(p).isDirectory();
if (tilesGiven && !isDirectory(tilesGiven)) { console.error(`--tiles ${tilesGiven}: not a tile directory`); process.exit(1); }
const tilesDir = tilesGiven || (isDirectory(lintDir) ? lintDir : "");
const jsonOut = opt("--json", "");
const [planPath, outPath] = args;
if (!planPath || !outPath) {
  console.error("usage: compile-plan <plan.json> <out shots.json> [--size WxH] [--dem-cache dir] [--lint <tileset dir>] [--json report.json]");
  process.exit(1);
}

// The script names its plan (`_note`, `_plan`): as a path inside the repository, so a plan outside it is refused.
const planName = relative(process.cwd(), resolve(planPath));
if (planName.startsWith("..") || isAbsolute(planName)) { console.error(`${planPath}: a plan is kept in the repository (demo/plans/)`); process.exit(1); }
const plan = JSON.parse(readFileSync(planPath, "utf8")) as DirectorPlan;
// By default the finest terrain (map zoom 17, DEM zoom 16): the plan is solved once, not per frame; the linter then reads each frame at its zoom.
// `--map-zoom` solves it on a coarser terrain: a tour of a whole prefecture, its camera kilometres up, needs no finer.
const dem = new DemTerrain(demCache, DEM_URL, demShift);
dem.zoom = Number(opt("--map-zoom", "17"));
const counted = countingGround(groundOf(dem));
const ground = counted.ground;
const isSea = (lng: number, lat: number): boolean => { const g = ground(lng, lat); return g !== null && g + dem.shiftM <= 0.5; };
const result = compilePlan(plan, { width: W, height: H, ground, isSea, ...(tilesDir ? { top: (lng: number, lat: number, r: number) => heightsNear(tilesDir, lng, lat, r)?.top_m ?? null } : {}) });

// E046: an orbit's and a travel's seconds come from their planned flight (E031), which the player computes when it reads the shot.
let parsed: Shot[] = [];
try { parsed = parseShotScript({ shots: result.shots }).shots; } catch (e) { if (!result.diagnostics.some((d) => d.severity === "error")) throw e; }
const shotOfBeat = new Map(result.reports.map((r, k) => [r.beat, parsed[k]] as const));
for (const r of result.reports) if (r.duration_s === null) r.duration_s = +(shotOfBeat.get(r.beat)?.duration_s ?? 0).toFixed(1);
console.log(`${planPath}: "${plan.title}", ${plan.beats.length} beats -> ${result.shots.length} shots, ${parsed.reduce((n, s) => n + s.duration_s, 0).toFixed(1)} s`);
for (const r of result.reports) {
  const extra = (r.sweep_deg !== undefined ? `, sweep ${r.sweep_deg} deg` : "") + (r.length_m !== undefined ? `, path ${r.length_m} m${r.min_clearance_m !== undefined ? `, lowest ${r.min_clearance_m} m over the ground` : ""}` : "");
  for (const s of r.structures ?? []) console.log(`  beat ${r.beat + 1} stands: ${s.name} from ${s.foot_m} to ${s.top_m} m`);
  console.log(`  beat ${r.beat + 1} ${r.motion.padEnd(6)} fill ${r.fill ?? "-"}: ends bearing ${r.bearing}, pitch ${r.pitch}, range ${r.range_m} m, height ${r.height_m} m, camera at ${r.camera_at.join(", ")} (${r.camera_over_sea ? "sea" : "land"}; line of sight ${(r.sea_share * 100).toFixed(0)} % sea)${extra}, ${r.duration_s} s`);
}
for (const d of result.diagnostics) console.log(`  ${d.severity.padEnd(7)} ${d.layer}${d.beat === null ? "" : `, beat ${d.beat + 1}`}: ${d.message}`);
const errors = result.diagnostics.filter((d) => d.severity === "error").length;

// The linter's starting view: the compiled script's first moment.
const first = result.reports[0];
let start = "";
if (first && parsed.length) {
  const seed = cameraOfMapView({ lng: first.look_at[0], lat: first.look_at[1], zoom: zoomOfRange(first.range_m, H, first.look_at[1]), bearing: first.bearing, pitch: first.pitch }, H);
  const v = mapViewOf(sampleTimeline(buildTimeline(parsed, seed, H), 0).camera, H);
  start = [+v.center[0].toFixed(6), +v.center[1].toFixed(6), +v.zoom.toFixed(3), +v.bearing.toFixed(1), +v.pitch.toFixed(1)].join(",");
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify({ reports: result.reports, diagnostics: result.diagnostics, start }, null, 1) + "\n");
// Without the ground the compiler takes 0 m, and writes a camera inside the mountains: nothing is written then.
if (counted.unknown()) {
  console.log(`not written: the ground was unknown in ${counted.unknown()} reads (the DEM source has no tile there)`);
  process.exit(1);
}
if (errors) {
  console.log(`not written: ${errors} compile error(s)`);
  process.exit(1);
}

const script = JSON.stringify(shotScriptOf(plan, result, planName)).replace('"shots":[{', '"shots":[\n{').replaceAll('},{"type"', '},\n{"type"') + "\n";
if (!lintDir) {
  writeFileSync(outPath, script);
  console.log(`written ${outPath} (not linted); lint with: npm run lint:tour -- <tileset dir> ${outPath} --start ${start}`);
  process.exit(0);
}
// Lint a candidate beside the output; keep it only if the linter passes.
const candidate = `${outPath}.candidate.json`;
writeFileSync(candidate, script);
const here = dirname(fileURLToPath(import.meta.url));
const linter = [join(here, "measure-tour-demand.mjs"), join(process.cwd(), "demo", "build", "measure-tour-demand.mjs")].find(existsSync);
if (!linter) {
  console.error("the linter bundle demo/build/measure-tour-demand.mjs is missing (npm run plan:compile builds it)");
  process.exit(1);
}
let passed = true;
try {
  const out = execFileSync("node", [linter, lintDir, candidate, "--start", start, "--size", `${W}x${H}`, "--dem-cache", demCache, "--mbps", "2.4"], { encoding: "utf8", maxBuffer: 1 << 26 });
  process.stdout.write(out);
} catch (e) {
  const err = e as { stdout?: string; status?: number };
  process.stdout.write(err.stdout ?? "");
  passed = false;
}
if (passed) {
  renameSync(candidate, outPath);
  console.log(`linted and written: ${outPath}`);
} else {
  unlinkSync(candidate);
  console.log(`not written: the linter failed (a plan that fails the linter is not shipped)`);
  process.exit(1);
}
