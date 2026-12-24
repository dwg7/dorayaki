// The pictures of the entry page (demo/thumbs/<name>.jpg, copied to docs/thumbs/ by npm run site): one view each of the published site in
// headless Brave, without the viewer's panels, controls and basemap labels.
//   node scripts/thumbs.mjs [name ...]   # BROWSER=<path>, BASE=<viewer.html address>
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const BROWSER = process.env.BROWSER ?? "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const BASE = process.env.BASE ?? "https://dwg7.unopengis.org/dorayaki/viewer.html";
/** name: [place, camera (zoom/lat/lng/bearing/pitch) or nothing for the place's own start view]. `tour-<name>` is a tour's picture. */
const VIEWS = {
  hero: ["nagasaki", "15.6/33.1665/129.7215/10/63"],
  nagasaki: ["nagasaki", "15.6/32.744/129.872/-30/60"],
  kawazu: ["kawazu", ""],
  "ueno-akiba": ["ueno-akiba", ""],
  "ahn-37hn1": ["ahn-37hn1", "15.6/51.9225/4.479/20/55"],
  "hk-central": ["hk-central", ""],
  bern: ["bern", ""],
  "nyc-midtown": ["nyc-midtown", ""],
  "tour-nagasaki-shipyards": ["nagasaki", "15.8/32.7405/129.8575/-70/62"],
  "tour-unzen": ["nagasaki", "14.2/32.757/130.305/-85/68"],
  "tour-nagasaki-all": ["nagasaki", "9.6/32.95/129.8/0/45"],
  "tour-sasebo": ["sasebo", "14.8/33.172/129.722/-20/55"],
  "tour-kawazu-loop": ["kawazu", "17.4/34.7917/138.9392/40/66"],
  "tour-nyc-1st-avenue": ["nyc-midtown", "15.9/40.7505/-73.9690/29/68"],
  "tour-radio-department": ["ueno-akiba", "16.2/35.7040/139.7740/-10/62"],
};
// The panels go and the map takes the window.
const BARE = "#ui-shell{--ui-left:0px!important;--ui-bottom:0px!important}#ui-left,#ui-bottom,#place-panel,details,#panel,.maplibregl-control-container{display:none!important}";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(VIEWS);
for (const name of names) {
  const [place, camera] = VIEWS[name];
  const [width, height] = name === "hero" ? [1280, 640] : [640, 400];
  const url = `${BASE}?fixture=${place}${camera ? `#map=${camera}` : ""}`;
  const profile = mkdtempSync(join(tmpdir(), "thumbs-"));
  const child = spawn(BROWSER, ["--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", `--window-size=${width},${height}`, "--no-first-run", "--disable-extensions", "--disable-sync", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  try {
    const port = await new Promise((res, rej) => { let t = ""; child.stderr.on("data", (d) => { t += d; const m = /ws:\/\/127\.0\.0\.1:(\d+)\//.exec(t); if (m) res(Number(m[1])); }); setTimeout(() => rej(new Error("no browser")), 30000); });
    let page; for (let k = 0; k < 50 && !page; k++) { await sleep(200); page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page"); }
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    let id = 0; const wait = new Map();
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); } };
    const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result?.result?.value;
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await send("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("DOMContentLoaded",()=>document.head.append(Object.assign(document.createElement("style"),{textContent:${JSON.stringify(BARE)}})))` });
    await send("Page.navigate", { url });
    let last = -1, same = 0, i = 0;
    for (; i < 180 && same < 10; i++) { await sleep(1000); const n = (await evaluate("window.dorayaki?.deliveries.length")) ?? 0; same = n === last && n > 0 ? same + 1 : 0; last = n; }
    // No names on the pictures: the basemap's labels are not part of the data.
    await evaluate("(() => { const m = window.dorayaki?.map; for (const l of m?.getStyle().layers ?? []) if (l.type === 'symbol') m.setLayoutProperty(l.id, 'visibility', 'none'); })()");
    await sleep(2500);
    const shot = await send("Page.captureScreenshot", { format: "jpeg", quality: 74 });
    writeFileSync(join("demo/thumbs", `${name}.jpg`), Buffer.from(shot.result.data, "base64"));
    console.log(name, "tiles", last, "seconds", i);
    ws.close();
  } finally {
    const gone = new Promise((r) => child.once("exit", r)); child.kill(); await Promise.race([gone, sleep(5000)]);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch { /* left in the temporary directory */ }
  }
}
