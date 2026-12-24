/**
 * E028: the tiles a tour needs, when, and whether a network could deliver them in time, before anything is played (the "tour linter" v0
 * of documents/director.md). The shots are sampled every `--dt` seconds with the player's own timeline; at each sample the view chooses
 * its tiles with the demo's own budgeted selection (`?mixed=1`); a tile's deadline is the first time it is wanted. Then three fetch
 * policies are simulated on one link of `--mbps` megabytes per second with `--latency` seconds per request and `--parallel` requests at once:
 *
 *   on-demand   a tile is requested at its deadline (no look-ahead);
 *   ahead-3s    requested 3 s before its deadline (about the demo's 1.5 and 3 s prefetch, without its cap of 6 tiles per view);
 *   full-EDF    every tile requested at the start, earliest deadline first (the whole route is known).
 *
 * A tile that arrives after its deadline is late; the report gives, per shot, the bytes newly wanted and, per policy, how many tiles and
 * bytes were late and the worst lateness. Tile sizes are the files' sizes.
 *
 * E044 makes it the whole tour linter (documents/director.md, Translation step 1). The ground is the demo's (`groundOf`, ground.ts, D32)
 * over MapLibre's terrain as E042 found it (scripts/dem-terrain.ts): the timeline sets look-at heights from it as the player does (D18),
 * and the selection measures each tile at it (E034, E039), as in the demo. Then every 0.1 s of the tour is checked (michiyuki's tour-lint.ts):
 * the camera's clearance above the ground, and the data edge (the look-at point without data, the frame's ground mostly without data).
 * `--ground none` keeps the old flat ground (height 0). `--json <file>` writes the numbers. The exit code is 1 when a check fails hard.
 *
 * The tileset may also be a `.pmtiles` or `.equat` file, or the URL of one, of an EqualTiles catalog or of a TileJSON (scripts/tile-set.ts).
 *
 *   npm run lint:tour -- <tileset> <shots.json> [--size 1280x800] [--dt 0.25] [--mbps 2,8] [--latency 0.15] [--parallel 6]
 *     [--start lng,lat,zoom,bearing,pitch] [--budget 40] [--splats 4000000] [--ground dem|none] [--dem-cache data/dem] [--json out.json]
 *   (npm run measure:tour-demand is the same command)
 */
import { readFileSync, writeFileSync } from "node:fs";

import { cameraModel, effectiveZoom, mercator, type View } from "michiyuki";
import { selectBudgetedTiles } from "../demo/src/mixed-selection.js";
import { reachOf, viewBounds } from "../demo/src/view-bounds.js";
import { groundOf } from "michiyuki";
import { buildTimeline, cameraOfMapView, mapViewOf, parseShotScript, sampleTimeline } from "michiyuki";
import { lintTimeline } from "michiyuki";
import { DemTerrain } from "./dem-terrain.js";
import { openTileSet, tileKey } from "./tile-set.js";
import type { TileAddress } from "../src/tile-geometry.js";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const [, v] = args.splice(i, 2);
  return v!;
};
const [W, H] = opt("--size", "1280x800").split("x").map(Number) as [number, number];
const dt = Number(opt("--dt", "0.25"));
const speeds = opt("--mbps", "2,8").split(",").map(Number);
const latency = Number(opt("--latency", "0.15"));
const parallel = Number(opt("--parallel", "6"));
const [sLng, sLat, sZoom, sBearing, sPitch] = opt("--start", "129.7215,33.1768,16.4,-30,62").split(",").map(Number) as [number, number, number, number, number];
const budgetMB = Number(opt("--budget", "40"));
const budgetSplats = Number(opt("--splats", "4000000"));
const groundMode = opt("--ground", "dem");
const demCache = opt("--dem-cache", "data/dem");
const jsonOut = opt("--json", "");
const [dir, shotsPath] = args;
if (!dir || !shotsPath) {
  console.error("usage: measure-tour-demand <tileset dir | .pmtiles | .equat | URL> <shots.json> [--size WxH] [--dt s] [--mbps a,b] [--latency s] [--parallel n] [--start lng,lat,zoom,bearing,pitch]");
  process.exit(1);
}

// The tileset: a directory is listed whole; an archive is read as the tour asks for its tiles (scripts/tile-set.ts).
const set = await openTileSet(dir);
const key = tileKey;
/** The mean size of the tiles known so far, by zoom: the guess for one not read yet. */
const seenByZoom = new Map<number, { n: number; bytes: number }>();
const meanOf = (z: number): number => { const s = seenByZoom.get(z); return s ? s.bytes / s.n : 1e6; };
const note = (t: TileAddress): void => {
  const bytes = set.size(t)!, s = seenByZoom.get(t.z) ?? { n: 0, bytes: 0 };
  seenByZoom.set(t.z, { n: s.n + 1, bytes: s.bytes + bytes });
};

