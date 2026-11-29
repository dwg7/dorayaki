/**
 * E037: a camera tour from an ordered list of points of interest (the names of things on the basemap, scripts/shots/pois.mjs).
 *
 *   npm run shots:poi-tour -- <route.json> <out shots.json>
 *
 * route.json: { "tilejson": "<the tileset's TileJSON URL>", "pois": [{ "name", "lng", "lat" }, ...] } in visiting order.
 * One planned track (E031) passes beside each point (PASS_M to the right of the way through it), low and slow there, and looks at it
 * (the track's `pois`: the gaze turns to a point as the camera comes within FAR_M, fully within NEAR_M); a leg longer than LONG_M
 * gets a waypoint in its middle, high and fast. Heights are camera heights above the highest splat near the path, read from the
 * tileset's z17 tiles over HTTP, so anyone can run it again. The tour ends with a crane up.
 */
import { readFileSync, writeFileSync } from "node:fs";

import { extractSurfelBlocks } from "../src/mlt-frame.js";
import { decodeSurfelBlock } from "../src/surfel-block.js";
import { tileLatitude, tileLongitude } from "../src/tile-geometry.js";

const PASS_M = 250; // the camera passes this far beside a point of interest
const LONG_M = 1200; // a longer leg rises in its middle
const LOW = { clear: 80, radius: 150, speed: 25 }; // at a point: metres above the highest splat within `radius`, m/s
const HIGH = { clear: 250, radius: 300, speed: 90 }; // in the middle of a long leg
const ALT_M = 150, LEAD_M = 400; // the track: camera above its path, looking this far ahead between points
const NEAR_M = 300, FAR_M = 480; // the gaze is on a point within NEAR_M, back on the path beyond FAR_M (points closer than about 2 x FAR_M
// to each other share the gaze, and its target can pass close to the camera: keep the route's points farther apart than that)
const SEGMENT_CLEAR = { clear: 45, radius: 60, step: 50 }; // every segment, sampled: at least this far above the splats

interface Poi { name: string; lng: number; lat: number }
const [routePath, outPath] = process.argv.slice(2);
if (!routePath || !outPath) { console.error("usage: poi-tour <route.json> <out shots.json>"); process.exit(1); }
const route = JSON.parse(readFileSync(routePath, "utf8")) as { tilejson: string; pois: Poi[] };

// Metres around the first point (the player's own sphere: shot-player localPath).
const R = 6378137, D = Math.PI / 180, lat0 = route.pois[0]!.lat, lng0 = route.pois[0]!.lng;
const kx = R * D * Math.cos(lat0 * D), ky = R * D;
const xy = (p: { lng: number; lat: number }): [number, number] => [(p.lng - lng0) * kx, (p.lat - lat0) * ky];
const ll = ([x, y]: [number, number]): { lng: number; lat: number } => ({ lng: lng0 + x / kx, lat: lat0 + y / ky });

// The highest splat within r metres of a point, from the tileset's z17 tiles (fetched once each).
const tj = (await (await fetch(route.tilejson)).json()) as { tiles: string[] };
const tiles = new Map<string, Array<[number, number, number]>>();
async function tilePoints(x: number, y: number): Promise<Array<[number, number, number]>> {
  const k = `${x}/${y}`;
  if (!tiles.has(k)) {
    const res = await fetch(tj.tiles[0]!.replace("{z}", "17").replace("{x}", String(x)).replace("{y}", String(y)));
    const pts: Array<[number, number, number]> = [];
    if (res.ok) for (const b of extractSurfelBlocks(new Uint8Array(await res.arrayBuffer()))) for (const s of decodeSurfelBlock(b)) {
      const t = { z: 17, x, y };
      pts.push([...xy({ lng: tileLongitude(t, s.x), lat: tileLatitude(t, s.y) }), s.z]);
    }
    tiles.set(k, pts);
  }
  return tiles.get(k)!;
}
const tileX = (lng: number): number => Math.floor(((lng + 180) / 360) * 2 ** 17);
const tileY = (lat: number): number => Math.floor(((1 - Math.log(Math.tan(lat * D) + 1 / Math.cos(lat * D)) / Math.PI) / 2) * 2 ** 17);
async function highest([x, y]: [number, number], r: number): Promise<number> {
  const a = ll([x - r, y - r]), b = ll([x + r, y + r]);
  let top = 0;
  for (let tx = tileX(a.lng); tx <= tileX(b.lng); tx++) for (let ty = tileY(b.lat); ty <= tileY(a.lat); ty++) {
    for (const p of await tilePoints(tx, ty)) if (p[2] > top && Math.hypot(p[0] - x, p[1] - y) <= r) top = p[2];
  }
  return top;
}

