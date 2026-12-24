/**
 * E064: the fixed views of the rendering work, each captured in every look from the same camera, and the time of a frame there.
 *
 *   node scripts/render-views.mjs <demo base url> <out dir> [--looks flat,soft] [--views name,name] [--shots] [--frames]
 *     [--size 1920x1080] [--dpr 1] [--rounds 3] [--per-round 30] [--alias a=b,...] [--query flags]
 *
 * A headless Chromium-family browser (BROWSER, default Brave) with an empty profile, driven over the DevTools protocol, one page
 * load a view; the looks are switched on the layer without a reload, so they draw the same set of tiles from the same camera.
 * `--shots` writes `<view>-<look>.png` of the map's canvas (no panels). `--frames` times frames: a synchronous `map.redraw()`
 * followed by a one-pixel `readPixels`, which waits for the GPU, so the number is not capped by the display's refresh; the looks
 * and the map without the splats (`none`) take turns over `--rounds` rounds. GPU time of the layer's draw calls is recorded
 * too where the browser has timer queries. E074: in `--frames`, a look may carry `@extent=<factor>` (0.001: the same splats under a
 * pixel, so the geometry's cost alone) and `@count=<fraction>` (that share of each tile's splats). Without both flags, both are done. Results go to `<out dir>/results.json`.
 *
 * The page must be the dev page of this repository, with the local tilesets its views name (documents/rendering.md).
 */
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { loadavg, tmpdir } from "node:os";
import { join } from "node:path";

/** `camera` goes into the address (`#map=zoom/lat/lng/bearing/pitch`); `move` is applied to the fixture's own start view. */
const VIEWS = [
  { name: "bridge", fixture: "bridge" },
  { name: "bridge-low", fixture: "bridge", move: { zoom: 19.2, pitch: 80, bearing: 60 } },
  { name: "overhang-low", fixture: "overhang", move: { zoom: 19, pitch: 75, bearing: 60 } },
  { name: "boundary", fixture: "boundary" },
  { name: "sasebo-harbour", fixture: "nagasaki-local", camera: "14.25/33.152/129.722/20/60" },
  { name: "sasebo-close", fixture: "nagasaki-local", camera: "17.5/33.1648/129.7222/-30/60" },
  { name: "inasa-slope", fixture: "nagasaki-local", camera: "16.2/32.753/129.8505/-70/65" },
  { name: "inasa-close", fixture: "nagasaki-local", camera: "18/32.7525/129.8515/-70/60" },
  { name: "bern-bridge", fixture: "bern", camera: "17.2/46.944/7.4478/20/62" },
  { name: "bern-bridge-close", fixture: "bern", camera: "18.3/46.9453/7.4474/75/72" },
  { name: "rotterdam", fixture: "ahn-37hn1", camera: "16.5/51.9166/4.4497/20/60" },
  { name: "rotterdam-close", fixture: "ahn-37hn1", camera: "18/51.9166/4.4497/-40/62" },
];

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
const looks = opt("looks", "flat,soft").split(",");
const only = opt("views", "");
const [width, height] = opt("size", "1920x1080").split("x").map(Number);
const dpr = Number(opt("dpr", "1")); // E074: device pixel ratio (2: a Retina display, four times the pixels of the same view)
const rounds = Number(opt("rounds", "3")), perRound = Number(opt("per-round", "30"));
let shots = flag("shots"), frames = flag("frames");
// `--published`: the page serves the published tile addresses (built with __DORAYAKI_SITE__), for when the local builds are not at hand.
const published = flag("published");
const order = flag("order"); // E068: draw-order dependence of each look
const sway = Number(opt("sway", "0")); // E068: time the frames of a camera turning by this many degrees
const PUBLISHED = { "nagasaki-local": "nagasaki" };
// `--alias nagasaki-local=pmtiles-local`: the page address of a fixture where the local build is not at hand; `--query mixed=1`: more address flags.
const alias = Object.fromEntries(opt("alias", "").split(",").filter(Boolean).map((kv) => kv.split("=")));
const extraQuery = opt("query", "");
if (!shots && !frames && !process.argv.includes("--order")) shots = frames = true;
const [base, out] = args;
if (!base || !out) { console.error("usage: node scripts/render-views.mjs <demo base url> <out dir> [--looks a,b] [--views a,b] [--shots] [--frames]"); process.exit(1); }
const views = only ? VIEWS.filter((v) => only.split(",").includes(v.name)) : VIEWS;
const browser = process.env.BROWSER ?? "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs in the page: waits until the view holds every tile it wants and the map is idle. */
async function pageSettle(move) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const start = performance.now();
  while (!window.dorayaki?.layer?.lastDraw) { if (performance.now() - start > 180000) throw new Error("nothing drawn in 3 minutes"); await sleep(200); }
  const d = window.dorayaki, m = d.map;
  if (move) m.jumpTo(move);
  let still = 0, last = "";
  while (still < 25) {
    await sleep(200);
    const s = d.e050.samples.at(-1);
    const complete = !s || (s.inflight === 0 && s.wanted > 0 && s.done >= s.wanted);
    const draw = d.layer.lastDraw;
    const now = `${draw.tiles}/${draw.surfels}/${m.getZoom().toFixed(4)}/${m.getCenterElevation().toFixed(1)}`;
    still = complete && m.loaded() && m.areTilesLoaded() && now === last ? still + 1 : 0;
    last = now;
    if (performance.now() - start > 240000) return { settled: false, ...state() };
  }
  return { settled: true, ...state() };
  function state() {
    const c = m.getCenter(), canvas = m.getCanvas();
    return {
      center: [+c.lng.toFixed(6), +c.lat.toFixed(6)], zoom: +m.getZoom().toFixed(3), pitch: +m.getPitch().toFixed(1), bearing: +m.getBearing().toFixed(1),
      elevation: +m.getCenterElevation().toFixed(1), canvas: [canvas.width, canvas.height], tiles: d.layer.lastDraw.tiles, splats: d.layer.lastDraw.surfels,
      gpu: d.layer.gpu, userAgent: navigator.userAgent,
    };
  }
}

