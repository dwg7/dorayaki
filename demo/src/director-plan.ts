/**
 * E044: Director plan v0 (documents/director.md, Translation step 1). A plan is pure data that people (and later agents) edit: subjects
 * with their footprints, and beats, each with a purpose, a subject, a framing in screen terms, a motion and timing. The compiler turns
 * it into the shot JSON the player reads (shot-player.ts); the plan is never played directly. No DOM, no map: the ground and the sea
 * come from the caller.
 *
 * v0 compiles two motions:
 *
 * - `hold`: the camera stands still for `timing.duration_s`.
 * - `dolly`: the camera moves along its view axis from where the beat before left it to the beat's framing. The speed is planned, not
 *   written: the duration is the shortest that keeps the ground flow (speed over height) under `max_ground_flow` (default 0.5 per second,
 *   director.md's comfort limit) with the player's easeInOut, unless `timing.duration_s` asks for longer.
 *
 * Framing, in screen terms, solved into metres:
 *
 * - `fill`: how much of the frame the subject's footprint takes, the larger of its share of the width and of the height (1: it touches
 *   the frame's edges; above 1: it overflows, the camera is inside it).
 * - `pitch_deg`: degrees from straight down (default 70, framing B, E032).
 * - `from: "sea"`: the camera stands over the sea. Not bearing + 180 (director.md): every bearing is tried, each with its own distance
 *   for the fill, and kept when the ground under the camera is sea; the best is the one whose line of sight to the subject crosses the
 *   most sea, the middle of the run of bearings that tie. `from: { bearing_deg }` fixes the bearing instead.
 *
 * One subject seen `from` one side keeps one bearing for the whole plan (a later beat does not swing round), and a dolly keeps the
 * bearing and pitch of the beat before it (it moves along the view axis). Diagnostics name the plan's layer they concern.
 */
import { cameraModel, distanceForZoom, mercator, zoomForDistance, type View } from "./camera.js";
import type { LngLat, Shot } from "./shot-player.js";

export type PlanFrom = "sea" | { bearing_deg: number };

export interface PlanSubject {
  name: string;
  /** The subject's outline on the ground, [lng, lat] (an open ring: the last point is joined to the first). */
  footprint: Array<[number, number]>;
  /** The point the camera looks at; default the footprint's centroid. */
  look_at?: [number, number];
}

export interface PlanBeat {
  /** Why the beat is there, in words (copied to the shot's `intent`). */
  purpose: string;
  subject: string;
  framing: { fill: number; pitch_deg?: number; from?: PlanFrom };
  motion: { type: "hold" } | { type: "dolly" };
  timing?: { duration_s?: number };
}

export interface DirectorPlan {
  title: string;
  intent?: string;
  subjects: Record<string, PlanSubject>;
  defaults?: { pitch_deg?: number; from?: PlanFrom; max_ground_flow?: number };
  beats: PlanBeat[];
}

export interface CompileContext {
  width: number;
  height: number;
  /** Ground height (metres above sea level) at a point, where known. */
  ground: (lng: number, lat: number) => number | null;
  isSea: (lng: number, lat: number) => boolean;
}

export type PlanLayer = "plan" | "subject" | "framing" | "motion" | "timing";
export interface PlanDiagnostic { severity: "error" | "warning"; layer: PlanLayer; beat: number | null; message: string }

/** What a beat compiled to, in real values (director.md: show what changed in real values after each recompile). */
export interface BeatReport {
  beat: number;
  motion: "hold" | "dolly";
  look_at: [number, number];
  bearing: number;
  pitch: number;
  /** Camera to look-at point, metres, at the beat's end. */
  range_m: number;
  /** Camera height above the look-at point, metres, at the beat's end. */
  height_m: number;
  /** The ground point under the camera at the beat's end. */
  camera_at: [number, number];
  camera_over_sea: boolean;
  /** Share of the line of sight's ground, camera to subject, that is sea. */
  sea_share: number;
  fill: number;
  duration_s: number;
}

export interface CompileResult { shots: Shot[]; reports: BeatReport[]; diagnostics: PlanDiagnostic[] }

