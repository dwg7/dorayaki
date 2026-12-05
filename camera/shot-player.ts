/**
 * Shot player, step 1 of documents/demo.md: a hand-written shot script (pure JSON data) played as a camera
 * on the map, interruptible by any manual input. The pure part (reading the script, turning shots into a timeline,
 * easing, sampling) has no DOM or WebGL and is tested in test/shot-player.test.ts; `playShots` at the end drives a map
 * with requestAnimationFrame and `jumpTo` every frame.
 *
 * The camera is the MapLibre approximation, not FreeCameraOptions: the map centre is the look-at point, and the camera
 * stands `distance` metres from it, `pitch` degrees from straight down, on the side opposite `bearing`. The camera
 * path and the look-at path are kept apart: each shot moves the look-at point and the camera's place relative to it
 * separately. Conversions between metres and zoom use camera.ts (`distanceForZoom`, `zoomForDistance`); assumptions:
 *
 * - `alt_m` is the camera's height above the look-at point (distance x cos pitch). With terrain, MapLibre puts the
 *   look-at point on the ground, so this is the height above the ground at the subject, not above the ground under
 *   the camera (camera-clearance.ts watches that one).
 * - `radius_m` is the horizontal stand-off (distance x sin pitch); `range_m` is the straight distance to the look-at point.
 * - With terrain, MapLibre keeps the look-at point on the ground under it every frame (`centerClampedToGround`), so a
 *   look-at point that travels over hills and the harbour lifted and dropped the whole camera with every bump (hfu,
 *   2026-11-26: "it wobbles in height as if it followed the terrain"). While playing, the player sets the look-at
 *   point's height itself: the ground at the start and at the end of each shot, interpolated with the shot's easing
 *   in between, and gives it to `jumpTo` as `elevation`; the map's own clamping is switched off and restored at the end.
 * - `track` follows a polyline `path` of `[lng, lat, alt?]` points (GeoJSON coordinates): the look-at point runs along it at an even
 *   arc-length rate, `lead_m` ahead of the point the camera stands beside; the camera stands `offset_m` to the side (positive: right
 *   of the direction of travel) and `alt_m` above the path there. The side is taken from the path's direction smoothed over
 *   `TRACK_TANGENT_HALF_WIDTH_M` either way, so sparse vertices do not swing the camera. Heights: the path's `alt` when every point
 *   has one (metres above sea level), else the ground at its vertices, else 0; the look-at point gets that height as `elevation`
 *   when the player owns the height.
 * - Without terrain, a caller can still own the height: `PlayOptions.groundAt` (for example from the data's own heights) makes
 *   the player set `elevation` as with terrain.
 * - `eye` (E059) states the camera by where it stands instead (see `EyeShot`).
 * - A shot that does not give a quantity keeps the one the camera already has (the end of the previous shot, or the
 *   map's view when playing starts). A shot whose look-at point differs from where the camera is pointed starts with a
 *   cut, except `traverse`, which travels.
 */
import { distanceForZoom, FOV, zoomForDistance } from "./camera.js";
import { arcAt, DEFAULT_TRACK_MOTION, roundCorners, speedProfile, type TrackMotion } from "./track-motion.js";

export interface LngLat { lng: number; lat: number }

/** A camera as the player moves it: the look-at point and the camera's place relative to it. */
export interface CameraState {
  lng: number;
  lat: number;
  /** Metres from the camera to the look-at point. */
  distance: number;
  /** Degrees from straight down. */
  pitch: number;
  /** Degrees clockwise from north. */
  bearing: number;
  /** Height of the look-at point above sea level, metres, when the player sets it (terrain on); absent: the map's own. */
  elevation?: number;
}

export type Easing = "linear" | "easeIn" | "easeOut" | "easeInOut";
const EASINGS: Readonly<Record<Easing, (u: number) => number>> = {
  linear: (u) => u,
  easeIn: (u) => u * u * u,
  easeOut: (u) => 1 - (1 - u) ** 3,
  easeInOut: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
};
/** The easing on shot progress u in [0, 1] (clamped). */
export function ease(easing: Easing, u: number): number {
  return EASINGS[easing](Math.min(1, Math.max(0, u)));
}

/** How a shot states where the camera stands; any subset (see the file comment for the meaning of each). */
export interface CameraSpec { zoom?: number; pitch?: number; bearing?: number; alt_m?: number; radius_m?: number; range_m?: number }

interface ShotBase { duration_s: number; easing: Easing }
export interface HoldShot extends ShotBase { type: "hold"; look_at: LngLat; camera: CameraSpec }
export interface CraneShot extends ShotBase { type: "crane"; look_at: LngLat; from: { alt_m?: number }; to: { alt_m: number } }
export interface TraverseShot extends ShotBase { type: "traverse"; from_look_at?: LngLat; to_look_at: LngLat; camera: CameraSpec }
export interface OrbitShot extends ShotBase { type: "orbit"; look_at: LngLat; camera: CameraSpec; sweep_deg: number }
export interface DollyShot extends ShotBase { type: "dolly"; look_at: LngLat; to: { range_m: number } }
/** A path point: longitude, latitude, and optionally the height in metres above sea level. */
export type PathPoint = [number, number] | [number, number, number];
export interface TrackShot extends ShotBase {
  type: "track"; path: PathPoint[]; offset_m: number; alt_m: number; lead_m: number;
  /** E046: the lead at the end of the track (default `lead_m`): the look-ahead changes linearly along it, so a track can join two orbits of different radii. */
  lead_end_m?: number;
  /**
   * E031 (proposed): `motion` rounds the path's corners and plans the speed along it (track-motion.ts); the shot's duration then comes
   * from the plan and `timing` maps seconds to the arc length the camera's base point has travelled.
   */
  motion?: TrackMotion;
  timing?: { t: number[]; s: number[] };
  /**
   * E057 (proposed): the look-at point takes the height of the camera's base, not of the path under itself, so the camera looks down by
   * the same angle while it climbs and sinks along a path whose heights follow the ground.
   */
  level_gaze?: boolean;
  /**
   * E058 (proposed): framing that changes along the track, one value per path point, taken where the camera's base is: `leads_m`, how far
   * ahead the look-at point runs (in place of `lead_m` and `lead_end_m`; it may not shrink as fast as the path runs, the gaze only goes
   * forward), and `drops_m`, the camera's height above the look-at point, whose height the path under it then does not give.
   */
  leads_m?: number[];
  drops_m?: number[];
  /** E031 (proposed): a point of interest the camera keeps looking at while it flies along the path (else the path `lead_m` ahead). */
  look_at?: LngLat & { alt?: number };
  /**
   * E032 (proposed): with `look_at`, the steepest view allowed (degrees from straight down; default `TRACK_LOOK_MAX_PITCH_DEG`). The
   * camera turns toward the point; a point nearer than this pitch allows is the map's centre, a farther one is kept in the upper part of
   * the frame (`frame_place`, default `TRACK_LOOK_FRAME_PLACE`) with the pitch at the limit, the camera rising above `alt_m` when that needs it. A far point
   * then does not lay the view flat (a flat view wants tiles to the horizon, E031 C).
   */
  max_pitch_deg?: number;
  /** E032 (proposed): where a far point of interest is kept, as a fraction of the upper half of the frame (0: centre, 1: top edge). */
  frame_place?: number;
  /**
   * E037 (proposed): points of interest passed on the way. Without `look_at`, the camera turns from the path ahead toward the nearest
   * one as it comes within `pois_far_m` (default 700) and looks straight at it within `pois_near_m` (default 300), smoothly in between,
   * then turns back to the path as it leaves; one track can so visit several places without a cut. `[lng, lat, alt]`: the gaze goes to
   * that height above sea level (a tower's middle, say) instead of the ground.
   */
  pois?: Array<LngLat & { alt?: number; near_m?: number; far_m?: number }>;
  /**
   * E053: `[lng, lat, alt, near_m, far_m]` gives a point its own reach instead of `pois_near_m` and `pois_far_m` (a tower is looked at
   * from farther than a house front). Turned to points of interest, the gaze is never flatter than `POI_MAX_PITCH_DEG` (a point at the
   * camera's height): the look-at height is lowered along it, the camera where it was. Such a point is let go sooner behind (`OWN_REACH_RELEASE`).
   */
  pois_near_m?: number;
  pois_far_m?: number;
}
/** E059: a camera stated by where it stands: its place, its height above sea level, and the way it looks (`pitch` from straight down). */
export interface EyePose { lng: number; lat: number; alt: number; bearing: number; pitch: number }
/**
 * E059 (proposed): the camera moved by its own place instead of a look-at point (a roof's edge, a square seen from a window): from `from`
 * (default: where the camera is) to `to`, the place and height in a straight line with the shot's easing, the bearing the short way round;
 * `rise_m` lifts the way by a parabola, highest in the middle (over a parapet between the two).
 */
