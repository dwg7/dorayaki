/**
 * E056 (issue 123): the churn of a fixed camera script, run in the demo's page (`?measure=1`), against `npm run serve:throttled`:
 *
 *   const e = await import("/scripts/e056-churn.js");
 *   await e.run("label");   // E055's ten views in turn, each held until complete and then 10 s, then A <-> B three times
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