export const DEFAULT_PITCH_DEG = 70;
export const DEFAULT_MAX_GROUND_FLOW = 0.5;
/** Bearings tried for `from: "sea"`, degrees apart. */
export const SEA_BEARING_STEP_DEG = 5;
/** The steepest d'/d of a log-distance dolly with easeInOut is this many times its mean (the cubic's slope at its middle). */
const EASE_IN_OUT_PEAK = 3;
const DEG = Math.PI / 180;
const EARTH_RADIUS_M = 6378137;

/** Metres east and north of `o` (the player's local frame, a sphere of radius 6378137). */
function local(o: LngLat, p: [number, number]): [number, number] {
  return [(p[0] - o.lng) * DEG * EARTH_RADIUS_M * Math.cos(o.lat * DEG), (p[1] - o.lat) * DEG * EARTH_RADIUS_M];
}
function unlocal(o: LngLat, e: number, n: number): [number, number] {
  return [o.lng + e / (DEG * EARTH_RADIUS_M * Math.cos(o.lat * DEG)), o.lat + n / (DEG * EARTH_RADIUS_M)];
}

/** The area centroid of a ring. */
export function centroid(ring: ReadonlyArray<[number, number]>): [number, number] {
  const o = { lng: ring[0]![0], lat: ring[0]![1] };
  const p = ring.map((q) => local(o, q));
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i]!, [x1, y1] = p[(i + 1) % p.length]!;
    const k = x0 * y1 - x1 * y0;
    a += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k;
  }
  if (Math.abs(a) < 1e-9) return [ring.reduce((s, q) => s + q[0], 0) / ring.length, ring.reduce((s, q) => s + q[1], 0) / ring.length];
  return unlocal(o, cx / (3 * a), cy / (3 * a));
}

/** The ring with points every `step` metres along its edges. */
function densify(ring: ReadonlyArray<[number, number]>, step = 20): Array<[number, number]> {
  const o = { lng: ring[0]![0], lat: ring[0]![1] };
  const out: Array<[number, number]> = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!, b = ring[(i + 1) % ring.length]!;
    const [ax, ay] = local(o, a), [bx, by] = local(o, b);
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
    for (let k = 0; k < n; k++) out.push(unlocal(o, ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n));
  }
  return out;
}

/** How much of the frame the footprint takes (the larger share of width and height) for a view; Infinity when a point is behind the camera. */
export function fillOf(view: View, ring: ReadonlyArray<[number, number]>): number {
  const c = cameraModel(view);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [lng, lat] of ring) {
    const [X, Y] = mercator(lng, lat);
    const rel = [(X - c.mx) * c.K - c.position[0], -(Y - c.my) * c.K - c.position[1], view.centreZ - c.position[2]] as const;
    const depth = rel[0] * c.f[0] + rel[1] * c.f[1] + rel[2] * c.f[2];
    if (depth <= 1) return Infinity;
    const sx = ((rel[0] * c.right[0] + rel[1] * c.right[1] + rel[2] * c.right[2]) / depth) * c.pxPerUnit;
    const sy = ((rel[0] * c.up[0] + rel[1] * c.up[1] + rel[2] * c.up[2]) / depth) * c.pxPerUnit;
    x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
  }
  return Math.max((x1 - x0) / view.width, (y1 - y0) / view.height);
}

/** The distance (metres, camera to look-at point) that gives the footprint `fill` of the frame. */
export function distanceForFill(look: LngLat, centreZ: number, bearing: number, pitch: number, ring: ReadonlyArray<[number, number]>, fill: number, width: number, height: number): number {
  const view = (zoom: number): View => ({ lng: look.lng, lat: look.lat, zoom, bearing, pitch, width, height, centreZ });
  // Fill grows with zoom; bisect the zoom between a far view and a near one.
  let lo = 6, hi = 22;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (fillOf(view(mid), ring) < fill) lo = mid; else hi = mid;
  }
  return distanceForZoom((lo + hi) / 2, height, look.lat);
}

interface Placement { bearing: number; pitch: number; distance: number; cameraAt: [number, number]; overSea: boolean; seaShare: number }