export interface EyeShot extends ShotBase { type: "eye"; from?: EyePose; to: EyePose; rise_m?: number }
export type Shot = HoldShot | CraneShot | TraverseShot | OrbitShot | DollyShot | TrackShot | EyeShot;

/** E059: how far along its view the look-at point of an eye camera is put: where it meets the ground's level under the eye, within these. */
export const EYE_LOOK_M: readonly [number, number] = [100, 5000];

/** E059: where a camera stands. */
export function eyeOf(c: CameraState): EyePose {
  const h = c.distance * Math.sin(c.pitch * DEG);
  const lat = c.lat - (h * Math.cos(c.bearing * DEG)) / (EARTH_RADIUS_M * DEG);
  const lng = c.lng - (h * Math.sin(c.bearing * DEG)) / (EARTH_RADIUS_M * DEG * Math.cos(lat * DEG));
  return { lng, lat, alt: (c.elevation ?? 0) + c.distance * Math.cos(c.pitch * DEG), bearing: c.bearing, pitch: c.pitch };
}

/**
 * E059: the camera standing at `eye`, as the player moves cameras: a look-at point on its view, where the view meets the level of the
 * ground under the eye (`ground`, metres above sea level), no nearer than `EYE_LOOK_M[0]`: a nearer one would ask the map for a zoom
 * past what it draws, and the view is the same wherever on it the point is put (it may lie under the ground).
 */
export function cameraAtEye(eye: EyePose, ground = 0): CameraState {
  const p = eye.pitch * DEG;
  const distance = Math.min(EYE_LOOK_M[1], Math.max(EYE_LOOK_M[0], (eye.alt - ground) / Math.max(Math.cos(p), 0.5)));
  const h = distance * Math.sin(p);
  const lat = eye.lat + (h * Math.cos(eye.bearing * DEG)) / (EARTH_RADIUS_M * DEG);
  const lng = eye.lng + (h * Math.sin(eye.bearing * DEG)) / (EARTH_RADIUS_M * DEG * Math.cos(eye.lat * DEG));
  return { lng, lat, distance, pitch: eye.pitch, bearing: eye.bearing, elevation: eye.alt - distance * Math.cos(p) };
}

export interface ShotScript { shots: Shot[]; warnings: string[] }

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/**
 * Reads a shot script (parsed JSON). Throws on anything it cannot play (an unknown type, a missing look-at point, a `track`
 * path of fewer than two points or of no length, heights on some path points only, a duration that is not a positive number, a value that is not a number); keys it does not
 * use (`intent`, `subject`, `_note`, ...) are ignored. `warnings` lists what it plays differently from what the script says.
 */