// Waypoints: beside each point (to the right of the way through it), and the middle of each long leg.
const P = route.pois.map(xy);
const unit = (a: [number, number], b: [number, number]): [number, number] => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
interface Waypoint { at: [number, number]; kind: typeof LOW | typeof HIGH; camera: number }
const way: Waypoint[] = [];
for (let i = 0; i < P.length; i++) {
  const [ux, uy] = unit(P[Math.max(0, i - 1)]!, P[Math.min(P.length - 1, i + 1)]!);
  way.push({ at: [P[i]![0] + uy * PASS_M, P[i]![1] - ux * PASS_M], kind: LOW, camera: 0 });
  if (i + 1 < P.length && Math.hypot(P[i + 1]![0] - P[i]![0], P[i + 1]![1] - P[i]![1]) > LONG_M) {
    way.push({ at: [(P[i]![0] + P[i + 1]![0]) / 2, (P[i]![1] + P[i + 1]![1]) / 2], kind: HIGH, camera: 0 });
  }
}
// A tail one lead beyond the last pass, so the camera itself ends beside the last point (the base stops `lead` before the path's end).
{ const a = way[way.length - 1]!.at, [ux, uy] = unit(P[P.length - 2]!, P[P.length - 1]!); way.push({ at: [a[0] + ux * LEAD_M, a[1] + uy * LEAD_M], kind: LOW, camera: 0 }); }
for (const w of way) w.camera = (await highest(w.at, w.kind.radius)) + w.kind.clear;
// A high waypoint rises no faster than CLIMB from its neighbours (the gaze runs LEAD_M ahead along the path's height: a steeper
// climb puts it above the camera, looking at the sky), but stays at least HIGH_MIN_CLEAR above the splats.
const CLIMB = 0.18, HIGH_MIN_CLEAR = 120;
for (let i = 0; i < way.length; i++) {
  const w = way[i]!;
  if (w.kind !== HIGH) continue;
  const reach = [way[i - 1], way[i + 1]].filter((n): n is Waypoint => n !== undefined).map((n) => n.camera + CLIMB * Math.hypot(n.at[0] - w.at[0], n.at[1] - w.at[1]));
  w.camera = Math.max((await highest(w.at, w.kind.radius)) + HIGH_MIN_CLEAR, Math.min(w.camera, ...reach));
}
// Every segment, sampled: raise both ends where the straight line between them comes too close to the splats.
for (let round = 0; round < 6; round++) {
  let raised = false;
  for (let i = 0; i + 1 < way.length; i++) {
    const a = way[i]!, b = way[i + 1]!, len = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]);
    let need = 0;
    for (let d = 0; d <= len; d += SEGMENT_CLEAR.step) {
      const f = len > 0 ? d / len : 0, at: [number, number] = [a.at[0] + (b.at[0] - a.at[0]) * f, a.at[1] + (b.at[1] - a.at[1]) * f];
      need = Math.max(need, (await highest(at, SEGMENT_CLEAR.radius)) + SEGMENT_CLEAR.clear - (a.camera + (b.camera - a.camera) * f));
    }
    if (need > 0.5) { a.camera += need; b.camera += need; raised = true; }
  }
  if (!raised) break;
}

const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
const path = way.map((w) => { const p = ll(w.at); return [round6(p.lng), round6(p.lat), Math.round(w.camera - ALT_M)]; });
const last = route.pois[route.pois.length - 1]!;
const script = {
  _demo: "?shots=" + outPath.replace(/^.*\//, "").replace(/\.json$/, ""),
  _note: `Generated by scripts/poi-tour.ts (E037) from ${routePath.replace(/^.*\//, "")}: one planned track past ${route.pois.length} points of interest from the basemap (${route.pois.map((p) => p.name).join(", ")}), ${PASS_M} m beside each, low and slow there and looking at it, high and fast in the middle of legs over ${LONG_M} m; then a crane up. Not a specification.`,
  shots: [
    { type: "track", subject: "points-of-interest", intent: "Visit each place in turn: come down and slow beside it while looking at it, rise and speed up between places.",
      path, speeds_mps: way.map((w) => w.kind.speed), offset_m: 0, alt_m: ALT_M, lead_m: LEAD_M,
      pois: route.pois.map((p) => [round6(p.lng), round6(p.lat)]), pois_near_m: NEAR_M, pois_far_m: FAR_M,
      motion: { cruise_mps: HIGH.speed, lateral_accel_mps2: 3, accel_mps2: 1.5, heading_dps: 10, round_m: 200, time_scale: 1 } },
    { type: "crane", subject: last.name, intent: "Rise to close.", look_at: { lng: last.lng, lat: last.lat }, to: { alt_m: 1500 }, duration_s: 20, easing: "easeInOut" },
  ],
};
writeFileSync(outPath, JSON.stringify(script) + "\n");
console.log(`${outPath}: ${way.length} waypoints (${way.filter((w) => w.kind === HIGH).length} high), camera ${Math.round(Math.min(...way.map((w) => w.camera)))} to ${Math.round(Math.max(...way.map((w) => w.camera)))} m above sea level, ${tiles.size} z17 tiles read`);
