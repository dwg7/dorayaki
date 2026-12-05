# The camera as a product: what we have, what another project did, and an API (2026-12-04, proposed)

hfu asked whether Dorayaki's camera can stand on its own and be used elsewhere, starting from how
[hfu/murorantiles](https://github.com/hfu/murorantiles) implemented its tours. Nothing here is decided or packaged.

## What we have now

As read before step 1 (below), when all of it lay in `demo/src/`, imported file by file by relative path:

| Layer | Files (`demo/src/`) | What it does | Needs |
| --- | --- | --- | --- |
| Camera model | `camera.ts` | MapLibre's camera as numbers: distance and zoom, projection | one constant from `src/tile-geometry.ts` |
| Player | `shot-player.ts`, `track-motion.ts` | shot JSON → timeline → camera at any second; corner rounding and a planned speed; `playShots` drives a map | a structural `PlayerMap` (a subset of MapLibre's map); `groundAt` optional |
| Control | `shot-control.ts` | progress, seek, pause, rate | MapLibre types, DOM |
| Director | `director-plan.ts`, `plan-revise.ts` | plan (subjects, beats, framing in screen terms) → shots; revisions in words | `ground`, `isSea`; `top` for standing subjects |
| Checks | `flight-log.ts`, `tour-lint.ts` | speed, acceleration, jerk, turning; clearance and data edge, before playing | `ground`, `hasData`; `isSea` optional |
| Ground | `ground.ts` | one ground for player, tiles and checks | a map with terrain, or any function |

Tied to Dorayaki and not part of this core: `tour-plan.ts` (tile prefetch, over our tile selection), `frame-render.ts` (waits for our
streamer), the command-line tools in `scripts/` (our DEM address and its 2 m lowering, tile directories of surfel blocks, a Sasebo
start view).

Measured: bundling the first six rows pulls in ten source files and nothing else; 48 KB minified, 18 KB gzipped.

## How murorantiles did it

Read on 2026-12-04 from its open pull request 3 (branch `codex/muroran-pages-tour`; `docs/citywide.html`, one page). Its README says the
camera-plan controls and pacing take cues from Dorayaki; its TODO says "compare horizontal, vertical and turn rates with Dorayaki
before setting limits". It could read us, not import us.

- A tour is a list of waypoints `{ name, center, zoom, pitch }` in the page. A centripetal Catmull-Rom curve goes through the centers
  (the **look-at** points), walked at constant arc length.
- The duration is fixed (180 s), whatever the length. Speed is not planned.
- The bearing is the curve's direction 50 m ahead, unsmoothed and without a rate limit.
- Zoom and pitch are interpolated per segment and clamped to the segment's ends.
- Terrain clearance is repaired while playing: each frame the pitch is lowered by 2.5 degrees if the camera is under 35 m over the
  ground, else given back by 0.35. The result depends on the frame rate and on what was played before (also after a seek), and cannot be
  checked ahead.
- The railway tour makes a waypoint every 220 m along a line queried from the loaded vector tiles.
- The City Hall scene places the camera itself (longitude, latitude, altitude, bearing, pitch; MapLibre's
  `calculateCameraOptionsFromCameraLngLatAltRotation`).
- No checks before playing and no tests of the camera.
- It has something we do not: the camera's flown path drawn in the air.

### Measured

Their scenic route (nine waypoints, a 8.1 km look-at path), re-implemented from the page and sampled with our flight log; no terrain,
their clearance loop left out, 800 px canvas. And the same nine points given to our player as one `track` shot with a planned motion
(a fixed height 568 m and look-ahead 727 m, from their middle zoom and pitch), nothing else changed:

| | Duration | Camera speed max | Acceleration max | Jerk max | Bearing max | Look-at speed max |
| --- | --- | --- | --- | --- | --- | --- |
| theirs | 180 s | 233 m/s | 873 m/s² | 12,347 m/s³ | 19.0 deg/s | 45 m/s |
| ours, cruise 45 m/s | 213 s | 45 m/s | 42 m/s² | 414 m/s³ | 7.8 deg/s | 45 m/s |
| ours, cruise 60 m/s, gentler | 243 s | 54 m/s | 42 m/s² | 423 m/s³ | 5.7 deg/s | 54 m/s |

The look-at point moves calmly in theirs; the camera, hundreds of meters behind it and turning with every bend, does not. This is
E031's "route, camera trajectory and look-at are three things". The comparison is not of equal framing: our track keeps one height and
look-ahead, theirs changes zoom and pitch at each waypoint.

## What an outside user needs that we do not have

1. **A route to follow.** A plan's `travel` needs an orbit at both ends (E046). "Fly along this line" (their scenic and railway tours)
   could only be written as raw shot JSON (since 2026-12-05 the motion `follow`, E057).
2. **Framing that changes along a track.** A `track` has one height, one offset and a look-ahead that changes linearly.
3. **A free camera shot** (eye position and rotation): their roof-to-plaza scene. All our shots were defined by a look-at point (since 2026-12-05 the `eye` shot, E059).
4. **Checks without our data.** The linter wants `hasData`; clearance and flight checks should run with ground alone, or with nothing.
5. **Packaging.** No entry point, no version, no schema of the shot and plan JSON; comfort limits are spread over scripts. (Since then: the
   entry point, step 1; the schemas, 2026-12-05.)

## Proposed API

Pure core, adapters around it. Everything about the world is an optional function; what is missing turns a check into "not checked",
never into "passed".

```ts
// What the caller knows about the world. All optional.
interface World {
  ground?: (lng: number, lat: number) => number | null;      // m above sea level
  isSea?: (lng: number, lat: number) => boolean;
  top?: (lng: number, lat: number, radiusM: number) => number | null; // what stands there
  hasData?: (lng: number, lat: number) => boolean;
}
interface Viewport { width: number; height: number }

// 1. Intent -> tour. A plan (subjects, beats) or a shot script; both are JSON.
function compileTour(input: DirectorPlan | ShotScriptJson, o: { viewport: Viewport; world?: World; start?: CameraState }): Tour;

interface Tour {
  script: ShotScriptJson;               // the intermediate form, saveable
  duration: number;
  sample(t: number): { camera: CameraState; shot: number };  // pure: seek is just sampling
  report: BeatReport[];                  // what each beat became, in meters and seconds
  diagnostics: Diagnostic[];             // compile
  check(limits?: Limits): CheckResult;   // flight (always), clearance and data edge (with ground, hasData)
}

// 2. Revisions: fields in, fields out.
function revise(plan: DirectorPlan, revisions: Revision[], tour: Tour): { plan: DirectorPlan; changes: Change[]; refused: string[] };

// 3. Playing, over anything shaped like a map (PlayerMap).
function play(map: PlayerMap, tour: Tour, o?: PlayOptions): TourHandle;
```

Rules that go with it: a camera is a function of time only (no state carried between frames); safety is checked before playing, not
repaired during it; speed is planned from limits, a duration is an output; `Limits` (bearing 15 deg/s, ground flow 0.5 /s) are named
in one place.

Additions for outside users, in the order worth doing: a `follow` motion (a LineString with height and look-ahead, no orbits needed);
per-waypoint framing on a track; an `eye` shot; the flown-path overlay.

## Can it go into what we have?

Yes, as a facade first; no rewrite.

| API | Exists as | Work |
| --- | --- | --- |
| `compileTour` | `compilePlan` + `parseShotScript` + `buildTimeline` (called in this order by hand in three scripts) | a small wrapper |
| `sample` | `sampleTimeline` | rename only |
| `check` | `flightStats`, `lintTimeline` | merge results; make `hasData` optional; put the limits in one place |
| `revise` | `revisePlan` + the flight comparison in `scripts/revise-plan.ts` | move the comparison into the core |
| `play` | `playShots` | none |
| `World` | `CompileContext`, `LintOptions`, `GroundAt` | one type |
| `follow` | `follow` motion of a plan (E057, 2026-12-05, proposed) | done |
| per-waypoint framing | `framing_at` of a follow (E058, 2026-12-05, proposed); not on other motions | done for lines |
| `eye` | the `eye` shot and plan motion (E059, 2026-12-05, proposed) | done |

**Step 1 and the facade, done on 2026-12-04** (hfu: "Yes, do step 1"): the core is `camera/`, imported only through `camera/index.ts`;
`test/camera-core.test.ts` fails when the core imports anything outside itself or something outside imports past the index; the one
outside constant (the Web Mercator circumference) is repeated there and tested against the tiles'. `camera/tour.ts` gives `compileTour`
(a plan or a shot script, a `World` of optional functions), `tour.sample`, `tour.check` (flight always; clearance and data edge as far as
the world is known, the rest listed in `notChecked`) and `reviseTour`; playing is still `playShots(map, tour.script)`. Both committed plans
compiled to the same bytes as before the move. Not done then: JSON Schemas (added 2026-12-05, below); still not done: one place for all limits (the facade names the turning limit
only), the command-line tools on the facade, `follow`, per-waypoint framing, `eye`.

Suggested steps:

1. Move the core into `camera/` in this repository with `camera/index.ts` as the only import from outside it; the demo and the scripts
   import from there. A test fails if the core imports anything else. No behavior change: the compiled tours must stay byte for byte.
2. Add the facade (`compileTour`, `check`, `World`) and JSON Schemas of the shot script and the plan. Done: the facade 2026-12-04; the
   schemas 2026-12-05, [camera/schema/](../camera/schema/) (draft 2020-12; what lies between fields stays with the reader and the compiler).
3. Try it on Muroran's three scenes from their data; add `follow` first.
4. Only then decide on a repository and a package name of its own (CC0, as here).

Open for hfu: whether it becomes its own repository, and its name.