function place(look: LngLat, centreZ: number, bearing: number, pitch: number, ring: ReadonlyArray<[number, number]>, fill: number, ctx: CompileContext): Placement {
  const distance = distanceForFill(look, centreZ, bearing, pitch, ring, fill, ctx.width, ctx.height);
  const r = distance * Math.sin(pitch * DEG);
  const cameraAt = unlocal(look, -Math.sin(bearing * DEG) * r, -Math.cos(bearing * DEG) * r);
  // The line of sight's ground from the camera to the subject's edge (the nearest footprint point along the bearing is not needed:
  // the half of the line nearer the camera is what the near frame shows).
  let sea = 0;
  const n = 24;
  for (let i = 0; i < n; i++) {
    const k = 1 - (i + 0.5) / n / 2; // from the camera to halfway
    const p = unlocal(look, -Math.sin(bearing * DEG) * r * k, -Math.cos(bearing * DEG) * r * k);
    if (ctx.isSea(p[0], p[1])) sea++;
  }
  return { bearing, pitch, distance, cameraAt, overSea: ctx.isSea(cameraAt[0], cameraAt[1]), seaShare: sea / n };
}

/** `from: "sea"`: every bearing, kept when the camera stands over the sea; the best sea share, the middle of the longest run of ties. */
function seaBearing(look: LngLat, centreZ: number, pitch: number, ring: ReadonlyArray<[number, number]>, fill: number, ctx: CompileContext): Placement | null {
  const tried: Placement[] = [];
  for (let b = 0; b < 360; b += SEA_BEARING_STEP_DEG) tried.push(place(look, centreZ, b, pitch, ring, fill, ctx));
  const ok = tried.filter((p) => p.overSea);
  if (!ok.length) return null;
  const best = Math.max(...ok.map((p) => p.seaShare));
  const good = tried.map((p) => p.overSea && p.seaShare >= best - 0.05);
  // Longest circular run of good bearings.
  let bestStart = -1, bestLen = 0;
  const n = tried.length;
  for (let s = 0; s < n; s++) {
    if (!good[s] || good[(s - 1 + n) % n]) continue;
    let len = 0;
    while (len < n && good[(s + len) % n]) len++;
    if (len > bestLen) { bestLen = len; bestStart = s; }
  }
  if (bestStart < 0) return tried.find((p, i) => good[i]) ?? null; // every bearing good
  return tried[(bestStart + Math.floor((bestLen - 1) / 2)) % n]!;
}

/**
 * The shortest dolly duration (seconds, to 0.1 s) between two distances at a pitch that keeps the ground flow (the camera's speed over its
 * height above the look-at point, director.md's comfort limit) under `maxGroundFlow` per second. Along the view axis the speed over the
 * distance is d'/d, which with log interpolation and easeInOut peaks at 3 |ln(d1/d0)| / T; the height is d cos(pitch).
 */
export function dollyDuration(d0: number, d1: number, maxGroundFlow: number, pitchDeg: number): number {
  return Math.ceil(((EASE_IN_OUT_PEAK * Math.abs(Math.log(d1 / d0))) / (maxGroundFlow * Math.cos(pitchDeg * DEG))) * 10) / 10;
}

