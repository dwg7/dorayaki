/**
 * E055 (issue 106): what the viewer fetches and uploads again when the camera comes back, run in the demo's page (`?measure=1`),
 * against `npm run serve:throttled`:
 *
 *   const e = await import("/scripts/e055-reload.js");
 *   await e.roundTrip("label");   // items 1 and 4: A -> B -> A, `trips` times
 *   await e.still("label");       // item 3: sets applied while the camera does not move
 *   await e.sizes("label");       // item 2: tiles and bytes of a list of views, and of each view with the one before it
 *   await e.backAndForth("label"); // item 6: quick A <-> B; aborted and re-fetched tiles come from the server's log (--log)
 *
 * No change to the page's code: the layer's applyPending and a few methods of its WebGL context are wrapped on the instances, so the
 * same script measures the demo before and after each change. An upload is a tile whose buffers object the layer has not drawn
 * before (a re-upload when the same address had buffers earlier in the page); a fetch is an entry of `dorayaki.e028.fetches`
 * (a re-fetch when the address was fetched earlier in the page). `applyMs` is the main thread's time in applyPending, `finishMs`
 * the part of it spent in gl.finish. Frame gaps are the intervals between animation frames: the pane must be visible.
 */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const addr = (t) => `${t.z}/${t.x}/${t.y}`;
const sum = (a) => a.reduce((n, x) => n + x, 0);
const round = (x, d = 1) => +x.toFixed(d);
const quantile = (a, p) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(p * a.length))] : 0);

export const A = { center: [129.722, 33.152], zoom: 15, bearing: 20, pitch: 60 }; // Sasebo harbour, E050's opening
export const B = { center: [129.736, 33.159], zoom: 15, bearing: 20, pitch: 60 }; // about 1.5 km north-east: part of A stays in view
export const VIEWS = [
  ["sasebo z14", { center: [129.722, 33.157], zoom: 14, bearing: 20, pitch: 60 }],
  ["sasebo z15", A],
  ["sasebo z15 east", B],
  ["sasebo z16", { center: [129.722, 33.157], zoom: 16, bearing: 20, pitch: 60 }],
  ["sasebo z17", { center: [129.722, 33.162], zoom: 17, bearing: -30, pitch: 60 }],
  ["nagasaki z14", { center: [129.870, 32.745], zoom: 14, bearing: 0, pitch: 60 }],
  ["nagasaki z15", { center: [129.870, 32.745], zoom: 15, bearing: 0, pitch: 60 }],
  ["nagasaki z15 north", { center: [129.870, 32.756], zoom: 15, bearing: 0, pitch: 60 }],
  ["nagasaki z16", { center: [129.870, 32.745], zoom: 16, bearing: 40, pitch: 60 }],
  ["nagasaki z17", { center: [129.874, 32.744], zoom: 17, bearing: 40, pitch: 60 }],
];

