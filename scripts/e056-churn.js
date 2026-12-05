/**
 * E056 (issue 123): the churn of a fixed camera script, run in the demo's page (`?measure=1`), against `npm run serve:throttled`:
 *
 *   const e = await import("/scripts/e056-churn.js");
 *   await e.run("label");   // E055's ten views in turn, each held until complete and then 10 s, then A <-> B three times
 *
 * `e.nudge(label)` turns each view by half a degree once it is complete (below).
 *
 * Returns, for each step, `dorayaki.churn.summary` over the step (fetches, fetched again, churn within 30 s of a drop, how tiles
 * left the drawn set, sets applied while the camera did not move, the most held and drawn), and the totals.
 */
import { A, B, VIEWS } from "./e055-reload.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function run(label, opts = {}) {
  const d = window.dorayaki, m = d.map;
  const complete = async (max = 180000) => {
    const s = performance.now();
    while (performance.now() - s < max) { const x = d.e050.samples.at(-1); if (x && x.inflight === 0 && x.wanted > 0 && x.done >= x.wanted) return; await sleep(200); }
  };
  const steps = [...VIEWS, ...[0, 1, 2].flatMap(() => [["back to A", A], ["to B", B]])];
  const start = performance.now(), out = [];
  for (const [name, view] of steps) {
    const t = performance.now();
    m.jumpTo(view);
    await sleep(300);
    await complete();
    await sleep(opts.holdMs ?? 10000);
    out.push({ name, ...d.churn.summary(t) });
  }
  return { label, size: [m.getCanvas().clientWidth, m.getCanvas().clientHeight], steps: out, total: d.churn.summary(start) };
}

/**
 * E055's ten views, each held until complete, then the bearing turned by half a degree: all but the same view, chosen again once the
 * sizes of its tiles are known. What the second choice takes back is what a camera "at rest" loses at its next small move.
 */
export async function nudge(label, opts = {}) {
  const d = window.dorayaki, m = d.map;
  const complete = async (max = 180000) => {
    const s = performance.now();
    while (performance.now() - s < max) { const x = d.e050.samples.at(-1); if (x && x.inflight === 0 && x.wanted > 0 && x.done >= x.wanted) return; await sleep(200); }
  };
  const drawn = () => +((d.churn.events.sets.at(-1)?.bytes ?? 0) / 1e6).toFixed(2);
  const out = [];
  for (const [name, view] of VIEWS) {
    m.jumpTo(view);
    await sleep(300); await complete(); await sleep(opts.holdMs ?? 5000);
    const before = drawn(), t = performance.now();
    m.jumpTo({ ...view, bearing: view.bearing + 0.5 });
    await sleep(300); await complete(); await sleep(opts.holdMs ?? 5000);
    const s = d.churn.summary(t);
    out.push({ name, beforeMB: before, afterMB: drawn(), takenBack: s.takenBack, fetches: s.fetches, leftCoarser: s.leftCoarser, leftFiner: s.leftFiner, leftGone: s.leftGone });
  }
  return { label, size: [m.getCanvas().clientWidth, m.getCanvas().clientHeight], steps: out };
}

/** E061: each of E055's ten views, held until complete, then 120 repaints timed (`dorayaki.measureFrames`): median interval and what was drawn. */
export async function frames(label, opts = {}) {
  const d = window.dorayaki, m = d.map;
  const complete = async (max = 180000) => {
    const s = performance.now();
    while (performance.now() - s < max) { const x = d.e050.samples.at(-1); if (x && x.inflight === 0 && x.wanted > 0 && x.done >= x.wanted) return; await sleep(200); }
  };
  const out = [];
  for (const [name, view] of VIEWS) {
    m.jumpTo(view);
    await sleep(300); await complete(); await sleep(opts.holdMs ?? 3000);
    const f = await d.measureFrames(opts.frames ?? 120);
    out.push({ name, drawnMB: +((d.churn.events.sets.at(-1)?.bytes ?? 0) / 1e6).toFixed(2), splats: f.drawnSurfels, frameMs: +f.medianFrameMs.toFixed(1), layerCpuMs: +f.medianLayerCpuMs.toFixed(2) });
  }
  return { label, size: [m.getCanvas().clientWidth, m.getCanvas().clientHeight], steps: out };
}