export function parseShotScript(json: unknown): ShotScript {
  if (!isObject(json) || !Array.isArray(json.shots)) throw new Error("a shot script is an object with a `shots` array");
  const warnings: string[] = [];
  const shots = json.shots.map((raw, i): Shot => {
    const where = `shot ${i + 1}`;
    if (!isObject(raw)) throw new Error(`${where}: not an object`);
    const num = (o: Record<string, unknown>, k: string, required = false): number | undefined => {
      const v = o[k];
      if (v === undefined && !required) return undefined;
      if (!finite(v)) throw new Error(`${where}: ${k} must be a number`);
      return v;
    };
    const point = (k: string, required: boolean): LngLat | undefined => {
      const v = raw[k];
      if (v === undefined && !required) return undefined;
      if (!isObject(v) || !finite(v.lng) || !finite(v.lat)) throw new Error(`${where}: ${k} must be { lng, lat }`);
      return { lng: v.lng, lat: v.lat };
    };
    const spec = (k: string): CameraSpec => {
      const v = raw[k] ?? {};
      if (!isObject(v)) throw new Error(`${where}: ${k} must be an object`);
      const out: CameraSpec = {};
      for (const f of ["zoom", "pitch", "bearing", "alt_m", "radius_m", "range_m"] as const) {
        const x = num(v, f);
        if (x !== undefined) out[f] = x;
      }
      return out;
    };
    // A track with `motion` gets its duration from the plan (E031).
    const planned = raw.type === "track" && raw.motion !== undefined;
    const duration_s = planned ? (num(raw, "duration_s") ?? 1) : num(raw, "duration_s", true)!;
    if (!(duration_s > 0)) throw new Error(`${where}: duration_s must be positive`);
    const easing = (raw.easing ?? "easeInOut") as Easing;
    if (!(easing in EASINGS)) throw new Error(`${where}: easing must be one of ${Object.keys(EASINGS).join(", ")}`);
    const base = { duration_s, easing };
    switch (raw.type) {
      case "hold":
        return { ...base, type: "hold", look_at: point("look_at", true)!, camera: spec("camera") };
      case "crane": {
        const from = spec("from"), to = spec("to");
        if (to.alt_m === undefined) throw new Error(`${where}: crane needs to.alt_m`);
        return { ...base, type: "crane", look_at: point("look_at", true)!, from: from.alt_m !== undefined ? { alt_m: from.alt_m } : {}, to: { alt_m: to.alt_m } };
      }
      case "traverse": {
        const from = point("from_look_at", false);
        return { ...base, type: "traverse", ...(from ? { from_look_at: from } : {}), to_look_at: point("to_look_at", true)!, camera: spec("camera") };
      }
      case "orbit": {
        const camera = spec("camera");
        if (camera.alt_m !== undefined && camera.radius_m !== undefined && camera.pitch !== undefined) {
          const implied = (Math.atan2(camera.radius_m, camera.alt_m) * 180) / Math.PI;
          if (Math.abs(implied - camera.pitch) > 0.5) {
            warnings.push(`${where}: orbit gives alt_m ${camera.alt_m}, radius_m ${camera.radius_m} and pitch ${camera.pitch}; the camera stands at that height and radius, which looks down at ${implied.toFixed(1)} degrees, so pitch is not used`);
          }
        }
        return { ...base, type: "orbit", look_at: point("look_at", true)!, camera, sweep_deg: num(raw, "sweep_deg") ?? 360 };
      }
      case "dolly": {
        const to = spec("to");
        if (to.range_m === undefined || !(to.range_m > 0)) throw new Error(`${where}: dolly needs a positive to.range_m`);
        return { ...base, type: "dolly", look_at: point("look_at", true)!, to: { range_m: to.range_m } };
      }
      case "eye": {
        const pose = (k: "from" | "to", required: boolean): EyePose | undefined => {
          const v = raw[k];
          if (v === undefined && !required) return undefined;
          if (!isObject(v) || !finite(v.lng) || !finite(v.lat) || !finite(v.alt) || !finite(v.bearing) || !finite(v.pitch)) throw new Error(`${where}: ${k} must be { lng, lat, alt, bearing, pitch }`);
          if (!(v.pitch >= 0 && v.pitch <= 85)) throw new Error(`${where}: ${k}.pitch must be between 0 and 85`);
          return { lng: v.lng, lat: v.lat, alt: v.alt, bearing: v.bearing, pitch: v.pitch };
        };
        const from = pose("from", false), rise_m = num(raw, "rise_m");
        if (rise_m !== undefined && !(rise_m >= 0)) throw new Error(`${where}: rise_m must not be negative`);
        return { ...base, type: "eye", ...(from ? { from } : {}), to: pose("to", true)!, ...(rise_m !== undefined ? { rise_m } : {}) };
      }
      case "track": {
        const path = raw.path;
        if (!Array.isArray(path) || path.length < 2) throw new Error(`${where}: track needs a path of at least two [lng, lat, alt?] points`);
        const points = path.map((q: unknown, k): PathPoint => {
          if (!Array.isArray(q) || (q.length !== 2 && q.length !== 3) || !q.every(finite)) throw new Error(`${where}: path point ${k + 1} must be [lng, lat] or [lng, lat, alt]`);
          return q.length === 3 ? [q[0] as number, q[1] as number, q[2] as number] : [q[0] as number, q[1] as number];
        });
        const withAlt = points.filter((q) => q.length === 3).length;
        if (withAlt !== 0 && withAlt !== points.length) throw new Error(`${where}: either every path point has a height or none has`);
        if (!(localPath(points).length > 0)) throw new Error(`${where}: the path has no length`);
        const alt_m = num(raw, "alt_m", true)!;
        if (!(alt_m > 0)) throw new Error(`${where}: alt_m must be positive`);
        const lead_m = num(raw, "lead_m") ?? 0;
        if (lead_m < 0) throw new Error(`${where}: lead_m must not be negative`);
        const shot: TrackShot = { ...base, type: "track", path: points, offset_m: num(raw, "offset_m") ?? 0, alt_m, lead_m };
        if (raw.level_gaze !== undefined) {
          if (typeof raw.level_gaze !== "boolean") throw new Error(`${where}: level_gaze must be true or false`);
          shot.level_gaze = raw.level_gaze;
        }
        const lead_end_m = num(raw, "lead_end_m");
        if (lead_end_m !== undefined) {
          if (lead_end_m < 0) throw new Error(`${where}: lead_end_m must not be negative`);
          shot.lead_end_m = lead_end_m;
        }
        // E058: values per path point.
        const perPoint = (k: "leads_m" | "drops_m"): number[] | undefined => {
          const v = raw[k];
          if (v === undefined) return undefined;
          if (!(Array.isArray(v) && v.length === points.length && v.every((x) => finite(x) && x >= 0))) throw new Error(`${where}: ${k} must give a number of 0 or more for each path point`);
          return v as number[];
        };
        const leads = perPoint("leads_m"), drops = perPoint("drops_m");
        if (leads) shot.leads_m = leads;
        if (drops) shot.drops_m = drops;
        /** E058: with `leads_m`, the lead where the camera's base comes to rest (its look-at point at the path's end) is `lead_end_m`. */
        const endLead = (): void => {
          if (!shot.leads_m) return;
          const lp = localPath(shot.path), v = shot.leads_m;
          for (let i = 1; i < v.length; i++) if (v[i - 1]! - v[i]! > lp.arc[i]! - lp.arc[i - 1]! + 1e-6) throw new Error(`${where}: leads_m shrinks faster than the path runs at point ${i + 1}: the gaze would go back`);
          let lo = 0, hi = lp.length;
          for (let k = 0; k < 60; k++) { const mid = (lo + hi) / 2; if (mid + alongPath(lp, v, mid).v < lp.length) lo = mid; else hi = mid; }
          shot.lead_m = v[0]!;
          shot.lead_end_m = lp.length - (lo + hi) / 2;
        };
        if (raw.motion === undefined) endLead();
        const poi = point("look_at", false);
        if (poi) {
          // E046: `look_at.alt`, the point's height above sea level, when the script gives it (a compiled plan does, so the heights of the
          // shots either side of a joint come from one source); else the ground there.
          const alt = (raw.look_at as Record<string, unknown>).alt;
          if (alt !== undefined && !finite(alt)) throw new Error(`${where}: look_at.alt must be a number`);
          shot.look_at = alt === undefined ? poi : { ...poi, alt };
        }
        if (raw.pois !== undefined) {
          if (!Array.isArray(raw.pois) || !raw.pois.every((q) => Array.isArray(q) && (q.length === 2 || q.length === 3 || (q.length === 5 && (q[4] as number) > (q[3] as number) && (q[3] as number) >= 0)) && q.every(finite))) throw new Error(`${where}: pois must be [lng, lat], [lng, lat, alt] or [lng, lat, alt, near_m, far_m] (far_m larger) points`);
          if (poi) warnings.push(`${where}: pois are not used with look_at`);
          shot.pois = (raw.pois as number[][]).map(([lng, lat, alt, near_m, far_m]) => ({ lng: lng!, lat: lat!, ...(alt !== undefined ? { alt } : {}), ...(far_m !== undefined ? { near_m: near_m!, far_m } : {}) }));
          shot.pois_near_m = num(raw, "pois_near_m") ?? 300;
          shot.pois_far_m = num(raw, "pois_far_m") ?? 700;
          if (!(shot.pois_far_m > shot.pois_near_m && shot.pois_near_m >= 0)) throw new Error(`${where}: pois_far_m must be larger than pois_near_m`);
        }
        const maxPitch = num(raw, "max_pitch_deg");
        if (maxPitch !== undefined) {
          if (!(maxPitch > 0 && maxPitch < 90)) throw new Error(`${where}: max_pitch_deg must be between 0 and 90`);
          if (!poi) warnings.push(`${where}: max_pitch_deg is used with look_at only`);
          shot.max_pitch_deg = maxPitch;
        }
        const place = num(raw, "frame_place");
        if (place !== undefined) {
          if (!(place >= 0 && place <= 1)) throw new Error(`${where}: frame_place must be between 0 and 1`);
          if (!poi) warnings.push(`${where}: frame_place is used with look_at only`);
          shot.frame_place = place;
        }
        if (raw.motion !== undefined) {
          const m = raw.motion;
          if (!isObject(m)) throw new Error(`${where}: motion must be an object`);
          const motion: TrackMotion = {
            cruise: num(m, "cruise_mps") ?? DEFAULT_TRACK_MOTION.cruise, lateralAccel: num(m, "lateral_accel_mps2") ?? DEFAULT_TRACK_MOTION.lateralAccel,
            accel: num(m, "accel_mps2") ?? DEFAULT_TRACK_MOTION.accel, headingRate: num(m, "heading_dps") ?? DEFAULT_TRACK_MOTION.headingRate,
            radius: num(m, "round_m") ?? DEFAULT_TRACK_MOTION.radius, timeScale: num(m, "time_scale") ?? DEFAULT_TRACK_MOTION.timeScale,
          };
          if (!(motion.cruise > 0 && motion.lateralAccel > 0 && motion.accel > 0 && motion.headingRate > 0 && motion.radius >= 0 && motion.timeScale > 0)) throw new Error(`${where}: motion limits must be positive`);
          // Round the corners in local metres (heights carried along), then plan the speed of the base point over [0, length - lead].
          const lp = localPath(points);
          const r = roundCorners(lp.xy, points.map((q) => q[2] ?? 0), motion.radius);
          // `speeds_mps` (optional): a speed limit at each path point, carried through the rounding like the heights.
          const speeds = raw.speeds_mps;
          if (speeds !== undefined && !(Array.isArray(speeds) && speeds.length === points.length && speeds.every((v) => finite(v) && v > 0))) throw new Error(`${where}: speeds_mps must give a positive speed for each path point`);
          const caps = speeds === undefined ? undefined : roundCorners(lp.xy, speeds as number[], motion.radius).extra;
          shot.path = r.xy.map(([x, y], i): PathPoint => (withAlt ? [lp.lng0 + x / lp.kx, lp.lat0 + y / lp.ky, r.extra[i]!] : [lp.lng0 + x / lp.kx, lp.lat0 + y / lp.ky]));
          if (shot.leads_m) shot.leads_m = roundCorners(lp.xy, shot.leads_m, motion.radius).extra;
          if (shot.drops_m) shot.drops_m = roundCorners(lp.xy, shot.drops_m, motion.radius).extra;
          endLead();
          const rounded = localPath(shot.path);
          const timing = speedProfile(rounded.xy, 0, Math.max(0, rounded.length - Math.min(shot.lead_end_m ?? shot.lead_m, rounded.length)), motion, 2, 25, caps);
          shot.motion = motion;
          shot.timing = timing;
          // The planned flight's seconds, shown `timeScale` times faster (the shape of the motion is kept).
          shot.duration_s = Math.max(0.1, timing.t[timing.t.length - 1]! / motion.timeScale);
          if (raw.duration_s !== undefined) warnings.push(`${where}: track with motion takes ${shot.duration_s.toFixed(1)} s from its plan; duration_s is not used`);
        }
        return shot;
      }
      default:
        throw new Error(`${where}: type ${JSON.stringify(raw.type)} is not played (hold, crane, traverse, orbit, dolly, track and eye are)`);
    }
  });
  return { shots, warnings };
}

