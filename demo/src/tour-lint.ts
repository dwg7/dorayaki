/**
 * E044: the tour linter's frame checks (documents/director.md, Translation step 1), before a tour plays. No DOM, no map.
 *
 * Every `dt` seconds of the player's own timeline the camera is placed as MapLibre places it (`cameraModel`, the same model the tile
 * selection uses) and checked:
 *
 * - **clearance**: the camera's height above the ground under it. The ground is the caller's `ground(lng, lat, zoom)`, which the linter
 *   builds with the demo's `groundOf` (ground.ts, D32) at the frame's zoom. Unknown ground is not safe ground: a frame whose ground is
 *   unknown is reported, never passed.
 * - **data edge**: whether the point the camera looks at has data, and the share of the land the frame shows that has data (rays
 *   through a grid of screen points, cast onto the look-at point's height, cut at `maxDistance`). The sea is not missing data (there are
 *   no splats on water): with `isSea`, sea points are left out and counted apart.
 *
 * The tile demand (deadlines, late tiles) is the other half of the linter, in scripts/measure-tour-demand.ts (E028).
 */
import { cameraModel, type View } from "./camera.js";
import { mapViewOf, sampleTimeline, type Timeline } from "./shot-player.js";

export interface LintOptions {
  width: number;
  height: number;
  /** Seconds between checked frames (default 0.1, as director.md asks). */
  dt?: number;
  /** The ground at a point as the map would have it at `zoom` (null: unknown). */
  ground: (lng: number, lat: number, zoom: number) => number | null;
  /** Whether the tileset has data at a point. */
  hasData: (lng: number, lat: number) => boolean;
  /**
   * Whether a point is sea (or other water at sea level). Dorayaki has no splats on water, so the sea is not missing data: the data edge
   * counts land only. Without it every point is land.
   */
  isSea?: (lng: number, lat: number) => boolean;
  /** Below this the demo's clearance (`?clearance=`, 15 m) lowers the pitch while playing, changing the shot: a warning. */
  minClearance?: number;
  /** Ground farther than this is not counted in the data share (default 20 km, as `visibleBounds`). */
  maxDistance?: number;
  /** A frame with less than this share of its ground on data is a warning (default 0.5). */
  minDataShare?: number;
}

export interface FrameCheck {
  t: number;
  shot: number;
  /** The look-at point. */
  lng: number;
  lat: number;
  zoom: number;
  /** Camera height above the ground under it (metres); null when that ground is unknown. */
  clearance: number | null;
  /** Camera height above sea level. */
  altitude: number;
  /** The look-at point has data, or is sea. */
  lookAtHasData: boolean;
  lookAtSea: boolean;
  /** Share of the frame's land (grid rays within `maxDistance`, sea left out) that has data; 1 when no ray meets land. */
  dataShare: number;
  /** Share of the frame's ground that is sea. */
  seaShare: number;
}

export type Severity = "error" | "warning";
export interface Diagnostic {
  severity: Severity;
  check: "clearance" | "ground-unknown" | "look-at-no-data" | "data-share";
  shot: number;
  /** The look-at point of the run's first frame. */
  at: [number, number];
  /** First and last second of the run of frames it concerns, and its worst value. */
  from: number;
  to: number;
  worst: number;
  message: string;
}

export interface ShotSummary { shot: number; frames: number; minClearance: number | null; minDataShare: number; lookAtNoData: number; lookAtSea: number; groundUnknown: number }

export interface LintResult { frames: FrameCheck[]; shots: ShotSummary[]; diagnostics: Diagnostic[] }

const GRID_X = 9, GRID_Y = 7;

function inverseMercator(X: number, Y: number): [number, number] {
  return [X * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * Y))) * 180) / Math.PI];
}

/** The checks of one frame. */
export function checkFrame(view: View, o: LintOptions): Omit<FrameCheck, "t" | "shot" | "lng" | "lat"> {
  const c = cameraModel(view);
  const [camLng, camLat] = inverseMercator(c.mx + c.position[0] / c.K, c.my - c.position[1] / c.K);
  const g = o.ground(camLng, camLat, view.zoom);
  const lookAtSea = (o.isSea ?? (() => false))(view.lng, view.lat);
  const maxDistance = o.maxDistance ?? 20000;
  const isSea = o.isSea ?? (() => false);
  let seen = 0, land = 0, onData = 0;
  for (let i = 0; i < GRID_X; i++) {
    for (let j = 0; j < GRID_Y; j++) {
      const sx = ((i + 0.5) / GRID_X) * view.width, sy = ((j + 0.5) / GRID_Y) * view.height;
      const kx = (sx - view.width / 2) / c.pxPerUnit, ky = -(sy - view.height / 2) / c.pxPerUnit;
      const dir = [c.f[0] + kx * c.right[0] + ky * c.up[0], c.f[1] + kx * c.right[1] + ky * c.up[1], c.f[2] + kx * c.right[2] + ky * c.up[2]] as const;
      if (dir[2] >= 0) continue;
      const s = (view.centreZ - c.position[2]) / dir[2];
      const e = c.position[0] + s * dir[0], n = c.position[1] + s * dir[1];
      if (Math.hypot(e - c.position[0], n - c.position[1]) > maxDistance) continue;
      seen++;
      const [lng, lat] = inverseMercator(c.mx + e / c.K, c.my - n / c.K);
      if (isSea(lng, lat)) continue;
      land++;
      if (o.hasData(lng, lat)) onData++;
    }
  }
  return {
    zoom: view.zoom,
    clearance: g === null ? null : c.position[2] - g,
    altitude: c.position[2],
    lookAtHasData: lookAtSea || o.hasData(view.lng, view.lat),
    lookAtSea,
    dataShare: land === 0 ? 1 : onData / land,
    seaShare: seen === 0 ? 0 : (seen - land) / seen,
  };
}

