/**
 * E050: the camera moves of the loading measurement, run in the demo's page (`?measure=1`) against `npm run serve:throttled`:
 *
 *   const { run } = await import("/scripts/e050-pan.js"); await run("label");
 *
 * Settles on Sasebo harbour (z15, pitch 60), resets the server's counts, jumps 12 times 1 s apart north-east over the town at z15.5
 * (about 700 m a step, bearing turning 3 degrees a step), then waits until the last view's set is complete and nothing is on its way
 * (at most 240 s). Returns the fetches, the bytes of tiles never handed to the layer, the most loads on their way, the time until the
 * view was complete, the cancelled loads, and the server's counts; `series` is [s, on their way, started] every 0.5 s.
 */
export async function run(label, opts = {}) {
  const d = window.dorayaki, m = d.map, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const server = opts.server ?? "http://127.0.0.1:8090";
  const last = () => d.e050.samples.at(-1);
  const quiet = async (max) => { const s = performance.now(); while (performance.now() - s < max) { const x = last(); if (x && x.inflight === 0 && x.done >= x.wanted) return; await sleep(200); } };
  m.jumpTo({ center: [129.722, 33.152], zoom: 15, bearing: 20, pitch: 60 });
  await sleep(500); await quiet(240000);
  await fetch(`${server}/stats`, { method: "POST" });
  const t0 = performance.now(), f0 = d.e028.fetches.length, s0 = d.e050.samples.length, c0 = { ...d.e050.cancelled };
  const n = opts.moves ?? 12, step = opts.stepMs ?? 1000;
  for (let i = 1; i <= n; i++) { m.jumpTo({ center: [129.722 + 0.006 * i, 33.152 + 0.004 * i], zoom: 15.5, bearing: 20 + 3 * i, pitch: 60 }); await sleep(step); }
  const tEnd = performance.now();
  let complete = NaN;
  while (performance.now() - tEnd < 240000) {
    const x = last();
    if (Number.isNaN(complete) && x.ms > tEnd && x.done >= x.wanted && x.wanted > 0) complete = x.ms - tEnd;
    if (x.inflight === 0 && !Number.isNaN(complete)) break;
    await sleep(200);
  }
  const tQuiet = performance.now();
  const fs = d.e028.fetches.slice(f0), ss = d.e050.samples.slice(s0);
  const st = await (await fetch(`${server}/stats`)).json();
  const allBytes = fs.reduce((a, f) => a + f.bytes, 0), shownBytes = fs.filter((f) => d.e050.shown.has(f.key)).reduce((a, f) => a + f.bytes, 0);
  const keys = new Set(fs.map((f) => f.key));
  return {
    label, fetches: fs.length, distinct: keys.size, MB: +(allBytes / 1e6).toFixed(1),
    neverShownMB: +((allBytes - shownBytes) / 1e6).toFixed(1), neverShownTiles: [...keys].filter((k) => !d.e050.shown.has(k)).length,
    maxInflight: Math.max(...ss.map((x) => x.inflight)), maxActive: Math.max(...ss.map((x) => x.active)), maxOldestS: +(Math.max(...ss.map((x) => x.oldestMs)) / 1000).toFixed(1),
    completeAfterMovesS: +(complete / 1000).toFixed(1), quietAfterMovesS: +((tQuiet - tEnd) / 1000).toFixed(1),
    cancelledQueued: d.e050.cancelled.queued - c0.queued, cancelledStarted: d.e050.cancelled.started - c0.started,
    server: { requests: st.requests, completed: st.completed, aborted: st.aborted, MB: +(st.bytesSent / 1e6).toFixed(1), abandonedMB: +(st.bytesAbandoned / 1e6).toFixed(1), maxOpen: st.maxOpen },
    series: ss.filter((_, i) => i % 5 === 0).map((x) => [+((x.ms - t0) / 1000).toFixed(1), x.inflight, x.active]),
  };
}