const DEG = Math.PI / 180;
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Distances are interpolated on a log scale, so a move in or out runs at an even zoom rate. */
const lerpLog = (a: number, b: number, t: number): number => a * (b / a) ** t;
/** Bearing from a toward b the short way round. */
const lerpBearing = (a: number, b: number, t: number): number => a + ((((b - a) % 360) + 540) % 360 - 180) * t;
const horizontal = (c: CameraState): number => c.distance * Math.sin(c.pitch * DEG);
const altitude = (c: CameraState): number => c.distance * Math.cos(c.pitch * DEG);

/** Where the camera stands for a spec, around `look`, keeping from `base` what the spec does not give. */
export function resolveCamera(spec: CameraSpec, base: CameraState, look: LngLat, heightPx: number): CameraState {
  let pitch = spec.pitch ?? base.pitch;
  let distance = base.distance;
  if (spec.zoom !== undefined) distance = distanceForZoom(spec.zoom, heightPx, look.lat);
  else if (spec.range_m !== undefined) distance = spec.range_m;
  else if (spec.alt_m !== undefined && spec.radius_m !== undefined) {
    distance = Math.hypot(spec.alt_m, spec.radius_m);
    pitch = Math.atan2(spec.radius_m, spec.alt_m) / DEG;
  } else if (spec.alt_m !== undefined) distance = spec.alt_m / Math.max(Math.cos(pitch * DEG), 1e-6);
  else if (spec.radius_m !== undefined) distance = spec.radius_m / Math.max(Math.sin(pitch * DEG), 1e-6);
  return { lng: look.lng, lat: look.lat, distance, pitch, bearing: spec.bearing ?? base.bearing };
}

/** Half the length over which a track's direction is smoothed (metres either way), for the side the camera stands on. */
export const TRACK_TANGENT_HALF_WIDTH_M = 25;
/** E039: the standard deviation (seconds) of the time smoothing of what points of interest do to a planned track's gaze. */
export const POI_SMOOTH_S = 3;
/** E039: the step (seconds) at which that offset is computed in advance. */
export const POI_SMOOTH_DT_S = 0.25;
/** E053: the flattest gaze at points of interest, degrees from straight down (the map shows at most 85). */
export const POI_MAX_PITCH_DEG = 83;
/**
 * E053: a point with its own reach is let go sooner as it goes aside (full until 60 degrees off ahead, gone at 101, against 100 and 155):
 * seen from far, it stays in reach long after the pass, and the gaze went back to it over land without data.
 */
export const OWN_REACH_RELEASE = 0.2;
/** The smallest height of a track's camera above its look-at point (metres), so it never looks up or sideways along a slope. */
export const TRACK_MIN_HEIGHT_M = 1;
/** E032: a track's steepest view toward a point of interest when the script gives none (hfu chose 70 with 0.9 by eye, 2026-11-28). */
export const TRACK_LOOK_MAX_PITCH_DEG = 70;
/** E032: where a far point of interest is kept, as a fraction of the upper half of the frame (0: the centre, 1: the top edge). */
export const TRACK_LOOK_FRAME_PLACE = 0.9;
const EARTH_RADIUS_M = 6378137;

/** A track path in local metres (east, north) around its first point, with the arc length at each vertex. */
interface LocalPath { lng0: number; lat0: number; kx: number; ky: number; xy: Array<[number, number]>; arc: number[]; length: number }
function localPath(path: readonly PathPoint[]): LocalPath {
  const [lng0, lat0] = path[0]!;
  const ky = EARTH_RADIUS_M * DEG, kx = ky * Math.cos(lat0 * DEG);
  const xy = path.map(([lng, lat]): [number, number] => [(lng - lng0) * kx, (lat - lat0) * ky]);
  const arc = [0];
  for (let i = 1; i < xy.length; i++) arc.push(arc[i - 1]! + Math.hypot(xy[i]![0] - xy[i - 1]![0], xy[i]![1] - xy[i - 1]![1]));
  return { lng0, lat0, kx, ky, xy, arc, length: arc[arc.length - 1]! };
}
/** The position (local metres) and the per-vertex value interpolated at arc length `s` (clamped to the path). */
function alongPath(p: LocalPath, values: readonly number[], s: number): { x: number; y: number; v: number } {
  const t = Math.min(p.length, Math.max(0, s));
  let i = 1;
  while (i < p.arc.length - 1 && p.arc[i]! < t) i++;
  const a = p.arc[i - 1]!, b = p.arc[i]!;
  const f = b > a ? (t - a) / (b - a) : 0;
  return { x: lerp(p.xy[i - 1]![0], p.xy[i]![0], f), y: lerp(p.xy[i - 1]![1], p.xy[i]![1], f), v: lerp(values[i - 1]!, values[i]!, f) };
}

/** How much farther than the straight interpolation a traverse pulls back at its middle (0.5: half as far again). */
export const TRAVERSE_PULL_BACK = 0.5;

export interface TimelineSegment {
  shot: Shot;
  /** Seconds from the start of the script. */
  start: number;
  duration: number;
  /** The camera at shot progress u in [0, 1], before easing (the segment applies the shot's easing). */
  at: (u: number) => CameraState;
}
export interface Timeline { segments: TimelineSegment[]; duration: number; start: CameraState; end: CameraState }

/** Ground height at a point (metres above sea level), when known. */
export type GroundAt = (lng: number, lat: number) => number | null | undefined;