function pageShot(spec) {
  const m = window.dorayaki.map, layer = window.dorayaki.layer;
  // A look is `flat`, `soft` or `surface`, optionally with layer settings: `surface@eps=0.2@w=3` (surfaceEps, surfaceFalloff).
  const [look, ...settings] = spec.split("@");
  layer.look = look;
  const names = { eps: "surfaceEps", w: "surfaceFalloff", lowpass: "lowPass", edl: "edl" };
  layer.lowPass = 0; // E091: a look says its own
  layer.edl = 0;
  for (const kv of settings) { const [k, v] = kv.split("="); layer[names[k] ?? k] = Number(v); }
  m.redraw();
  m.redraw();
  return m.getCanvas().toDataURL("image/png");
}

/**
 * E068: does the picture depend on the order the tiles are drawn in? Each look is drawn with the layer's tiles in their order and
 * reversed; the share of pixels that change (and by how much) is the answer. A second drawing in the same order says what changes anyway.
 */
function pageOrder(looks) {
  const m = window.dorayaki.map, layer = window.dorayaki.layer;
  const gl = m.getCanvas().getContext("webgl2"), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
  const frame = () => { m.redraw(); const px = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); return px; };
  const diff = (a, b) => {
    let changed = 0, big = 0, max = 0;
    for (let i = 0; i < a.length; i += 4) {
      const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
      if (d > 0) changed++;
      if (d > 8) big++;
      if (d > max) max = d;
    }
    return { changedPct: +((100 * changed) / (w * h)).toFixed(3), over8Pct: +((100 * big) / (w * h)).toFixed(3), max };
  };
  const out = {};
  for (const spec of looks) {
    layer.look = spec.split("@")[0];
    frame();
    const a = frame(), again = frame();
    layer.tiles.reverse();
    const b = frame();
    layer.tiles.reverse();
    out[spec] = { sameOrder: diff(a, again), reversed: diff(a, b) };
  }
  return out;
}