/** Check every `dt` seconds of a timeline. The look-at height is the timeline's (D18: the player sets it from the ground). */
export function lintTimeline(timeline: Timeline, o: LintOptions): LintResult {
  const dt = o.dt ?? 0.1;
  const frames: FrameCheck[] = [];
  for (let t = 0; t <= timeline.duration + 1e-9; t += dt) {
    const { camera, index } = sampleTimeline(timeline, t);
    const v = mapViewOf(camera, o.height);
    const view: View = { lng: v.center[0], lat: v.center[1], zoom: v.zoom, bearing: v.bearing, pitch: v.pitch, width: o.width, height: o.height, centreZ: v.elevation ?? 0 };
    frames.push({ t: +t.toFixed(3), shot: index, lng: +view.lng.toFixed(5), lat: +view.lat.toFixed(5), ...checkFrame(view, o) });
  }
  return { frames, shots: summarize(frames), diagnostics: diagnose(frames, o) };
}

function summarize(frames: readonly FrameCheck[]): ShotSummary[] {
  const by = new Map<number, FrameCheck[]>();
  for (const f of frames) by.set(f.shot, [...(by.get(f.shot) ?? []), f]);
  return [...by.entries()].map(([shot, fs]) => {
    const known = fs.map((f) => f.clearance).filter((x): x is number => x !== null);
    return {
      shot, frames: fs.length,
      minClearance: known.length ? Math.min(...known) : null,
      minDataShare: Math.min(...fs.map((f) => f.dataShare)),
      lookAtNoData: fs.filter((f) => !f.lookAtHasData).length,
      lookAtSea: fs.filter((f) => f.lookAtSea).length,
      groundUnknown: fs.filter((f) => f.clearance === null).length,
    };
  });
}

/** Runs of frames failing a check, one diagnostic per run and shot. */
function diagnose(frames: readonly FrameCheck[], o: LintOptions): Diagnostic[] {
  const min = o.minClearance ?? 15;
  const share = o.minDataShare ?? 0.5;
  const rules: Array<{ check: Diagnostic["check"]; test: (f: FrameCheck) => { severity: Severity; value: number } | null; worse: (a: number, b: number) => number; message: (worst: number) => string }> = [
    {
      check: "clearance",
      test: (f) => (f.clearance === null ? null : f.clearance < 0 ? { severity: "error", value: f.clearance } : f.clearance < min ? { severity: "warning", value: f.clearance } : null),
      worse: Math.min,
      message: (w) => (w < 0 ? `camera ${(-w).toFixed(1)} m below the ground` : `camera ${w.toFixed(1)} m above the ground (under ${min} m: the demo lowers the pitch while playing)`),
    },
    { check: "ground-unknown", test: (f) => (f.clearance === null ? { severity: "warning", value: 0 } : null), worse: Math.min, message: () => "ground under the camera unknown (not safe)" },
    { check: "look-at-no-data", test: (f) => (f.lookAtHasData ? null : { severity: "error", value: 0 }), worse: Math.min, message: () => "the camera looks at land without data" },
    { check: "data-share", test: (f) => (f.dataShare < share ? { severity: "warning", value: f.dataShare } : null), worse: Math.min, message: (w) => `only ${(w * 100).toFixed(0)} % of the land in the frame has data` },
  ];
  const out: Diagnostic[] = [];
  for (const r of rules) {
    let run: Diagnostic | null = null;
    for (const f of frames) {
      const hit = r.test(f);
      if (hit && run && run.shot === f.shot) {
        run.to = f.t; run.worst = r.worse(run.worst, hit.value);
        if (hit.severity === "error") run.severity = "error";
        continue;
      }
      if (run) { run.message = r.message(run.worst); out.push(run); run = null; }
      if (hit) run = { severity: hit.severity, check: r.check, shot: f.shot, at: [f.lng, f.lat], from: f.t, to: f.t, worst: hit.value, message: "" };
    }
    if (run) { run.message = r.message(run.worst); out.push(run); }
  }
  return out.sort((a, b) => a.from - b.from);
}