/**
 * The shots as one timeline, starting from `start` (the map's camera when playing begins), for a canvas `heightPx` tall.
 * With `groundAt`, every frame carries the look-at point's height: the ground at the shot's first and last look-at point,
 * interpolated with the shot's easing (a shot whose look-at point stays has one height), so the camera does not ride the
 * terrain between them. Where the ground is not known, the height carries over from the frame before.
 */
export function buildTimeline(shots: readonly Shot[], start: CameraState, heightPx: number, groundAt?: GroundAt): Timeline {
  const segments: TimelineSegment[] = [];
  let prev = start;
  let t = 0;
  for (const shot of shots) {
    const e = (u: number): number => ease(shot.easing, u);
    let at: (u: number) => CameraState;
    switch (shot.type) {
      case "hold": {
        const c = resolveCamera(shot.camera, prev, shot.look_at, heightPx);
        at = () => c;
        break;
      }
      case "crane": {
        // Rise or descend at the horizontal stand-off and bearing the camera has, holding the subject.
        const h = horizontal(prev), bearing = prev.bearing;
        const a0 = shot.from.alt_m ?? altitude(prev), a1 = shot.to.alt_m;
        at = (u) => {
          const a = lerp(a0, a1, e(u));
          return { ...shot.look_at, distance: Math.hypot(h, a), pitch: Math.atan2(h, a) / DEG, bearing };
        };
        break;
      }
      case "traverse": {
        // The look-at point travels from A to B; the camera eases to its end place and pulls back in the middle.
        const a = shot.from_look_at ?? { lng: prev.lng, lat: prev.lat };
        const from = { ...prev, ...a };
        const to = resolveCamera(shot.camera, prev, shot.to_look_at, heightPx);
        at = (u) => {
          const k = e(u);
          return {
            lng: lerp(from.lng, to.lng, k), lat: lerp(from.lat, to.lat, k),
            distance: lerpLog(from.distance, to.distance, k) * (1 + TRAVERSE_PULL_BACK * Math.sin(Math.PI * k)),
            pitch: lerp(from.pitch, to.pitch, k), bearing: lerpBearing(from.bearing, to.bearing, k),
          };
        };
        break;
      }
      case "orbit": {
        // Circle at a fixed radius and height from the bearing the camera has (a cut into that radius and height).
        const c = resolveCamera(shot.camera, prev, shot.look_at, heightPx);
        const b0 = prev.bearing;
        at = (u) => ({ ...c, bearing: b0 + shot.sweep_deg * e(u) });
        break;
      }
      case "track": {
        at = trackCamera(shot, groundAt, e);
        break;
      }
      case "eye": {
        const a = shot.from ?? eyeOf(prev), b = shot.to;
        at = (u) => {
          const k = e(u);
          const eye: EyePose = {
            lng: lerp(a.lng, b.lng, k), lat: lerp(a.lat, b.lat, k), alt: lerp(a.alt, b.alt, k) + (shot.rise_m ?? 0) * 4 * k * (1 - k),
            bearing: lerpBearing(a.bearing, b.bearing, k), pitch: lerp(a.pitch, b.pitch, k),
          };
          return cameraAtEye(eye, groundAt?.(eye.lng, eye.lat) ?? 0);
        };
        break;
      }
      case "dolly": {
        // Along the view axis: pitch and bearing stay, the distance goes to range_m.
        const { distance: d0, pitch, bearing } = prev; // copied now: `prev` moves on to the next shot
        at = (u) => ({ ...shot.look_at, distance: lerpLog(d0, shot.to.range_m, e(u)), pitch, bearing });
        break;
      }
    }
    if (groundAt && shot.type !== "track" && shot.type !== "eye") { // a track and an eye set their own heights
      const flat = at;
      const a = flat(0), b = flat(1);
      const sameAsBefore = a.lng === prev.lng && a.lat === prev.lat;
      const e0 = (sameAsBefore ? prev.elevation : undefined) ?? groundAt(a.lng, a.lat) ?? prev.elevation ?? 0;
      const e1 = a.lng === b.lng && a.lat === b.lat ? e0 : groundAt(b.lng, b.lat) ?? e0;
      at = (u) => ({ ...flat(u), elevation: lerp(e0, e1, e(u)) });
    }
    segments.push({ shot, start: t, duration: shot.duration_s, at });
    t += shot.duration_s;
    prev = at(1);
  }
  return { segments, duration: t, start, end: prev };
}

/**
 * A track shot's camera at progress u (see the file comment): the point beside the camera runs from the start of the path to
 * `lead_m` before its end (a lead longer than the path is shortened to it), the look-at point `lead_m` ahead of it.
 */