async function pageFrames(looks, rounds, perRound, sway) {
  const m = window.dorayaki.map, layer = window.dorayaki.layer;
  // E074 settings besides the layer's own: `extent=` multiplies the viewer's extent (0.001: splats under a pixel, so almost no fragments),
  // `count=` draws that fraction of every tile's splats (the first ones in stored order). Each look starts from the viewer's values.
  const base = { extent: layer.extent, lowPass: layer.lowPass, edl: layer.edl };
  const applyLook = (layer, spec) => {
    const [look, ...settings] = spec.split("@");
    layer.look = look;
    layer.extent = base.extent;
    layer.lowPass = base.lowPass;
    layer.edl = base.edl;
    for (const t of layer.tiles) { t.fullLevels ??= t.levels; t.levels = t.fullLevels; }
    const names = { eps: "surfaceEps", w: "surfaceFalloff", lowpass: "lowPass", edl: "edl" };
    for (const kv of settings) {
      const [k, v] = kv.split("=");
      if (k === "extent") layer.extent = base.extent * Number(v);
      else if (k === "count") for (const t of layer.tiles) t.levels = [Math.floor(t.fullLevels.reduce((a, b) => a + b, 0) * Number(v))];
      else layer[names[k] ?? k] = Number(v);
    }
  };
  const gl = m.getCanvas().getContext("webgl2");
  const ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
  const pixel = new Uint8Array(4);
  const render = layer.render;
  let queries; // the timer queries of the frame being drawn, one for each of the layer's calls (prerender, render)
  const timed = (call) => function (...a) {
    if (!ext || !queries) return call.apply(this, a);
    const q = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    call.apply(this, a);
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    queries.at(-1).push(q);
  };
  layer.render = timed(render);
  const modes = [...looks, "none"];
  const times = Object.fromEntries(modes.map((k) => [k, []])), gpu = Object.fromEntries(modes.map((k) => [k, []])), cpu = Object.fromEntries(modes.map((k) => [k, []]));
  // `sway` degrees: the camera turns back and forth by that much, a new bearing every frame, so the frames of a moving camera are timed.
  const bearing = m.getBearing();
  let step = 0;
  const draw = () => {
    if (sway) m.jumpTo({ bearing: bearing + sway * Math.sin((2 * Math.PI * step++) / 30) });
    m.redraw();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  };
  const wrapped = layer.render;
  for (let r = 0; r < rounds; r++) {
    for (const mode of modes) {
      if (mode === "none") layer.render = () => {};
      else { layer.render = wrapped; applyLook(layer, mode); if (layer.prerender) layer.prerender = timed(layer.prerender); }
      if (mode === "none") applyLook(layer, "flat"); // no offscreen pass either
      for (let i = 0; i < 5; i++) draw();
      queries = [];
      for (let i = 0; i < perRound; i++) {
        queries.push([]);
        const t = performance.now();
        draw();
        times[mode].push(performance.now() - t);
        if (mode !== "none") cpu[mode].push(layer.lastRenderMs);
        // A moving camera makes the map ask for frames of its own; yielding here would let one run and be timed with the next draw.
        if (!sway) await new Promise((res) => setTimeout(res, 0));
      }
      const pending = queries;
      queries = undefined;
      await new Promise((res) => setTimeout(res, 200));
      if (ext && !gl.getParameter(ext.GPU_DISJOINT_EXT)) {
        for (const frame of pending) {
          if (frame.length && frame.every((q) => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE))) gpu[mode].push(frame.reduce((n, q) => n + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6, 0));
        }
      }
      for (const q of pending.flat()) gl.deleteQuery(q);
    }
  }
  layer.render = render;
  applyLook(layer, "flat");
  if (sway) m.jumpTo({ bearing });
  const at = (a, p) => (a.length ? +[...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))].toFixed(2) : null);
  return Object.fromEntries(modes.map((k) => [k, { frames: times[k].length, medianMs: at(times[k], 0.5), p90Ms: at(times[k], 0.9), layerCpuMs: at(cpu[k], 0.5), layerGpuMs: at(gpu[k], 0.5), gpuSamples: gpu[k].length }]));
}

mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "render-views-"));
const child = spawn(browser, ["--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", `--window-size=${width},${height}`,
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let results = {};
try { results = JSON.parse(readFileSync(join(out, "results.json"), "utf8")); } catch { /* a new directory */ }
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
  let errors = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((resolve) => { waiting.set(++id, resolve); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (fn, ...a) => {
    const r = await send("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(a)})`, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails || r.error) throw new Error(JSON.stringify(r.result?.exceptionDetails?.exception?.description ?? r.error));
    return r.result.result.value;
  };
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: dpr, mobile: false });
  for (const v of views) {
    errors = [];
    const url = `${base}?fixture=${alias[v.fixture] ?? ((published && PUBLISHED[v.fixture]) || v.fixture)}&measure=1${extraQuery ? `&${extraQuery}` : ""}${v.camera ? `#map=${v.camera}` : ""}`;
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url });
    await sleep(1500);
    try {
      const state = await run(pageSettle, v.move ?? null);
      const result = { url, ...results[v.name], state, errors };
      if (shots) {
        for (const look of looks) {
          const data = await run(pageShot, look);
          writeFileSync(join(out, `${v.name}-${look.replace(/[@=]/g, "_")}.png`), Buffer.from(data.slice(data.indexOf(",") + 1), "base64"));
        }
      }
      if (order) result.order = await run(pageOrder, looks);
      if (frames) {
        const loadBefore = +loadavg()[0].toFixed(2);
        result.frames = await run(pageFrames, looks, rounds, perRound, sway);
        result.load = [loadBefore, +loadavg()[0].toFixed(2)];
      }
      results[v.name] = result;
      console.log(v.name, JSON.stringify({ settled: state.settled, tiles: state.tiles, splats: state.splats, canvas: state.canvas, order: result.order, frames: result.frames, errors: errors.length }));
    } catch (e) {
      console.log(v.name, "failed:", e.message, errors.join("; ").slice(0, 500));
    }
    writeFileSync(join(out, "results.json"), JSON.stringify(results, null, 1));
  }
  ws.close();
} finally {
  const gone = new Promise((r) => child.once("exit", r));
  child.kill();
  await Promise.race([gone, sleep(5000)]);
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch (e) { console.error(`profile left behind: ${e.message}`); }
}
