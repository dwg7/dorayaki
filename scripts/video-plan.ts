/**
 * E039: the frame times of a video of a tour played faster than life: which tour second each video frame shows. The rate follows
 * the motion: where the camera turns, tilts or flies low and fast the tour plays slower, on straight high legs faster, so the video's
 * turning and the ground's apparent flow stay even; the rate is smoothed (no sudden change of speed) and scaled to the length asked
 * for. No browser; the demo's `?render=` takes the result (documents/demo.md).
 *
 *   npm run video:plan -- <shots.json> <out plan.json> [--seconds 60] [--fps 30] [--segments from-to:seconds,...]
 *
 * Without --segments, the whole tour in `seconds`. With it, each tour range from-to (seconds) becomes a clip of the given length
 * (a whole tour of many minutes does not fit a minute without turning faster than the eye follows: E039). The plan:
 * { shots: the script's path as given, fps, clips: [{ from, to, times: [tour seconds per frame], stats }] }.
 */
import { readFileSync, writeFileSync } from "node:fs";

import { sampleFlight } from "../demo/src/flight-log.js";
import { buildTimeline, cameraOfMapView, parseShotScript } from "../demo/src/shot-player.js";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => {
  const i = args.indexOf(name);
  if (i < 0) return fallback;
  const [, v] = args.splice(i, 2);
  return v!;
};
const seconds = Number(opt("--seconds", "60")), fps = Number(opt("--fps", "30"));
const segmentsArg = opt("--segments", "");
const [shotsPath, outPath] = args;
if (!shotsPath || !outPath) { console.error("usage: video-plan <shots.json> <out plan.json> [--seconds 60] [--fps 30] [--segments from-to:seconds,...]"); process.exit(1); }

const script = parseShotScript(JSON.parse(readFileSync(shotsPath, "utf8")));
const timeline = buildTimeline(script.shots, cameraOfMapView({ lng: 129.7215, lat: 33.1768, zoom: 16.4, bearing: -30, pitch: 62 }, 1080), 1080);
const dt = 0.25;
const s = sampleFlight(timeline, dt);
const wrap = (a: number): number => ((a + 540) % 360) - 180;
// What each tour second asks of the eye, against what a video can show comfortably: the bearing rate over 30 deg/s, the pitch rate over
// 15, and the ground's flow (speed over the height above the point looked at, radians per second) over 1.5; the largest.
const B = 30, P = 15, F = 1.5;
const bearingRate = s.map((x, i) => (i === 0 ? 0 : Math.abs(wrap(x.bearing - s[i - 1]!.bearing)) / dt));
const pitchRate = s.map((x, i) => (i === 0 ? 0 : Math.abs(x.pitch - s[i - 1]!.pitch) / dt));
const flow = s.map((x, i) => (i === 0 ? 0 : Math.hypot(x.e - s[i - 1]!.e, x.n - s[i - 1]!.n, x.up - s[i - 1]!.up) / dt / Math.max(20, x.up)));
const demand = s.map((_, i) => Math.max(bearingRate[i]! / B, pitchRate[i]! / P, flow[i]! / F));
demand[0] = demand[1] ?? 0;
// The largest demand within MAX_S tour seconds either way (a short sharp turn must slow the tour around it, not be averaged away),
// then smoothed over SMOOTH_S (the rate must not jump).
const MAX_S = 6, SMOOTH_S = 3;
const reach = Math.round(MAX_S / dt);
const peak = demand.map((_, i) => Math.max(...demand.slice(Math.max(0, i - reach), i + reach + 1)));
const sigma = SMOOTH_S / dt, half = Math.ceil(3 * sigma);
const smoothDemand = peak.map((_, i) => {
  let w = 0, sum = 0;
  for (let j = Math.max(0, i - half); j <= Math.min(peak.length - 1, i + half); j++) { const k = Math.exp(-0.5 * ((j - i) / sigma) ** 2); w += k; sum += k * peak[j]!; }
  return sum / w;
});

/** The frames of tour seconds [from, to] in `length` video seconds, the rate (times faster) following 1 / demand within [1, 60]. */
function clip(from: number, to: number, length: number) {
  const i0 = Math.max(0, Math.floor(from / dt)), i1 = Math.min(s.length - 1, Math.ceil(to / dt));
  const d = smoothDemand.slice(i0, i1 + 1);
  const rateOf = (c: number, x: number): number => Math.min(60, Math.max(1, c / Math.max(1e-6, x)));
  const videoSeconds = (c: number): number => d.reduce((n, x) => n + dt / rateOf(c, x), 0);
  let lo = 1e-6, hi = 1e6;
  for (let k = 0; k < 200; k++) { const mid = Math.sqrt(lo * hi); if (videoSeconds(mid) > length) lo = mid; else hi = mid; }
  const rate = d.map((x) => rateOf(hi, x));
  const vt = [0];
  for (let i = 1; i < rate.length; i++) vt.push(vt[i - 1]! + dt / ((rate[i - 1]! + rate[i]!) / 2));
  const total = vt[vt.length - 1]!, frames = Math.max(1, Math.round(total * fps)), times: number[] = [];
  let j = 0;
  for (let f = 0; f <= frames; f++) {
    const v = (f / frames) * total;
    while (j < vt.length - 2 && vt[j + 1]! < v) j++;
    const k = (v - vt[j]!) / (vt[j + 1]! - vt[j]! || 1);
    times.push(+Math.min(timeline.duration, s[i0 + j]!.t + k * dt).toFixed(3));
  }
  // What the video shows per video second: the top bearing and pitch rates and flow.
  let topB = 0, topP = 0, topF = 0;
  for (let i = 1; i < rate.length; i++) {
    topB = Math.max(topB, bearingRate[i0 + i]! * rate[i]!); topP = Math.max(topP, pitchRate[i0 + i]! * rate[i]!); topF = Math.max(topF, flow[i0 + i]! * rate[i]!);
  }
  const stats = {
    from, to, seconds: +(times.length / fps).toFixed(1), rate: { min: +Math.min(...rate).toFixed(1), max: +Math.max(...rate).toFixed(1) },
    video: { bearingDegPerS: +topB.toFixed(1), pitchDegPerS: +topP.toFixed(1), flowRadPerS: +topF.toFixed(2) },
  };
  return { from, to, times, stats };
}

const ranges = segmentsArg
  ? segmentsArg.split(",").map((x) => { const [r, l] = x.split(":"); const [a, b] = r!.split("-").map(Number); return [a!, b!, Number(l)] as const; })
  : [[0, timeline.duration, seconds] as const];
const clips = ranges.map(([a, b, l]) => clip(a, b, l));
writeFileSync(outPath, JSON.stringify({ shots: shotsPath, fps, clips }) + "\n");
for (const c of clips) console.log(JSON.stringify(c.stats));
console.log(`${clips.length} clip(s), ${clips.reduce((n, c) => n + c.times.length, 0)} frames, ${(clips.reduce((n, c) => n + c.times.length, 0) / fps).toFixed(1)} s before transitions`);