function trackCamera(shot: TrackShot, groundAt: GroundAt | undefined, e: (u: number) => number): (u: number) => CameraState {
  const p = localPath(shot.path);
  const given = shot.path[0]!.length === 3;
  const heights = shot.path.map((q) => (given ? q[2]! : groundAt?.(q[0], q[1]) ?? Number.NaN));
  // Vertices with no known ground take the height before them (or the first known one; 0 if none is known).
  const known = heights.findIndex((h) => Number.isFinite(h));
  for (let i = 0; i < heights.length; i++) {
    if (!Number.isFinite(heights[i]!)) heights[i] = i > 0 && i > known ? heights[i - 1]! : known >= 0 ? heights[known]! : 0;
  }
  // E046: the lead goes from `lead_m` at the start to `lead_end_m` at the end, linearly with the camera's arc length.
  const lead = Math.min(shot.lead_m, p.length), leadEnd = Math.min(shot.lead_end_m ?? shot.lead_m, p.length), w = TRACK_TANGENT_HALF_WIDTH_M;
  const sEnd = p.length - leadEnd;
  const { leads_m: leads, drops_m: drops } = shot;
  const leadAt = (s: number): number => (leads ? alongPath(p, leads, s).v : lead + (leadEnd - lead) * (sEnd > 0 ? Math.min(1, Math.max(0, s / sEnd)) : 1));
  // A point of interest (E031): fixed, at its ground height when known.
  const poi = shot.look_at ? { x: (shot.look_at.lng - p.lng0) * p.kx, y: (shot.look_at.lat - p.lat0) * p.ky, v: shot.look_at.alt ?? groundAt?.(shot.look_at.lng, shot.look_at.lat) ?? 0 } : undefined;
  // E037: points of interest on the way, at their ground height when known.
  const pois = (shot.pois ?? []).map((q) => ({ x: (q.lng - p.lng0) * p.kx, y: (q.lat - p.lat0) * p.ky, v: q.alt ?? groundAt?.(q.lng, q.lat) ?? 0, near: q.near_m ?? shot.pois_near_m ?? 300, far: q.far_m ?? shot.pois_far_m ?? 700, own: q.far_m !== undefined }));
  /** The camera's place, the gaze along the path and the direction of travel at arc length s. */
  const frame = (s: number) => {
    const base = alongPath(p, heights, s);
    const look = poi ?? alongPath(p, heights, s + leadAt(s));
    const ahead = alongPath(p, heights, s + w), behind = alongPath(p, heights, s - w);
    const tx = ahead.x - behind.x, ty = ahead.y - behind.y, tn = Math.hypot(tx, ty) || 1;
    // Right of the direction of travel (x east, y north) is (ty, -tx).
    return { base, look, tx, ty, tn, cx: base.x + (shot.offset_m * ty) / tn, cy: base.y - (shot.offset_m * tx) / tn };
  };
  type Frame = ReturnType<typeof frame>;
  const smooth = (t: number): number => { const c = Math.min(1, Math.max(0, t)); return c * c * (3 - 2 * c); };
  const GAZE_FULL = Math.cos(145 * DEG), GAZE_NONE = Math.cos(165 * DEG);
  /**
   * E037: what the points of interest do to the gaze along the path at one place: the angle it turns by (radians, + clockwise), the
   * change in its range (m) and in its height (m). Zero without points in reach.
   */
  const poiOffset = ({ look, tx, ty, tn, cx, cy }: Frame): { a: number; dr: number; dv: number } => {
    // The gaze turns from the path ahead to the points of interest in reach: a point's weight rises from 0 at `far` metres to 1
    // at `near` (smoothly) and falls again as the point goes behind the camera (from 100 to 155 degrees off ahead); the gaze goes to the
    // weighted centre of the points in reach, as far as the largest weight. It turns by direction and distance as seen from the
    // camera, not along the straight line between the two places (which passed under the camera and spun it round).
    // The same release by the angle from the gaze along the path: in a tight turn that gaze points well off the direction of travel,
    // and a point nearly opposite it would turn the gaze by nearly 180 degrees one way or the other, flipping as it passes (E036:
    // 170 degrees in 0.1 s after the Huis Ten Bosch hotel); a point there has no weight (full to 145 degrees off that gaze, none from
    // 165; a wider release took the hotel out of its own pan, where the path ahead already bends away).
    let pull = 0, wsum = 0, gx = 0, gy = 0, gv = 0;
    const ln = Math.hypot(look.x - cx, look.y - cy);
    for (const q of pois) {
      const d = Math.hypot(q.x - cx, q.y - cy), ahead = d > 0 ? ((q.x - cx) * tx + (q.y - cy) * ty) / (d * tn) : 1;
      const gaze = d > 0 && ln > 0 ? ((q.x - cx) * (look.x - cx) + (q.y - cy) * (look.y - cy)) / (d * ln) : 1;
      const k = smooth((q.far - d) / (q.far - q.near)) * smooth((ahead + (q.own ? OWN_REACH_RELEASE : 0.9)) / 0.7) * smooth((gaze - GAZE_NONE) / (GAZE_FULL - GAZE_NONE));
      if (k <= 0) continue;
      pull = Math.max(pull, k); wsum += k; gx += k * q.x; gy += k * q.y; gv += k * q.v;
    }
    if (pull === 0) return { a: 0, dr: 0, dv: 0 };
    const lx = look.x - cx, ly = look.y - cy, qx = gx / wsum - cx, qy = gy / wsum - cy;
    const turn = ((Math.atan2(qx, qy) - Math.atan2(lx, ly) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    return { a: turn * pull, dr: (Math.hypot(qx, qy) - Math.hypot(lx, ly)) * pull, dv: (gv / wsum - look.v) * pull };
  };
  // E039: with a planned motion the offset is known in advance; it is smoothed in time (a Gaussian of POI_SMOOTH_S seconds), so the
  // gaze turns to a point and back no faster than the motion allows the eye to follow. Without it the gaze came back to the path in
  // about 4 s after each pass (38 degrees per second in the E037 benchmark): the point goes behind and out of reach at once while
  // the camera speeds away. The width shrinks to nothing at both ends, so the joints keep their exact gaze.
  const planned = shot.timing && pois.length > 0 ? shot.timing : undefined;
  const offsetAt = ((): ((t: number) => { a: number; dr: number; dv: number }) | undefined => {
    if (!planned) return undefined;
    const end = planned.t[planned.t.length - 1]!, n = Math.max(2, Math.ceil(end / POI_SMOOTH_DT_S) + 1), dt = end / (n - 1);
    const raw = Array.from({ length: n }, (_, i) => poiOffset(frame(arcAt(planned, i * dt))));
    const out = raw.map((_, i) => {
      // E046: the offset fades out over the first and the last POI_SMOOTH_S seconds, so a point still in reach at either end does not
      // move the gaze at a joint (a plan's travel ended 290 m off the next subject, the Huis Ten Bosch hotel pulling it there).
      const edge = smooth(Math.min(i * dt, (n - 1 - i) * dt) / POI_SMOOTH_S);
      const sigma = Math.min(POI_SMOOTH_S, (i * dt) / 3, ((n - 1 - i) * dt) / 3);
      if (sigma < dt) return { a: edge * raw[i]!.a, dr: edge * raw[i]!.dr, dv: edge * raw[i]!.dv };
      const half = Math.ceil((3 * sigma) / dt);
      let ws = 0, a = 0, dr = 0, dv = 0;
      for (let j = Math.max(0, i - half); j <= Math.min(n - 1, i + half); j++) {
        const k = Math.exp(-0.5 * (((j - i) * dt) / sigma) ** 2);
        ws += k; a += k * raw[j]!.a; dr += k * raw[j]!.dr; dv += k * raw[j]!.dv;
      }
      return { a: (edge * a) / ws, dr: (edge * dr) / ws, dv: (edge * dv) / ws };
    });
    return (t) => {
      const f = Math.min(n - 1, Math.max(0, t / dt)), i = Math.min(n - 2, Math.floor(f)), k = f - i, x = out[i]!, y = out[i + 1]!;
      return { a: x.a + (y.a - x.a) * k, dr: x.dr + (y.dr - x.dr) * k, dv: x.dv + (y.dv - x.dv) * k };
    };
  })();
  return (u) => {
    // With a planned motion, seconds map to arc length through the speed profile (the shot's easing is not used).
    const time = u * shot.duration_s * (shot.motion?.timeScale ?? 1);
    const s = shot.timing ? arcAt(shot.timing, time) : e(u) * sEnd;
    const f = frame(s);
    const { base, cx, cy, tx, ty } = f;
    const own = poi ? f.look : drops ? { ...f.look, v: base.v + shot.alt_m - alongPath(p, drops, s).v } : shot.level_gaze ? { ...f.look, v: base.v } : f.look;
    let look = own;
    if (pois.length > 0) {
      const off = offsetAt ? offsetAt(time) : poiOffset(f);
      if (off.a !== 0 || off.dr !== 0 || off.dv !== 0) {
        const lx = look.x - cx, ly = look.y - cy;
        const a = Math.atan2(lx, ly) + off.a, r = Math.max(1, Math.hypot(lx, ly) + off.dr);
        look = { x: cx + r * Math.sin(a), y: cy + r * Math.cos(a), v: look.v + off.dv };
      }
    }
    let aim = look;
    let dx = look.x - cx, dy = look.y - cy, h = Math.hypot(dx, dy);
    let camera = base.v + shot.alt_m; // the camera's height (same datum as the ground heights)
    // E053: turned to points of interest, the gaze stays at POI_MAX_PITCH_DEG or steeper (or as the path's own gaze, if flatter):
    // the look-at height is lowered along the line of sight's direction, so the camera does not move.
    if (!poi && look !== own && h > 0) {
      const pathPitch = Math.atan2(Math.hypot(own.x - cx, own.y - cy), Math.max(TRACK_MIN_HEIGHT_M, camera - own.v));
      const cap = Math.max(POI_MAX_PITCH_DEG * DEG, pathPitch);
      if (Math.atan2(h, Math.max(TRACK_MIN_HEIGHT_M, camera - aim.v)) > cap) aim = { ...aim, v: camera - h / Math.tan(cap) };
    }
    if (poi) {
      // E032: the point's angle from straight down may be at most the pitch limit plus its place in the frame; above that the camera
      // rises. Then, past the pitch limit, the centre moves toward the camera along the line to the point (the point stays in frame).
      const maxPitch = (shot.max_pitch_deg ?? TRACK_LOOK_MAX_PITCH_DEG) * DEG, above = (shot.frame_place ?? TRACK_LOOK_FRAME_PLACE) * (FOV / 2);
      const up = Math.max(TRACK_MIN_HEIGHT_M, camera - poi.v);
      if (Math.atan2(h, up) > maxPitch + above) camera = poi.v + h / Math.tan(maxPitch + above);
      const reach = Math.max(TRACK_MIN_HEIGHT_M, camera - poi.v) * Math.tan(maxPitch);
      if (h > reach) {
        const f = reach / h, x = cx + dx * f, y = cy + dy * f;
        const g = groundAt?.(p.lng0 + x / p.kx, p.lat0 + y / p.ky);
        aim = { x, y, v: g ?? poi.v };
        dx *= f; dy *= f; h = reach;
      }
    }
    const v = Math.max(TRACK_MIN_HEIGHT_M, camera - aim.v);
    const bearing = (h > 0.01 ? Math.atan2(dx, dy) : Math.atan2(tx, ty)) / DEG;
    return {
      lng: p.lng0 + aim.x / p.kx, lat: p.lat0 + aim.y / p.ky, distance: Math.hypot(h, v), pitch: Math.atan2(h, v) / DEG, bearing,
      ...(groundAt ? { elevation: aim.v } : {}),
    };
  };
}

/** The camera at `time` seconds into the timeline (before the start: the first shot's start; after the end: the last frame). */
export function sampleTimeline(timeline: Timeline, time: number): { camera: CameraState; index: number } {
  const { segments } = timeline;
  if (segments.length === 0) return { camera: timeline.start, index: -1 };
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i]!;
    if (time < s.start + s.duration || i === segments.length - 1) {
      return { camera: s.at((time - s.start) / s.duration), index: i };
    }
  }
  return { camera: timeline.end, index: segments.length - 1 };
}

