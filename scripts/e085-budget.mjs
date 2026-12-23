/**
 * E085: the splat budget that follows the frame time (`?frame=`), against the fixed budget, over a camera that pans.
 *
 *   node scripts/e085-budget.mjs <demo base url> <out json> [--fixture nagasaki-local] [--camera zoom/lat/lng/bearing/pitch]
 *     [--frame 33,16,none] [--look soft] [--seconds 60] [--speed 0.00002] [--size 1920x1080] [--shots <dir>]
 *
 * A headless Chromium-family browser (BROWSER, default Brave) with an empty profile, as render-views.mjs, one page load a setting. After the view
 * has settled the camera moves east by `--speed` degrees of longitude a step (every animation frame) for `--seconds`; every 250 ms the budget
 * (`dorayaki.frameBudget`), what the layer drew, and the GPU time of the layer's frames since the last sample are recorded; the budget is
 * recorded from the page's start too (`start`: while the view settles), and the churn of the whole run (`dorayaki.churn.summary`, E056).
 * `--shots <dir>`: a PNG of the canvas when the view first settles and again when it has settled after the pan (`<frame>-start.png`, `<frame>-end.png`).
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : fallback; };
const fixture = opt("fixture", "nagasaki-local");
const camera = opt("camera", "15.5/33.152/129.722/20/60");
const settings = opt("frame", "none,33").split(",");
const look = opt("look", "soft");
const seconds = Number(opt("seconds", "60")), speed = Number(opt("speed", "0.00002"));
const [width, height] = opt("size", "1920x1080").split("x").map(Number);
const shotsDir = opt("shots", "");
const [base, out] = args;
const browser = process.env.BROWSER ?? "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pageScenario(seconds, speed, shots) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const t00 = performance.now();
  while (!window.dorayaki?.layer?.lastDraw) { if (performance.now() - t00 > 180000) throw new Error("nothing drawn in 3 minutes"); await sleep(50); }
  const d = window.dorayaki, m = d.map;
  let gpu = [];
  const hook = (layer) => { const inner = layer.onGpuFrame; layer.onGpuFrame = (ms, n) => { gpu.push([ms, n]); inner?.(ms, n); }; };
  hook(d.layer);
  const sample = (t0) => {
    const g = gpu; gpu = [];
    const ms = g.map((x) => x[0]).sort((a, b) => a - b);
    const draw = d.layer.lastDraw, fb = d.frameBudget, s = d.e050.samples.at(-1);
    return { t: +((performance.now() - t0) / 1000).toFixed(2), budget: fb?.splats ?? null, ns: fb?.nsPerSplat ? +fb.nsPerSplat.toFixed(2) : null, active: fb?.active ?? false,
      drawn: draw.surfels, tiles: draw.tiles, frames: g.length, gpuMedian: ms.length ? +ms[Math.floor(ms.length / 2)].toFixed(2) : null, gpuMax: ms.length ? +ms.at(-1).toFixed(2) : null,
      splatsPerFrame: g.length ? Math.round(g.reduce((a, x) => a + x[1], 0) / g.length) : null, inflight: s?.inflight ?? null, wanted: s?.wanted ?? null, done: s?.done ?? null };
  };
  const settle = async (rows, t0) => {
    let still = 0, last = "";
    const start = performance.now();
    while (still < 25) {
      await sleep(200);
      rows?.push(sample(t0));
      const s = d.e050.samples.at(-1);
      const complete = !s || (s.inflight === 0 && s.wanted > 0 && s.done >= s.wanted);
      const now = `${d.layer.lastDraw.tiles}/${d.layer.lastDraw.surfels}`;
      still = complete && m.loaded() && m.areTilesLoaded() && now === last ? still + 1 : 0;
      last = now;
      if (performance.now() - start > 240000) return false;
    }
    return true;
  };
  const shot = () => { m.redraw(); m.redraw(); return m.getCanvas().toDataURL("image/png"); };
  const startRows = [];
  const tStart = performance.now();
  const settled = await settle(startRows, tStart);
  const out = { settled, start: startRows, startBudget: d.frameBudget };
  if (shots) out.startShot = shot();
  const rows = [];
  const t0 = performance.now();
  let stop = false;
  const c0 = m.getCenter();
  const step = () => { if (stop) return; m.jumpTo({ center: [c0.lng + speed * ((performance.now() - t0) / 16.7), c0.lat] }); requestAnimationFrame(step); };
  requestAnimationFrame(step);
  while (performance.now() - t0 < seconds * 1000) { await sleep(250); rows.push(sample(t0)); }
  stop = true;
  out.rows = rows;
  const endRows = [];
  out.settledEnd = await settle(endRows, t0);
  out.end = endRows;
  out.endBudget = d.frameBudget;
  if (shots) out.endShot = shot();
  out.churn = d.churn ? d.churn.summary(t0 - 0) : null;
  out.gpu = d.layer.gpu;
  out.userAgent = navigator.userAgent;
  return out;
}

const profile = mkdtempSync(join(tmpdir(), "e085-"));
const child = spawn(browser, ["--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", `--window-size=${width},${height}`,
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const results = {};
try {
  const port = await new Promise((resolve, reject) => {
    let text = "";
    child.stderr.on("data", (d) => { text += d; const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(text); if (m) resolve(Number(m[1])); });
    child.on("exit", (code) => reject(new Error(`browser exited (${code}): ${text.slice(-500)}`)));
    setTimeout(() => reject(new Error("browser did not start in 30 s")), 30000);
  });
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  const errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((resolve) => { waiting.set(++id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  for (const frame of settings) {
    const url = `${base}?fixture=${fixture}&mixed=1&measure=1&look=${look}${frame === "none" ? "" : `&frame=${frame}`}#map=${camera}`;
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url });
    await sleep(1500);
    const r = await send("Runtime.evaluate", { expression: `(${pageScenario})(${seconds}, ${speed}, ${Boolean(shotsDir)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails || r.error) { console.log(frame, "failed", JSON.stringify(r.result?.exceptionDetails?.exception?.description ?? r.error)); continue; }
    const value = r.result.result.value;
    if (shotsDir) {
      mkdirSync(shotsDir, { recursive: true });
      for (const k of ["start", "end"]) {
        const data = value[`${k}Shot`];
        if (data) writeFileSync(join(shotsDir, `${frame}-${k}.png`), Buffer.from(data.slice(data.indexOf(",") + 1), "base64"));
        delete value[`${k}Shot`];
      }
    }
    results[frame] = { url, ...value, errors: errors.splice(0) };
    const rows = results[frame].rows, drawn = rows.map((x) => x.drawn).sort((a, b) => a - b);
    console.log(frame, "drawn median", drawn[Math.floor(drawn.length / 2)], "budget last", rows.at(-1).budget, "ns", rows.at(-1).ns, "gpuMedian", rows.map((x) => x.gpuMedian).filter(Boolean).sort((a, b) => a - b)[Math.floor(rows.length / 2)]);
    writeFileSync(out, JSON.stringify(results, null, 1));
  }
  ws.close();
} finally {
  child.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
