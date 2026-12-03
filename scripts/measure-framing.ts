/**
 * E053: where standing things appear in the frame as a tour plays: for each target, while the camera is within `--range` metres of it,
 * the screen height of its middle (0: the frame's top edge, 1: the bottom) and how long it is well framed (middle between 0.2 and 0.8 of
 * the height and inside the width, foot and top in the frame). The heights come from the tileset's splats (scripts/tile-tops.ts). No
 * browser, no occlusion.
 *
 *   npm run measure:framing -- <tileset dir> <shots.json> <targets.json> [--size 1280x800] [--range 1500] [--log from:to:step]
 *
 * targets.json: { "<name>": { "at": [lng, lat], "radius_m": r } }.
 */
import { readFileSync } from "node:fs";

import { cameraModel, mercator, type View } from "../demo/src/camera.js";
import { groundOf } from "../demo/src/ground.js";
import { buildTimeline, cameraOfMapView, mapViewOf, parseShotScript, sampleTimeline } from "../demo/src/shot-player.js";
import { DemTerrain } from "./dem-terrain.js";
import { heightsNear } from "./tile-tops.js";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const [, v] = args.splice(i, 2);
  return v!;
};
const [W, H] = opt("--size", "1280x800").split("x").map(Number) as [number, number];
const range = Number(opt("--range", "1500")), log = opt("--log", ""), demCache = opt("--dem-cache", "data/dem");
const [dir, shotsPath, targetsPath] = args;
if (!dir || !shotsPath || !targetsPath) { console.error("usage: measure-framing <tileset dir> <shots.json> <targets.json> [--size WxH] [--range m] [--log from:to:step]"); process.exit(1); }

const dem = new DemTerrain(demCache);
dem.zoom = 17;
const ground = groundOf(dem);
const script = parseShotScript(JSON.parse(readFileSync(shotsPath, "utf8")));
const timeline = buildTimeline(script.shots, cameraOfMapView({ lng: 129.7215, lat: 33.1768, zoom: 16.4, bearing: -30, pitch: 62 }, H), H, ground);
const targets = Object.entries(JSON.parse(readFileSync(targetsPath, "utf8")) as Record<string, { at: [number, number]; radius_m: number }>).map(([name, t]) => {
  const h = heightsNear(dir, t.at[0], t.at[1], t.radius_m);
  if (!h) throw new Error(`${name}: no data`);
  return { name, at: t.at, base: ground(t.at[0], t.at[1]) ?? h.ground_m, top: h.top_m };
});

function project(view: View, lng: number, lat: number, z: number): { x: number; y: number } | null {
  const c = cameraModel(view);
  const [X, Y] = mercator(lng, lat);
  const rel = [(X - c.mx) * c.K - c.position[0], -(Y - c.my) * c.K - c.position[1], z - c.position[2]] as const;
  const depth = rel[0] * c.f[0] + rel[1] * c.f[1] + rel[2] * c.f[2];
  if (depth <= 1) return null;
  return {
    x: 0.5 + ((rel[0] * c.right[0] + rel[1] * c.right[1] + rel[2] * c.right[2]) / depth) * c.pxPerUnit / W,
    y: 0.5 - ((rel[0] * c.up[0] + rel[1] * c.up[1] + rel[2] * c.up[2]) / depth) * c.pxPerUnit / H,
  };
}

const dt = 0.5;
const [from, to, step] = (log || "0:0:1").split(":").map(Number) as [number, number, number];
for (const t of targets) {
  console.log(`${t.name}: foot ${t.base.toFixed(0)} m, top ${t.top.toFixed(0)} m (${(t.top - t.base).toFixed(0)} m high)`);
  const per = new Map<number, { near: number; good: number; ys: number[] }>();
  for (let s = 0; s <= timeline.duration; s += dt) {
    const sample = sampleTimeline(timeline, s);
    const m = mapViewOf(sample.camera, H);
    const view: View = { lng: m.center[0], lat: m.center[1], zoom: m.zoom, bearing: m.bearing, pitch: m.pitch, width: W, height: H, centreZ: m.elevation ?? 0 };
    const c = cameraModel(view);
    const [X, Y] = mercator(t.at[0], t.at[1]);
    const d = Math.hypot((X - c.mx) * c.K - c.position[0], -(Y - c.my) * c.K - c.position[1]);
    if (d > range) continue;
    const mid = project(view, t.at[0], t.at[1], (t.base + t.top) / 2), foot = project(view, t.at[0], t.at[1], t.base), top = project(view, t.at[0], t.at[1], t.top);
    const inFrame = (p: { x: number; y: number } | null): boolean => p !== null && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
    const seen = inFrame(mid);
    const good = seen && mid!.y >= 0.2 && mid!.y <= 0.8 && inFrame(foot) && inFrame(top);
    const r = per.get(sample.index) ?? { near: 0, good: 0, ys: [] };
    r.near += dt; if (good) r.good += dt; if (seen) r.ys.push(mid!.y);
    per.set(sample.index, r);
    if (log && s >= from && s <= to && Math.abs((s - from) % step) < dt / 2) console.log(`  t ${s.toFixed(0)} shot ${sample.index + 1} dist ${d.toFixed(0)} m, camera ${c.position[2].toFixed(0)} pitch ${view.pitch.toFixed(1)}: mid y ${mid ? mid.y.toFixed(2) : "-"} x ${mid ? mid.x.toFixed(2) : "-"}, top y ${top ? top.y.toFixed(2) : "-"}, foot y ${foot ? foot.y.toFixed(2) : "-"}`);
  }
  for (const [i, r] of per) {
    const ys = r.ys.sort((a, b) => a - b);
    console.log(`  shot ${i + 1}: within ${range} m ${r.near} s, in frame ${(ys.length * dt)} s, well framed ${r.good} s, middle y median ${ys.length ? ys[ys.length >> 1]!.toFixed(2) : "-"}`);
  }
}