/** The MapLibre view for a camera on a canvas `heightPx` tall; pitch is kept within [0, maxPitch]. */
export function mapViewOf(camera: CameraState, heightPx: number, maxPitch = 85): MapView {
  return {
    center: [camera.lng, camera.lat],
    zoom: zoomForDistance(camera.distance, heightPx, camera.lat),
    pitch: Math.min(maxPitch, Math.max(0, camera.pitch)),
    bearing: camera.bearing,
    ...(camera.elevation !== undefined ? { elevation: camera.elevation } : {}),
  };
}
/** The options `jumpTo` gets; `elevation` (the look-at point's height) only when the player sets it. */
export interface MapView { center: [number, number]; zoom: number; pitch: number; bearing: number; elevation?: number }

/** The camera of a MapLibre view (the inverse of `mapViewOf`, for the starting point). */
export function cameraOfMapView(view: { lng: number; lat: number; zoom: number; pitch: number; bearing: number; elevation?: number }, heightPx: number): CameraState {
  return {
    lng: view.lng, lat: view.lat, distance: distanceForZoom(view.zoom, heightPx, view.lat), pitch: view.pitch, bearing: view.bearing,
    ...(view.elevation !== undefined ? { elevation: view.elevation } : {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------- driver

/** What the driver needs of a MapLibre map. */
export interface PlayerMap {
  jumpTo(options: MapView): unknown;
  getCenter(): { lng: number; lat: number };
  getZoom(): number;
  getPitch(): number;
  getBearing(): number;
  getMaxPitch(): number;
  getCanvas(): { clientHeight: number };
  /** With terrain (MapLibre): the look-at point's height, the ground at a point, and the switch that keeps the look-at point on the ground. */
  getCenterElevation?(): number;
  queryTerrainElevation?(lngLat: { lng: number; lat: number }): number | null | undefined;
  getTerrain?(): unknown;
  getCenterClampedToGround?(): boolean;
  setCenterClampedToGround?(clamped: boolean): void;
  getContainer(): { addEventListener(type: string, listener: (event: { target: unknown }) => void, options?: { capture?: boolean }): void; removeEventListener(type: string, listener: (event: { target: unknown }) => void, options?: { capture?: boolean }): void };
}

export interface PlayOptions {
  /** Called when a shot starts (index into the script's shots). */
  onShot?: (index: number, shot: Shot) => void;
  /** Called once when playing ends: "done", "user" (manual input) or "stopped" (the returned stop()). */
  onEnd?: (reason: "done" | "user" | "stopped") => void;
  /** Called every frame with the seconds played and the script's length. */
  onFrame?: (time: number, duration: number) => void;
  /**
   * Where the camera will be: called about every `aheadEvery` ms (default 500) with the map views `ahead` seconds from now
   * (default 1.5 and 3, within the script), so tiles can be loaded before the camera gets there.
   */
  onAhead?: (views: MapView[]) => void;
  ahead?: readonly number[];
  aheadEvery?: number;
  /** Input that does not take the camera back (the player's own control sits inside the map's container). */
  ignoreInput?: (event: { target: unknown }) => boolean;
  /**
   * The ground height at a point, when the caller knows it (for example from the data's own heights): the player then sets the
   * look-at point's height with or without terrain, as it does with terrain. With terrain it replaces the terrain's own query.
   */
  groundAt?: GroundAt;
  /** The frame clock (default: the browser's requestAnimationFrame); tests pass their own. */
  frames?: FrameClock;
  /**
   * Playback rate at the start (default 1): tour seconds per wall-clock second. Negative plays backward (rewind), 0 pauses. It multiplies
   * any track's own `time_scale`. Change it while playing with the handle's `setRate`. A negative rate at the start plays from the end.
   */
  rate?: number;
}

/**
 * What `playShots` returns: calling it stops the tour (as before); `setRate` changes the playback rate (negative: backward, 0: pause),
 * `seek` jumps to a tour time in seconds (clamped to the tour), `time` and `rate` read the current ones, `duration` is the tour's length.
 */
export interface TourHandle {
  (): void;
  setRate(rate: number): void;
  seek(time: number): void;
  time(): number;
  rate(): number;
  readonly duration: number;
}

export interface FrameClock { request(callback: (now: number) => void): number; cancel(id: number): void }
/** requestAnimationFrame, reached through globalThis so this module also compiles where there is no DOM (the tests). */
const browserFrames: FrameClock = {
  request: (callback) => (globalThis as unknown as { requestAnimationFrame(cb: (now: number) => void): number }).requestAnimationFrame(callback),
  cancel: (id) => (globalThis as unknown as { cancelAnimationFrame(id: number): void }).cancelAnimationFrame(id),
};

/** Manual input that takes the camera back. */
const INTERRUPTS = ["pointerdown", "wheel", "touchstart", "keydown"] as const;

/**
 * Plays the script on the map from the current view, one `jumpTo` per animation frame. Any pointer, wheel, touch or key
 * input on the map stops it at once and leaves the camera where it is. Returns a function that stops it, which also carries
 * the playback rate and seeking (`TourHandle`). The tour's time is a media clock: each frame adds the wall-clock seconds since the
 * last frame times the rate, so the camera at any time is the same however it was reached (the timeline is a pure function of time).
 * Playing forward ends at the tour's end ("done"); playing backward stops at its start and waits there.
 */
/**
 * The script's timeline from the map's present view, as the player builds it: with terrain, or with `groundAt`, the player sets the
 * look-at point's height itself (see the file comment) and switches the map's clamping off; `restore` switches it back.
 */
export function timelineOnMap(map: PlayerMap, script: ShotScript, groundAtOption?: GroundAt): { timeline: Timeline; restore: () => void } {
  const c = map.getCenter();
  const heightPx = map.getCanvas().clientHeight;
  const terrain = !!map.getTerrain?.() && !!map.queryTerrainElevation && !!map.getCenterElevation;
  // E059: an eye's height is its look-at point's, so a script with one owns the height also on a map without terrain.
  const eyes = script.shots.some((s) => s.type === "eye");
  const ownsHeight = (terrain || !!groundAtOption || eyes) && !!map.setCenterClampedToGround;
  const wasClamped = map.getCenterClampedToGround?.() ?? true;
  const groundAt: GroundAt | undefined = !ownsHeight ? undefined : groundAtOption ?? (terrain ? (lng, lat) => map.queryTerrainElevation!({ lng, lat }) : () => 0);
  const startElevation = !ownsHeight ? undefined : groundAtOption ? groundAtOption(c.lng, c.lat) ?? map.getCenterElevation?.() ?? 0 : map.getCenterElevation?.() ?? 0;
  const view = { lng: c.lng, lat: c.lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), ...(startElevation !== undefined ? { elevation: startElevation } : {}) };
  const timeline = buildTimeline(script.shots, cameraOfMapView(view, heightPx), heightPx, groundAt);
  if (ownsHeight) map.setCenterClampedToGround!(false);
  return { timeline, restore: () => { if (ownsHeight) map.setCenterClampedToGround!(wasClamped); } };
}

export function playShots(map: PlayerMap, script: ShotScript, options: PlayOptions = {}): TourHandle {
  const { timeline, restore } = timelineOnMap(map, script, options.groundAt);
  const container = map.getContainer();
  const frames = options.frames ?? browserFrames;
  let frame = 0, last: number | undefined, rate = finiteRate(options.rate ?? 1), shown = -1, ended = false, lastAhead = -Infinity;
  let time = rate < 0 ? timeline.duration : 0; // played backward from the start: from the end
  const end = (reason: "done" | "user" | "stopped"): void => {
    if (ended) return;
    ended = true;
    frames.cancel(frame);
    for (const type of INTERRUPTS) container.removeEventListener(type, onUser, { capture: true });
    restore();
    options.onEnd?.(reason);
  };
  const onUser = (event: { target: unknown }): void => { if (!options.ignoreInput?.(event)) end("user"); };
  for (const type of INTERRUPTS) container.addEventListener(type, onUser, { capture: true });
  const tick = (now: number): void => {
    if (ended) return;
    time = Math.min(timeline.duration, Math.max(0, time + (last === undefined ? 0 : ((now - last) / 1000) * rate)));
    last = now;
    const { camera, index } = sampleTimeline(timeline, time);
    if (index !== shown && index >= 0) { shown = index; options.onShot?.(index, script.shots[index]!); }
    options.onFrame?.(Math.min(time, timeline.duration), timeline.duration);
    if (options.onAhead && now - lastAhead >= (options.aheadEvery ?? 500)) {
      lastAhead = now;
      const h = map.getCanvas().clientHeight, maxPitch = map.getMaxPitch();
      // Ahead in the direction of play, by tour seconds (the wall-clock lead times the rate); none while paused.
      const views = rate === 0 ? [] : (options.ahead ?? [1.5, 3]).map((dt) => time + dt * rate).filter((t) => t > 0 && t < timeline.duration).map((t) => mapViewOf(sampleTimeline(timeline, t).camera, h, maxPitch));
      if (views.length > 0) options.onAhead(views);
    }
    map.jumpTo(mapViewOf(camera, map.getCanvas().clientHeight, map.getMaxPitch()));
    if (time >= timeline.duration && rate > 0) { end("done"); return; }
    frame = frames.request(tick);
  };
  frame = frames.request(tick);
  const handle = (() => end("stopped")) as TourHandle;
  handle.setRate = (r) => { rate = finiteRate(r); };
  handle.seek = (t) => { if (Number.isFinite(t)) { time = Math.min(timeline.duration, Math.max(0, t)); lastAhead = -Infinity; } };
  handle.time = () => time;
  handle.rate = () => rate;
  (handle as { duration: number }).duration = timeline.duration;
  return handle;
}

const finiteRate = (r: number): number => (Number.isFinite(r) ? r : 1);

/** The rates the demo offers (shot-control.ts): backward, slower, and faster. */
export const PLAYBACK_RATES: readonly number[] = [-4, -2, -1, 0.5, 1, 2, 3, 4, 8];

// ---------------------------------------------------------------------------------------------------------------- status

/** What the playback is doing, for the demo's status control (shot-control.ts). */
export type PlaybackState =
  | { kind: "loading" }
  /** E029: fetching the tour's tiles before playing; `elapsed` seconds so far, `wait` the estimated seconds still to wait (Infinity: no rate yet). */
  | { kind: "buffering"; elapsed: number; wait: number }
  | { kind: "ready"; count: number; duration: number }
  | { kind: "error"; message: string }
  | { kind: "playing"; index: number; count: number; type: Shot["type"]; time: number; duration: number; rate?: number }
  | { kind: "done"; duration: number }
  | { kind: "user" | "stopped"; time: number; duration: number };

const seconds = (s: number): string => `${Math.floor(s)}`;
/** A time within a tour of `total` seconds: whole seconds for a short tour, m:ss from a minute on. */
const at = (t: number, total: number): string => (total >= 60 ? `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}` : seconds(t));
/** A tour's length: "38 s", or "14:34" from a minute on. */
const span = (total: number): string => (total >= 60 ? at(total, total) : `${seconds(total)} s`);

/** The length of a script in seconds (the sum of its shots). */
export const scriptDuration = (script: ShotScript): number => script.shots.reduce((n, s) => n + s.duration_s, 0);

/**
 * The status line, the button's label (none while loading or after an error), the progress in [0, 1], and a lamp: red while the tour
 * waits for its tiles before playing (the camera does not move yet), green while it plays.
 */
export function describePlayback(state: PlaybackState): { text: string; button?: "Play tour" | "Stop" | "Replay"; progress: number; lamp?: "amber" | "green" } {
  switch (state.kind) {
    case "loading": return { text: "Shots: loading…", progress: 0 };
    case "buffering": {
      // The rate is unsteady in the first seconds (the first bytes wait for the first responses): no estimate before 4 s.
      const known = Number.isFinite(state.wait) && state.elapsed >= 4;
      const left = !known ? "measuring the line" : state.wait > 60 ? "more than a minute" : `about ${Math.max(1, Math.ceil(state.wait))} s more`;
      return { text: `Loading tiles before the tour · ${seconds(state.elapsed)} s, ${left}`, button: "Stop", lamp: "amber",
        progress: known ? state.elapsed / (state.elapsed + Math.max(0, state.wait)) : 0 };
    }
    case "ready": return { text: `Camera tour: ${state.count} shots, ${span(state.duration)}`, button: "Play tour", progress: 0 };
    case "error": return { text: `Shots: ${state.message}`, progress: 0 };
    case "playing": {
      const r = state.rate ?? 1;
      const mark = r === 0 ? "⏸ Paused" : r < 0 ? `◀◀ ${-r}×` : r === 1 ? "▶ Playing" : `▶▶ ${r}×`;
      return { text: `${mark} ${state.index + 1}/${state.count} · ${state.type} · ${at(state.time, state.duration)} / ${span(state.duration)}`, button: "Stop", progress: state.time / state.duration, lamp: "green" };
    }
    case "done": return { text: `■ Finished (${span(state.duration)})`, button: "Replay", progress: 1 };
    case "user": return { text: `⏸ Stopped by your input at ${at(state.time, state.duration)} / ${span(state.duration)}`, button: "Replay", progress: state.time / state.duration };
    case "stopped": return { text: `■ Stopped at ${at(state.time, state.duration)} / ${span(state.duration)}`, button: "Replay", progress: state.time / state.duration };
  }
}
