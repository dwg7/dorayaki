/**
 * The facade (documents/camera-api.md, step 1): a director plan or a shot script, and what the caller knows about the world, become a
 * tour: a camera as a function of time, with checks before it plays. Nothing about the world is required to be known; a check that
 * cannot be made is listed in `notChecked`, never counted as passed. No DOM, no map (play it with `playShots(map, tour.script)`).
 */
import { compilePlan, type BeatReport, type DirectorPlan, type PlanDiagnostic } from "./director-plan.js";
import { flightStats, sampleFlight, type FlightStats } from "./flight-log.js";
import { revisePlan, type Revision, type RevisionResult } from "./plan-revise.js";
import { buildTimeline, cameraOfMapView, parseShotScript, sampleTimeline, type CameraState, type Shot, type ShotScript, type Timeline } from "./shot-player.js";
import { lintTimeline, type Diagnostic, type LintResult } from "./tour-lint.js";
import { zoomForDistance } from "./camera.js";

/** What the caller knows about the world; every part is optional. */
export interface World {
  /** Metres above sea level; null where unknown. Without it the look-at heights are not set and clearance is not checked. */
  ground?: (lng: number, lat: number) => number | null;
  /** Without it every point is land: a plan asking for a view from the sea does not compile. */
  isSea?: (lng: number, lat: number) => boolean;
  /** The top of what stands within `radiusM` of a point (a plan's standing subjects). */
  top?: (lng: number, lat: number, radiusM: number) => number | null;
  /** Whether there is data to show at a point. Without it the data edge is not checked. */
  hasData?: (lng: number, lat: number) => boolean;
}

export interface Viewport { width: number; height: number }

export interface Limits {
  /** The camera's turning, degrees per second (director.md's comfort limit). */
  maxBearingRateDps: number;
}
export const DEFAULT_LIMITS: Limits = { maxBearingRateDps: 15 };

export interface Tour {
  script: ShotScript;
  timeline: Timeline;
  /** Seconds. */
  duration: number;
  /** The camera at second `t` (a function of time only: seeking is sampling), and the shot it is in. */
  sample(t: number): { camera: CameraState; index: number };
  /** From a plan: what each beat became, in metres and seconds. Empty for a shot script. */
  reports: BeatReport[];
  /** From a plan: the compiler's warnings (errors throw `TourError`). */
  diagnostics: PlanDiagnostic[];
  check(limits?: Limits): CheckResult;
}

export interface CheckResult {
  flight: FlightStats;
  /** Shots turning faster than the limit. */
  turning: Array<{ shot: number; bearingRateDps: number }>;
  /** Clearance and data edge, when the ground is known; null otherwise. */
  lint: LintResult | null;
  diagnostics: Diagnostic[];
  notChecked: Array<"clearance" | "data-edge">;
}

export class TourError extends Error {
  constructor(readonly diagnostics: PlanDiagnostic[]) {
    super(diagnostics.map((d) => `${d.layer}${d.beat === null ? "" : `, beat ${d.beat + 1}`}: ${d.message}`).join("; "));
  }
}

export interface TourOptions {
  viewport: Viewport;
  world?: World;
  /** The camera the first shot starts from (what it does not state is kept from here). Default: a view of the first shot's place. */
  start?: CameraState;
}

const isPlan = (input: unknown): input is DirectorPlan => typeof input === "object" && input !== null && "beats" in input;

function defaultStart(shots: readonly Shot[], reports: readonly BeatReport[], height: number): CameraState {
  const r = reports[0];
  if (r) return cameraOfMapView({ lng: r.look_at[0], lat: r.look_at[1], zoom: zoomForDistance(r.range_m, height, r.look_at[1]), bearing: r.bearing, pitch: r.pitch }, height);
  const s = shots[0];
  const at = s === undefined ? { lng: 0, lat: 0 } : s.type === "track" ? { lng: s.path[0]![0], lat: s.path[0]![1] } : s.type === "traverse" ? s.from_look_at ?? s.to_look_at : s.type === "eye" ? s.from ?? s.to : s.look_at;
  return cameraOfMapView({ lng: at.lng, lat: at.lat, zoom: 15, bearing: 0, pitch: 60 }, height);
}

/** A director plan (`beats`) or a shot script (`shots`), compiled. */
export function compileTour(input: DirectorPlan | { shots: unknown[] }, o: TourOptions): Tour {
  const world = o.world ?? {};
  let reports: BeatReport[] = [], diagnostics: PlanDiagnostic[] = [], json: unknown = input;
  if (isPlan(input)) {
    const result = compilePlan(input, {
      width: o.viewport.width, height: o.viewport.height,
      ground: world.ground ?? (() => null), isSea: world.isSea ?? (() => false), ...(world.top ? { top: world.top } : {}),
    });
    const errors = result.diagnostics.filter((d) => d.severity === "error");
    if (errors.length) throw new TourError(errors);
    ({ reports, diagnostics } = result);
    json = { shots: result.shots };
  }
  const script = parseShotScript(json);
  // An orbit's and a travel's seconds come from their planned flight, known once the script is read.
  reports = reports.map((r, k) => (r.duration_s === null ? { ...r, duration_s: +script.shots[k]!.duration_s.toFixed(1) } : r));
  const timeline = buildTimeline(script.shots, o.start ?? defaultStart(script.shots, reports, o.viewport.height), o.viewport.height, world.ground);
  return {
    script, timeline, duration: timeline.duration, reports, diagnostics,
    sample: (t) => sampleTimeline(timeline, t),
    check(limits = DEFAULT_LIMITS) {
      const flight = flightStats(sampleFlight(timeline, 0.1));
      const turning = flight.shots.filter((s) => s.shot >= 0 && s.maxBearingRate > limits.maxBearingRateDps).map((s) => ({ shot: s.shot, bearingRateDps: s.maxBearingRate }));
      const notChecked: CheckResult["notChecked"] = [];
      let lint: LintResult | null = null;
      const ground = world.ground;
      if (ground) lint = lintTimeline(timeline, { width: o.viewport.width, height: o.viewport.height, ground, hasData: world.hasData ?? (() => true), ...(world.isSea ? { isSea: world.isSea } : {}) });
      else notChecked.push("clearance");
      if (!ground || !world.hasData) notChecked.push("data-edge");
      return { flight, turning, lint, diagnostics: lint?.diagnostics ?? [], notChecked };
    },
  };
}

/** Revisions in words on a plan, relative to what its tour does now; compile the result again to see it. */
export function reviseTour(plan: DirectorPlan, revisions: readonly Revision[], tour: Pick<Tour, "reports">): RevisionResult {
  return revisePlan(plan, revisions, tour.reports);
}
