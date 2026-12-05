/**
 * E055: runs one function of scripts/e055-reload.js in a headless Chromium-family browser over the DevTools protocol, so the runs
 * are scripted and do not depend on a pane being on screen (a hidden pane gets one animation frame a second).
 *
 *   BROWSER=<executable> node scripts/e055-run.mjs <page url> <function> '<options json>' [--runs n] [--out file.json]
 *     [--module /scripts/e056-churn.js] [--size 1920x1080]
 *
 * `--module` names another script with such functions, `--size` the window (default 1024 x 768).
 * Each run is a new browser with an empty profile (so an empty HTTP cache) in a temporary directory, removed afterwards. `BROWSER`
 * defaults to Brave.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const runs = Number(opt("runs", "1")), out = opt("out", ""), module = opt("module", "/scripts/e055-reload.js");
const [width, height] = opt("size", "1024x768").split("x").map(Number);
const [url, fn, options = "{}"] = args;
if (!url || !fn) { console.error("usage: node scripts/e055-run.mjs <page url> <function> '<options json>' [--runs n] [--out file.json]"); process.exit(1); }
const browser = process.env.BROWSER ?? "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function once(label) {
  const profile = mkdtempSync(join(tmpdir(), "e055-"));
  const child = spawn(browser, ["--headless=new", `--user-data-dir=${profile}`, "--remote-debugging-port=0", `--window-size=${width},${height}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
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
    const waiting = new Map(), errors = [];
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
      else if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    };
    const send = (method, params = {}) => new Promise((resolve) => { waiting.set(++id, resolve); ws.send(JSON.stringify({ id, method, params })); });
    const evaluate = async (expression) => {
      const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails || r.error) throw new Error(JSON.stringify(r.result?.exceptionDetails?.exception?.description ?? r.error));
      return r.result.result.value;
    };
    await send("Runtime.enable");
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await send("Page.navigate", { url });
    for (let i = 0; ; i++) {
      await sleep(500);
      if (await evaluate("!!window.dorayaki && window.dorayaki.deliveries.length > 0").catch(() => false)) break;
      if (i > 360) throw new Error(`the page delivered no tiles in 3 minutes: ${errors.join("; ")}`);
    }
    const result = await evaluate(`import(${JSON.stringify(module)}).then((e) => e[${JSON.stringify(fn)}](${JSON.stringify(label)}, ${options}))`);
    const gpu = await evaluate("window.dorayaki.layer.gpu");
    ws.close();
    return { ...result, gpu, errors };
  } finally {
    const gone = new Promise((r) => child.once("exit", r));
    child.kill();
    await Promise.race([gone, sleep(5000)]);
    // The browser's helpers may still be writing into the profile: leaving it in the temporary directory must not lose the run.
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch (e) { console.error(`profile left behind: ${e.message}`); }
  }
}

const results = [];
for (let i = 1; i <= runs; i++) {
  results.push(await once(`${fn} ${i}`));
  console.log(JSON.stringify(results.at(-1)));
  if (out) writeFileSync(out, JSON.stringify(results, null, 1));
}