// D32: the demo's ground, over MapLibre's terrain as E042 found it. The timeline is built at the start view's zoom (the player builds it
// once, when the tour starts); each check reads the terrain at the frame's own zoom.
const dem = new DemTerrain(demCache);
const ground = groundOf(dem);
const groundAtZoom = (lng: number, lat: number, zoom: number): number | null => { dem.zoom = zoom; return ground(lng, lat); };
const useGround = groundMode !== "none";
const script = parseShotScript(JSON.parse(readFileSync(shotsPath, "utf8")));
const startElevation = useGround ? groundAtZoom(sLng, sLat, sZoom) ?? 0 : undefined;
const start = cameraOfMapView({ lng: sLng, lat: sLat, zoom: sZoom, bearing: sBearing, pitch: sPitch, ...(startElevation !== undefined ? { elevation: startElevation } : {}) }, H);
dem.zoom = sZoom;
const timeline = buildTimeline(script.shots, start, H, useGround ? ground : undefined);

// Deadlines: the first time each tile is wanted. From an archive, the pass is repeated until it wants no tile not yet read.
const deadline = new Map<string, { t: number; shot: number; tile: TileAddress }>();
const wantedPerSample: number[] = [];
// The data-edge check looks as far as the selection does, at the highest frame of the tour (lintTimeline takes one distance).
let reach = 0;
const counted = new Set<string>();
for (;;) {
deadline.clear();
wantedPerSample.length = 0;
for (let t = 0; t <= timeline.duration + 1e-9; t += dt) {
  const { camera, index } = sampleTimeline(timeline, t);
  const v = mapViewOf(camera, H);
  const view: View = {
    lng: v.center[0], lat: v.center[1], zoom: v.zoom, bearing: v.bearing, pitch: v.pitch, width: W, height: H, centreZ: v.elevation ?? 0,
  };
  if (useGround) {
    // MapLibre draws far terrain from coarser tiles (by distance, as the tile selection does): read each point at the zoom it is drawn at.
    const c = cameraModel(view);
    view.groundAt = (lng: number, lat: number) => {
      const [X, Y] = mercator(lng, lat);
      return groundAtZoom(lng, lat, Math.min(v.zoom, effectiveZoom(c, [(X - c.mx) * c.K, -(Y - c.my) * c.K, view.centreZ])));
    };
  }
  reach = Math.max(reach, reachOf(view));
  const want = selectBudgetedTiles(set.index, viewBounds(view), view, {
    maxBytes: budgetMB * 1e6, maxSplats: budgetSplats, knownBytes: (x) => set.size(x), priorBytes: meanOf,
  });
  for (const w of want) set.need(w);
  wantedPerSample.push(want.length);
  for (const w of want) if (!deadline.has(key(w))) deadline.set(key(w), { t, shot: index, tile: w });
}
const read = await set.load();
for (const d of deadline.values()) if (set.size(d.tile) !== undefined && !counted.has(key(d.tile))) { counted.add(key(d.tile)); note(d.tile); }
if (read === 0) break;
}
if (set.known() === 0 || deadline.size === 0) {
  console.error(`${dir}: the tour wants no tile of this tileset (none read): nothing to check`);
  process.exit(1);
}
const needs = [...deadline.entries()].map(([k, d]) => ({ key: k, t: d.t, shot: d.shot, bytes: set.size(d.tile)! })).sort((a, b) => a.t - b.t);

console.log(`${shotsPath}: ${script.shots.length} shots, ${timeline.duration} s; ${set.known()} tiles known in ${dir}; view ${W}x${H}, every ${dt} s`);
console.log(`unique tiles wanted: ${needs.length}, ${(needs.reduce((n, x) => n + x.bytes, 0) / 1e6).toFixed(1)} MB; wanted per view: median ${[...wantedPerSample].sort((a, b) => a - b)[wantedPerSample.length >> 1]}, max ${Math.max(...wantedPerSample)}`);

// Newly wanted bytes per shot, and the heaviest second.
let tAcc = 0;
script.shots.forEach((s, i) => {
  const mine = needs.filter((n) => n.shot === i);
  const bytes = mine.reduce((n, x) => n + x.bytes, 0);
  const first = mine.filter((n) => n.t < tAcc + 1).reduce((n, x) => n + x.bytes, 0);
  console.log(`  shot ${i + 1} ${s.type.padEnd(8)} ${String(s.duration_s).padStart(3)} s: ${String(mine.length).padStart(4)} new tiles, ${(bytes / 1e6).toFixed(1).padStart(6)} MB (${(bytes / 1e6 / s.duration_s).toFixed(2)} MB/s mean; ${(first / 1e6).toFixed(1)} MB wanted in its first second)`);
  tAcc += s.duration_s;
});

