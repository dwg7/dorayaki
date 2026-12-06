// E063: how a slow link shows to the viewer: a long pan, a zoom in and a tour, run in the demo page (?measure=1) by
// scripts/e055-run.mjs (--module /scripts/e063-scenarios.js) against npm run serve:throttled on 127.0.0.1:8090.
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = "http://127.0.0.1:8090";
const d = () => window.dorayaki;
const last = () => d().e050.samples.at(-1);
const complete = async (max = 120000) => { const s = performance.now(); while (performance.now() - s < max) { const x = last(); if (x && x.inflight === 0 && x.wanted > 0 && x.done >= x.wanted) return true; await sleep(200); } return false; };
const lerp = (a, b, t) => a + (b - a) * t;
/** Drives the camera from a to b over `seconds`, one jumpTo a frame. */
const drive = (a, b, seconds) => new Promise((resolve) => {
  const m = d().map, t0 = performance.now();
  const step = (now) => { const u = Math.min(1, Math.max(0, (now - t0) / (seconds * 1000)));
    m.jumpTo({ center: [lerp(a.center[0], b.center[0], u), lerp(a.center[1], b.center[1], u)], zoom: lerp(a.zoom, b.zoom, u), bearing: lerp(a.bearing, b.bearing, u), pitch: lerp(a.pitch, b.pitch, u) });
    if (u < 1) requestAnimationFrame(step); else resolve(); };
  requestAnimationFrame(step);
});
/** What happened between t0 and now; `tMove`: when the camera came to rest. */
function report(t0, tMove, f0, c0, extra = {}) {
  const e = d().e028, s = e.samples.filter((x) => x.ms >= t0), sets = d().deliveries.filter((x) => x.ms >= t0);
  const span = (s.at(-1).ms - t0) / 1000;
  let hole = 0, holeArea = 0, under = 0, tSum = 0, aSum = 0, total = 0, longest = 0, run = 0, worstAny = 1;
  for (let i = 1; i < s.length; i++) {
    const dt = (s[i].ms - s[i - 1].ms) / 1000, x = s[i];
    total += dt; tSum += x.cTarget * dt; aSum += x.cAny * dt; holeArea += (1 - x.cAny) * dt; worstAny = Math.min(worstAny, x.cAny);
    if (x.cAny < 0.99) { hole += dt; run += dt; longest = Math.max(longest, run); } else run = 0;
    if (x.cTarget < 0.95) under += dt;
  }
  const rest = s.find((x) => x.ms >= tMove && x.cTarget >= 0.999);
  const half = s.find((x) => x.ms >= tMove && x.cAny >= 0.99);
  const fs = e.fetches.slice(f0);
  return {
    seconds: +span.toFixed(1), holeS: +hole.toFixed(1), longestHoleS: +longest.toFixed(1), holeAreaS: +holeArea.toFixed(1), worstCAny: worstAny,
    cAnyMean: +(aSum / total).toFixed(3), cTargetMean: +(tSum / total).toFixed(3), underTargetS: +under.toFixed(1),
    coveredAfterRestS: half ? +((half.ms - tMove) / 1000).toFixed(1) : null, fullAfterRestS: rest ? +((rest.ms - tMove) / 1000).toFixed(1) : null,
    setChanges: sets.length, setChangesPerS: +(sets.length / span).toFixed(1),
    fetches: fs.length, MB: +(fs.reduce((n, f) => n + f.bytes, 0) / 1e6).toFixed(1),
    cancelled: { queued: d().e050.cancelled.queued - c0.queued, started: d().e050.cancelled.started - c0.started },
    series: s.filter((_, i) => i % 4 === 0).map((x) => [+((x.ms - t0) / 1000).toFixed(0), x.cAny, x.cTarget]),
    ...extra,
  };
}
const mark = () => ({ t0: performance.now(), f0: d().e028.fetches.length, c0: { ...d().e050.cancelled } });
/** The page's own first view: when the first splats and the whole view arrived, from navigation. */
const opening = () => { const full = d().e028.samples.find((x) => x.cTarget >= 0.999 && x.desired > 0); return { firstSplatsS: +(d().deliveries[0].ms / 1000).toFixed(1), fullViewS: full ? +(full.ms / 1000).toFixed(1) : null }; };

async function settle(view) { d().map.jumpTo(view); await sleep(500); await complete(); await sleep(1500); }
const SASEBO = { center: [129.722, 33.157], zoom: 14, bearing: 20, pitch: 60 };
const NAGASAKI = { center: [129.87, 32.745], zoom: 14, bearing: 0, pitch: 60 };

async function moved(label, from, to, seconds) {
  await complete(); const open = { ...opening(), settledS: +(performance.now() / 1000).toFixed(1) };
  await settle(from);
  await fetch(`${server}/stats`, { method: "POST" });
  const m = mark();
  await drive(from, to, seconds);
  const tMove = performance.now();
  await sleep(500); const ok = await complete(); const settledAfterRestS = ok ? +((performance.now() - tMove) / 1000).toFixed(1) : null; await sleep(1000);
  const st = await (await fetch(`${server}/stats`)).json();
  return { label, opening: open, ...report(m.t0, tMove, m.f0, m.c0, { settledAfterRestS, server: { requests: st.requests, aborted: st.aborted, MB: +(st.bytesSent / 1e6).toFixed(1) } }) };
}
/** Sasebo to Nagasaki city, about 46 km, in `seconds` at z14. */
export const pan = (label, o = {}) => moved(label, SASEBO, NAGASAKI, o.seconds ?? 45);
/** Sasebo harbour, z13 to z17. */
export const zoomIn = (label, o = {}) => moved(label, { center: [129.722, 33.157], zoom: 13, bearing: 20, pitch: 60 }, { center: [129.722, 33.157], zoom: 17, bearing: 20, pitch: 60 }, o.seconds ?? 8);
/** The page's tour (`?shots=sasebo`), from navigation until it has finished. */
export async function tour(label) {
  const s = performance.now();
  let playing = false, lastT = -1, since = 0;
  while (performance.now() - s < 400000) {
    const t = d().e028.tour.s;
    if (t >= 0) playing = true;
    // The control shows the time and a sign now, not the word "Finished": the tour is over when its clock stops for 10 s.
    if (t !== lastT) { lastT = t; since = performance.now(); }
    if (playing && t > 0 && performance.now() - since > 10000) break;
    await sleep(500);
  }
  const first = d().e028.samples.find((x) => x.tourS >= 0);
  const t0 = first ? first.ms : 0;
  return { label, opening: opening(), plan: d().e028.plan, finished: playing && lastT > 0, ...report(t0, performance.now(), d().e028.fetches.findIndex((f) => f.endMs >= t0), { queued: 0, started: 0 }) };
}