export function compilePlan(plan: DirectorPlan, ctx: CompileContext): CompileResult {
  const diagnostics: PlanDiagnostic[] = [];
  const shots: Shot[] = [];
  const reports: BeatReport[] = [];
  const maxGroundFlow = plan.defaults?.max_ground_flow ?? DEFAULT_MAX_GROUND_FLOW;
  const bearings = new Map<string, number>(); // subject + side -> bearing
  let prev: { subject: string; look: LngLat; bearing: number; pitch: number; distance: number } | null = null;
  if (!plan.beats.length) diagnostics.push({ severity: "error", layer: "plan", beat: null, message: "the plan has no beats" });
  plan.beats.forEach((beat, i) => {
    const subject = plan.subjects[beat.subject];
    if (!subject) {
      diagnostics.push({ severity: "error", layer: "subject", beat: i, message: `unknown subject "${beat.subject}" (the plan names ${Object.keys(plan.subjects).join(", ") || "none"})` });
      return;
    }
    if (subject.footprint.length < 3) {
      diagnostics.push({ severity: "error", layer: "subject", beat: i, message: `subject "${beat.subject}" needs a footprint of at least 3 points` });
      return;
    }
    if (!(beat.framing.fill > 0)) {
      diagnostics.push({ severity: "error", layer: "framing", beat: i, message: "fill must be positive" });
      return;
    }
    const ring = densify(subject.footprint);
    const [lng, lat] = subject.look_at ?? centroid(subject.footprint);
    const look = { lng: +lng.toFixed(6), lat: +lat.toFixed(6) };
    const centreZ = ctx.ground(look.lng, look.lat) ?? 0;
    let pitch = beat.framing.pitch_deg ?? plan.defaults?.pitch_deg ?? DEFAULT_PITCH_DEG;
    const from = beat.framing.from ?? plan.defaults?.from ?? "sea";
    let p: Placement | null;
    if (beat.motion.type === "dolly") {
      if (!prev || prev.subject !== beat.subject) {
        diagnostics.push({ severity: "error", layer: "motion", beat: i, message: "a dolly continues the beat before it on the same subject (v0)" });
        return;
      }
      pitch = prev.pitch;
      p = place(look, centreZ, prev.bearing, pitch, ring, beat.framing.fill, ctx);
    } else {
      const sideKey = `${beat.subject} ${JSON.stringify(from)}`;
      const known = bearings.get(sideKey);
      if (known !== undefined) p = place(look, centreZ, known, pitch, ring, beat.framing.fill, ctx);
      else if (from === "sea") p = seaBearing(look, centreZ, pitch, ring, beat.framing.fill, ctx);
      else p = place(look, centreZ, from.bearing_deg, pitch, ring, beat.framing.fill, ctx);
      if (!p) {
        diagnostics.push({ severity: "error", layer: "framing", beat: i, message: `no bearing puts the camera over the sea at fill ${beat.framing.fill} and pitch ${pitch} (try a larger fill or another side)` });
        return;
      }
      bearings.set(sideKey, p.bearing);
    }
    if (!p.overSea && from === "sea") {
      diagnostics.push({ severity: "warning", layer: "framing", beat: i, message: `the camera ends over land (${p.cameraAt[0].toFixed(5)}, ${p.cameraAt[1].toFixed(5)}), not the sea` });
    }
    const range = Math.round(p.distance);
    let duration = beat.timing?.duration_s;
    if (beat.motion.type === "dolly") {
      const planned = dollyDuration(prev!.distance, range, maxGroundFlow, pitch);
      if (duration !== undefined && duration < planned) {
        diagnostics.push({ severity: "warning", layer: "timing", beat: i, message: `duration ${duration} s is faster than the ground-flow limit allows (${planned} s); ${planned} s used` });
      }
      duration = Math.max(duration ?? 0, planned);
      if (duration === 0) {
        diagnostics.push({ severity: "warning", layer: "motion", beat: i, message: "the dolly does not move (same framing as the beat before); dropped" });
        return;
      }
      shots.push({ type: "dolly", subject: beat.subject, intent: beat.purpose, look_at: look, to: { range_m: range }, duration_s: duration, easing: "easeInOut" } as Shot);
    } else {
      if (!(duration !== undefined && duration > 0)) {
        diagnostics.push({ severity: "error", layer: "timing", beat: i, message: "a hold needs timing.duration_s" });
        return;
      }
      shots.push({ type: "hold", subject: beat.subject, intent: beat.purpose, look_at: look, camera: { bearing: p.bearing, pitch, range_m: range }, duration_s: duration, easing: "linear" } as Shot);
    }
    reports.push({
      beat: i, motion: beat.motion.type, look_at: [look.lng, look.lat], bearing: p.bearing, pitch, range_m: range,
      height_m: Math.round(range * Math.cos(pitch * DEG)), camera_at: [+p.cameraAt[0].toFixed(5), +p.cameraAt[1].toFixed(5)],
      camera_over_sea: p.overSea, sea_share: +p.seaShare.toFixed(2), fill: beat.framing.fill, duration_s: duration,
    });
    prev = { subject: beat.subject, look, bearing: p.bearing, pitch, distance: range };
  });
  return { shots, reports, diagnostics };
}

/** The compiled shots as a shot script (the JSON the player and the linter read). */
export function shotScriptOf(plan: DirectorPlan, result: CompileResult, source: string): Record<string, unknown> {
  return {
    _note: `Compiled from the director plan ${source} (E044, demo/src/director-plan.ts): edit the plan, not this file. ${plan.intent ?? ""}`.trim(),
    _plan: source,
    shots: result.shots,
  };
}

/** The zoom MapLibre shows a compiled hold at (for the linter's --start). */
export function zoomOfRange(range: number, heightPx: number, lat: number): number {
  return zoomForDistance(range, heightPx, lat);
}