/** One link, `parallel` requests at once sharing `mbps`, each paying `latency`; requests start no earlier than their release time, in the given order. */
function simulate(order: Array<{ t: number; bytes: number; release: number }>, mbps: number): { late: number; lateBytes: number; worst: number } {
  const lanes = new Array<number>(parallel).fill(0); // when each lane is free
  const perLane = (mbps * 1e6) / parallel;
  let late = 0, lateBytes = 0, worst = 0;
  for (const n of order) {
    let li = 0;
    for (let i = 1; i < parallel; i++) if (lanes[i]! < lanes[li]!) li = i;
    const begin = Math.max(lanes[li]!, n.release);
    const end = begin + latency + n.bytes / perLane;
    lanes[li] = end;
    if (end > n.t + 1e-9) { late++; lateBytes += n.bytes; worst = Math.max(worst, end - n.t); }
  }
  return { late, lateBytes, worst };
}
for (const mbps of speeds) {
  const row = (name: string, release: (t: number) => number): string => {
    const r = simulate(needs.map((n) => ({ t: n.t, bytes: n.bytes, release: release(n.t) })), mbps);
    return `${name} ${r.late} late (${(r.lateBytes / 1e6).toFixed(1)} MB), worst ${r.worst.toFixed(1)} s`;
  };
  // The shortest wait before playing (all deadlines later by `p`) that leaves no tile late, for the look-ahead policies.
  const preroll = (ahead: number): string => {
    const lateWith = (p: number): number => simulate(needs.map((n) => ({ t: n.t + p, bytes: n.bytes, release: ahead === Infinity ? 0 : Math.max(0, n.t + p - ahead) })), mbps).late;
    if (lateWith(600) > 0) return "> 600 s";
    let lo = 0, hi = 600;
    while (hi - lo > 0.1) { const mid = (lo + hi) / 2; if (lateWith(mid) > 0) lo = mid; else hi = mid; }
    return `${hi.toFixed(1)} s`;
  };
  console.log(`${mbps} MB/s, ${latency} s latency, ${parallel} parallel: ${row("on-demand", (t) => t)}; ${row("ahead-3s", (t) => Math.max(0, t - 3))}; ${row("full-EDF", () => 0)}`);
  console.log(`  wait before playing for no late tile: ahead-3s ${preroll(3)}, full-EDF ${preroll(Infinity)}`);
}

// E044: clearance and data edge, every 0.1 s. Data: a finest-zoom tile of the tileset under the point (the finest zoom holds every splat).
const hasData = (lng: number, lat: number): boolean => set.need(set.tileAt(lng, lat));
// Sea: the finest DEM at or below 0.5 m above sea level (E042's land rule). Water has no splats, so it is not missing data.
const isSea = (lng: number, lat: number): boolean => { const g = groundAtZoom(lng, lat, 17); return g !== null && g + dem.shiftM <= 0.5; };
const check = (): ReturnType<typeof lintTimeline> => lintTimeline(timeline, { width: W, height: H, ground: useGround ? groundAtZoom : () => 0, hasData, maxDistance: reach, ...(useGround ? { isSea } : {}) });
let lint = check();
while (await set.load() > 0) lint = check();
const f1 = (x: number | null): string => (x === null ? "-" : x.toFixed(1));
console.log(`clearance and data edge (every 0.1 s, ground: ${useGround ? "terrain (D32)" : "flat 0 m"}):`);
for (const s of lint.shots) {
  console.log(`  shot ${s.shot + 1} ${script.shots[s.shot]!.type.padEnd(8)}: lowest ${f1(s.minClearance)} m above the ground; data under at least ${(s.minDataShare * 100).toFixed(0)} % of the frame's land; look-at on land without data ${s.lookAtNoData} frames, on the sea ${s.lookAtSea}; ground unknown ${s.groundUnknown} frames`);
}
const minClear = Math.min(...lint.shots.map((s) => s.minClearance ?? Infinity));
const errors = lint.diagnostics.filter((d) => d.severity === "error");
console.log(`diagnostics: ${errors.length} errors, ${lint.diagnostics.length - errors.length} warnings; lowest clearance ${f1(Number.isFinite(minClear) ? minClear : null)} m`);
for (const d of lint.diagnostics) console.log(`  ${d.severity.padEnd(7)} shot ${d.shot + 1}, ${d.from.toFixed(1)} to ${d.to.toFixed(1)} s, ${d.check}: ${d.message} (looking at ${d.at[1]} N ${d.at[0]} E)`);
if (jsonOut) {
  writeFileSync(jsonOut, JSON.stringify({
    shots: shotsPath, duration: timeline.duration, tiles: needs.length, mb: +(needs.reduce((n, x) => n + x.bytes, 0) / 1e6).toFixed(1),
    lowestClearance: Number.isFinite(minClear) ? +minClear.toFixed(1) : null, perShot: lint.shots, diagnostics: lint.diagnostics,
  }, null, 1));
}
if (errors.length > 0) process.exitCode = 1;
