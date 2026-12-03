/**
 * E050 over the origin: one ordinary viewing, not a load test, run in the demo's page (`?fixture=nagasaki&measure=1&cold=1`, with
 * `&inflight=0` for the loading before E050):
 *
 *   const { run } = await import("/scripts/e050-view.js"); await run("label");
 *
 * Waits for the opening view, then moves as a person panning might: 6 jumps 3 s apart east over Sasebo (about half a screen each, z15),
 * and waits until the last view is complete. It stops moving if more than `stopAt` (80) loads are started at once. Returns the tile
 * loads that arrived, their time from asked to read (`e028.fetches`), how many loads of the page overlapped each one's start, the time
 * until the opening and the last view were complete, and the cancel counts. Where the origin sends `Timing-Allow-Origin` (stars, since
 * 2026-12-04), `waitMs` is Resource Timing's time to first byte and `receiveMs` the rest to the last byte, with the bytes on the wire.
 * A page cannot read Cloudflare's `cf-cache-status`; with `?cold=1` every tile is asked with a query no cache has seen, so a miss.
 */
export async function run(label, opts = {}) {
  const d = window.dorayaki, m = d.map, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const last = () => d.e050.samples.at(-1);
  const complete = async (since, max = 120000) => {
    const s = performance.now();
    while (performance.now() - s < max) {
      const x = last();
      if (x && x.ms > since && x.wanted > 0 && x.done >= x.wanted && x.inflight === 0) return d.e050.samples.find((y) => y.ms > since && y.wanted === x.wanted && y.done >= y.wanted).ms;
      await sleep(200);
    }
    return NaN;
  };
  const opening = await complete(0);
  await sleep(2000);
  let stopped = false, lastMove = performance.now();
  for (let i = 1; i <= (opts.moves ?? 6) && !stopped; i++) {
    m.jumpTo({ center: [129.722 + 0.004 * i, 33.157 + 0.001 * i], zoom: 15, bearing: 20, pitch: 60 });
    lastMove = performance.now();
    for (let k = 0; k < 30; k++) { await sleep(100); if (last().active > (opts.stopAt ?? 80)) { stopped = true; break; } }
  }
  const done = await complete(lastMove + 200);
  const f = d.e028.fetches;
  const dur = f.map((x) => x.endMs - x.startMs).sort((a, b) => a - b);
  const together = f.map((x) => f.filter((y) => y.startMs <= x.startMs && y.endMs > x.startMs).length).sort((a, b) => a - b);
  const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  const share = (p) => +(dur.filter(p).length / dur.length).toFixed(3);
  // Responses with a body whose timing the origin lets the page read (an aborted or unreadable one has no first byte or no bytes).
  const seen = d.e050.timing.filter((t) => t.ttfbMs >= 0 && t.bytes > 1000);
  const spread = (a) => { const v = [...a].sort((x, y) => x - y); return v.length ? { mean: Math.round(v.reduce((p, x) => p + x, 0) / v.length), median: q(v, 0.5), p90: q(v, 0.9), max: q(v, 1) } : null; };
  return {
    label, at: new Date().toISOString(), stopped, loads: f.length, MB: +(f.reduce((a, x) => a + x.bytes, 0) / 1e6).toFixed(1),
    openingCompleteS: +(opening / 1000).toFixed(1), lastCompleteAfterMoveS: +((done - lastMove) / 1000).toFixed(1),
    maxInflight: Math.max(...d.e050.samples.map((x) => x.inflight)), maxStarted: Math.max(...d.e050.samples.map((x) => x.active)),
    together: { median: q(together, 0.5), max: q(together, 1) },
    ms: { mean: Math.round(dur.reduce((a, b) => a + b, 0) / dur.length), median: q(dur, 0.5), p90: q(dur, 0.9), max: q(dur, 1) },
    shareOver1s: share((x) => x > 1000), shareWithin250ms: share((x) => x <= 250),
    timed: seen.length, waitMs: spread(seen.map((t) => t.ttfbMs)), receiveMs: spread(seen.map((t) => t.endMs - t.startMs - t.ttfbMs)),
    waitOver1s: seen.length ? +(seen.filter((t) => t.ttfbMs > 1000).length / seen.length).toFixed(3) : null,
    wireMB: +(seen.reduce((a, t) => a + t.bytes, 0) / 1e6).toFixed(1),
    cancelled: d.e050.cancelled,
  };
}