let probe;
/** Wrap the layer and its context once; returns the page-long record. */
function instrument() {
  if (probe) return probe;
  const d = window.dorayaki, m = d.map, layer = d.layer, gl = m.getCanvas().getContext("webgl2");
  const seen = new WeakSet(), had = new Set();
  for (const t of layer.tiles) if (t.buffers) { seen.add(t.buffers); had.add(addr(t.tile)); }
  const applies = [], frames = [];
  let now;
  const wrap = (name, f) => { const own = gl[name].bind(gl); gl[name] = (...args) => f(own, args); };
  wrap("finish", (own) => { const s = performance.now(); own(); if (now) now.finishMs += performance.now() - s; });
  wrap("bufferData", (own, args) => { if (now && args[1] && args[1].byteLength) now.bufferBytes += args[1].byteLength; return own(...args); });
  wrap("deleteVertexArray", (own, args) => { if (now) now.deleted++; return own(...args); });
  const apply = layer.applyPending;
  layer.applyPending = function (g) {
    if (!this.pending) return apply.call(this, g);
    const before = new Set(this.tiles.map((t) => addr(t.tile)));
    now = { ms: performance.now(), applyMs: 0, finishMs: 0, bufferBytes: 0, deleted: 0 };
    apply.call(this, g);
    now.applyMs = performance.now() - now.ms;
    const after = new Set(this.tiles.map((t) => addr(t.tile)));
    now.tiles = after.size;
    now.entered = [...after].filter((k) => !before.has(k));
    now.left = [...before].filter((k) => !after.has(k));
    now.uploaded = []; now.reuploaded = [];
    for (const t of this.tiles) {
      if (!t.buffers || seen.has(t.buffers)) continue;
      const k = addr(t.tile);
      seen.add(t.buffers);
      now.uploaded.push(k);
      if (had.has(k)) now.reuploaded.push(k);
      had.add(k);
    }
    now.empty = this.tiles.filter((t) => !t.buffers).map((t) => addr(t.tile)); // handed over without data: a hole
    applies.push(now);
    now = undefined;
  };
  let last = performance.now();
  const tick = (t) => { frames.push({ ms: t, gap: t - last }); last = t; if (frames.length > 200000) frames.splice(0, 100000); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  probe = { d, m, applies, frames };
  return probe;
}

/** Waits until every wanted tile is here, nothing is on its way and no set has been applied for `quietMs` (at most `maxMs`). */
async function settle(p, quietMs = 3000, maxMs = 240000) {
  const s = performance.now();
  await sleep(500);
  while (performance.now() - s < maxMs) {
    const x = p.d.e050.samples.at(-1), a = p.applies.at(-1);
    if (x && x.inflight === 0 && x.done >= x.wanted && performance.now() - Math.max(s, a?.ms ?? 0) >= quietMs) return true;
    await sleep(200);
  }
  return false;
}

const mark = (p) => ({ applies: p.applies.length, fetches: p.d.e028.fetches.length, frames: p.frames.length, ms: performance.now(), cancelled: { ...p.d.e050.cancelled } });

/** What happened since `m0`. */
function since(p, m0) {
  const a = p.applies.slice(m0.applies), f = p.d.e028.fetches.slice(m0.fetches), g = p.frames.slice(m0.frames).map((x) => x.gap);
  const earlier = new Set(p.d.e028.fetches.slice(0, m0.fetches).map((x) => x.key));
  let refetched = 0, refetchedBytes = 0;
  for (const x of f) { if (earlier.has(x.key)) { refetched++; refetchedBytes += x.bytes; } earlier.add(x.key); }
  const applyMs = a.map((x) => x.applyMs), finishMs = a.map((x) => x.finishMs);
  return {
    applies: a.length, entered: sum(a.map((x) => x.entered.length)), left: sum(a.map((x) => x.left.length)),
    uploads: sum(a.map((x) => x.uploaded.length)), reuploads: sum(a.map((x) => x.reuploaded.length)), uploadMB: round(sum(a.map((x) => x.bufferBytes)) / 1e6),
    deleted: sum(a.map((x) => x.deleted)), holes: sum(a.map((x) => x.empty.length)),
    fetches: f.length, fetchMB: round(sum(f.map((x) => x.bytes)) / 1e6), refetches: refetched, refetchMB: round(refetchedBytes / 1e6),
    applyMsTotal: round(sum(applyMs)), applyMsMedian: round(quantile(applyMs, 0.5), 2), applyMs90: round(quantile(applyMs, 0.9), 2), applyMsMax: round(Math.max(0, ...applyMs)),
    finishMsTotal: round(sum(finishMs)), finishMsMax: round(Math.max(0, ...finishMs)),
    frames: g.length, gapMs95: round(quantile(g, 0.95)), gapMsMax: round(Math.max(0, ...g)), gapsOver50ms: g.filter((x) => x > 50).length,
    cancelledStarted: p.d.e050.cancelled.started - m0.cancelled.started, cancelledQueued: p.d.e050.cancelled.queued - m0.cancelled.queued,
  };
}

function shownSet(p) {
  const tiles = p.d.loaded;
  const splats = sum(tiles.map((t) => t.count));
  return { keys: tiles.map((t) => addr(t.tile)), tiles: tiles.length, splats, MB: round(sum(tiles.map((t) => t.byteLength)) / 1e6), gpuMB: round(sum(tiles.map((t) => 12 * t.count + 32)) / 1e6) };
}

/** Items 1 and 4: settle on A, then B and back, `trips` times, jumping and waiting for each view to be complete. */
export async function roundTrip(label, opts = {}) {
  const p = instrument(), a = opts.a ?? A, b = opts.b ?? B, trips = opts.trips ?? 3;
  p.m.jumpTo(a); await settle(p);
  const legs = [], m0 = mark(p), sets = { a: shownSet(p) };
  for (let i = 0; i < trips; i++) {
    for (const [name, view] of [["to B", b], ["back to A", a]]) {
      const m1 = mark(p);
      p.m.jumpTo(view);
      const ok = await settle(p);
      if (name === "to B") sets.b ??= shownSet(p);
      legs.push({ trip: i + 1, leg: name, settled: ok, set: shownSet(p).tiles, ...since(p, m1) });
    }
  }
  const inA = new Set(sets.a.keys);
  return {
    label, url: location.search, a: { ...sets.a, keys: undefined }, b: { ...sets.b, keys: undefined },
    onlyInA: sets.a.keys.filter((k) => !sets.b.keys.includes(k)).length, onlyInB: sets.b.keys.filter((k) => !inA.has(k)).length,
    union: new Set([...sets.a.keys, ...sets.b.keys]).size,
    // The first trip fetches B for the first time; the later ones are pure returns.
    all: since(p, m0), legs,
  };
}

/** Item 3: after each view is complete, `seconds` more without moving; and the sets applied from the jump until then. */
export async function still(label, opts = {}) {
  const p = instrument(), seconds = opts.seconds ?? 30, out = [];
  for (const [name, view] of opts.views ?? [["sasebo z15", A], ["nagasaki z16", VIEWS[8][1]]]) {
    const m0 = mark(p);
    p.m.jumpTo(view); await settle(p);
    const moving = since(p, m0), m1 = mark(p);
    await sleep(seconds * 1000);
    const idle = since(p, m1);
    out.push({ view: name, untilSettled: { applies: moving.applies, entered: moving.entered, left: moving.left, uploads: moving.uploads, reuploads: moving.reuploads },
      // Sets that dropped a tile before the view settled: more than the progressive hand-over, which only replaces what is covered.
      still: { seconds, applies: idle.applies, entered: idle.entered, left: idle.left, uploads: idle.uploads, fetches: idle.fetches } });
  }
  return { label, url: location.search, views: out };
}

/** Item 2: each view's complete set, and its union with the set of the view before. */
export async function sizes(label, opts = {}) {
  const p = instrument(), out = [];
  let before;
  for (const [name, view] of opts.views ?? VIEWS) {
    p.m.jumpTo(view);
    const ok = await settle(p);
    const s = shownSet(p), bytes = new Map(p.d.e028.fetches.map((f) => [f.key, f.bytes]));
    const union = before ? [...new Set([...before.keys, ...s.keys])] : s.keys;
    out.push({ view: name, settled: ok, tiles: s.tiles, MB: s.MB, splats: s.splats, gpuMB: s.gpuMB, unionTiles: union.length, unionMB: round(sum(union.map((k) => bytes.get(k) ?? 0)) / 1e6),
      leftFromBefore: before ? before.keys.filter((k) => !s.keys.includes(k)).length : 0 });
    before = s;
  }
  return { label, url: location.search, views: out };
}

/** Item 6: `n` jumps `stepMs` apart between A and B, then wait. Pair with the server's log: keys aborted and asked for again. */
export async function backAndForth(label, opts = {}) {
  const p = instrument(), a = opts.a ?? A, b = opts.b ?? B, n = opts.moves ?? 12, step = opts.stepMs ?? 700;
  const server = opts.server ?? "http://127.0.0.1:8090";
  p.m.jumpTo({ ...a, center: [129.80, 33.00] }); await settle(p); // somewhere else, so neither A nor B is held
  await fetch(`${server}/stats`, { method: "POST" });
  const m0 = mark(p), t0 = Date.now();
  for (let i = 0; i < n; i++) { p.m.jumpTo(i % 2 === 0 ? a : b); await sleep(step); }
  const ok = await settle(p);
  return { label, url: location.search, moves: n, stepMs: step, startedAt: t0, settled: ok, ...since(p, m0), server: await (await fetch(`${server}/stats`)).json() };
}
