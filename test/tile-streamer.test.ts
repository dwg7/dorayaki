import assert from "node:assert/strict";
import { test } from "node:test";

import { TileStreamer, type StreamedTile } from "../demo/src/tile-streamer.js";
import { tileLatitude, tileLongitude, type TileAddress } from "../src/tile-geometry.js";

const key = (t: TileAddress) => `${t.z}/${t.x}/${t.y}`;
const around = (t: TileAddress): [number, number, number, number] => [tileLongitude(t, 0.1), tileLatitude(t, 0.9), tileLongitude(t, 0.9), tileLatitude(t, 0.1)];
const bothOf = (a: TileAddress, b: TileAddress): [number, number, number, number] => [tileLongitude(a, 0.1), tileLatitude(b, 0.9), tileLongitude(b, 0.9), tileLatitude(a, 0.1)];

/** A loader whose promises the test resolves by hand. */
function manualLoader() {
  const calls: string[] = [];
  const waiting = new Map<string, (v: string | null) => void>();
  const load = (t: TileAddress) => new Promise<string | null>((resolve) => { calls.push(key(t)); waiting.set(key(t), resolve); });
  return { calls, load, finish: (t: TileAddress, v: string | null = key(t)) => waiting.get(key(t))!(v) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

const A = { z: 17, x: 1, y: 1 }, B = { z: 17, x: 2, y: 1 }, C = { z: 16, x: 0, y: 0 };

test("hands over the whole set once every tile has arrived, skipping missing tiles", async () => {
  const L = manualLoader();
  const ready: string[][] = [];
  const s = new TileStreamer<string>({ candidates: [A, B, C], load: L.load, onReady: (set) => ready.push(set.map((x) => x.data)) });
  s.update(17.2, [tileLongitude(A, 0.1), tileLatitude(B, 0.9), tileLongitude(B, 0.9), tileLatitude(A, 0.1)]);
  assert.deepEqual(L.calls, [key(A), key(B)].sort((x, y) => L.calls.indexOf(x) - L.calls.indexOf(y)));
  L.finish(A);
  await tick();
  assert.deepEqual(ready, [], "not ready while B is outstanding");
  L.finish(B, null); // B does not exist
  await tick();
  assert.deepEqual(ready, [[key(A)]]);
});

test("a newer request supersedes the older one and reuses tiles in flight and held", async () => {
  const L = manualLoader();
  const ready: Array<{ zoom: number; tiles: string[] }> = [];
  const s = new TileStreamer<string>({ candidates: [A, B, C], load: L.load, onReady: (set, zoom) => ready.push({ zoom, tiles: set.map((x: StreamedTile<string>) => x.data) }) });
  s.update(17, around(A));          // wants A
  s.update(17, bothOf(A, B));       // wants A and B; A is already in flight
  assert.deepEqual([...L.calls].sort(), [key(A), key(B)].sort(), "A is requested once");
  L.finish(A); L.finish(B);
  await tick();
  assert.equal(ready.length, 1);
  assert.deepEqual([...ready[0]!.tiles].sort(), [key(A), key(B)].sort());
  // The same view again changes nothing.
  s.update(17, bothOf(A, B));
  assert.equal(L.calls.length, 2);
  // Zooming out selects z16: only C is fetched; A and B are dropped from the set.
  s.update(16.4, around(C));
  assert.equal(L.calls.length, 3);
  L.finish(C);
  await tick();
  assert.deepEqual(ready[1], { zoom: 16, tiles: [key(C)] });
});

test("reports progress while tiles arrive", async () => {
  const L = manualLoader();
  const seen: string[] = [];
  const s = new TileStreamer<string>({ candidates: [A, B], load: L.load, onReady: () => seen.push("ready"), onProgress: (p) => seen.push(`${p.done}/${p.wanted}`) });
  s.update(17, bothOf(A, B));
  L.finish(A);
  await tick();
  L.finish(B);
  await tick();
  assert.deepEqual(seen, ["0/2", "1/2", "2/2", "ready"]);
});

test("reset forgets the held tiles so the next update loads them again", async () => {
  const L = manualLoader();
  const ready: number[] = [];
  const s = new TileStreamer<string>({ candidates: [A], load: L.load, onReady: (set) => ready.push(set.length) });
  s.update(17, around(A));
  L.finish(A);
  await tick();
  assert.deepEqual(ready, [1]);
  s.update(17, around(A)); // unchanged: nothing happens
  assert.equal(L.calls.length, 1);
  s.reset();
  s.update(17, around(A)); // after a reset the same view loads again
  assert.equal(L.calls.length, 2);
  L.finish(A);
  await tick();
  assert.deepEqual(ready, [1, 1]);
});

test("staged: the first delivery shows the next coarser zoom, then the target replaces it", async () => {
  const L = manualLoader();
  const ready: Array<[number, string[]]> = [];
  const s = new TileStreamer<string>({ candidates: [A, B, C], load: L.load, staged: true, onReady: (set, z) => ready.push([z, set.map((x) => x.data)]) });
  s.update(17.2, bothOf(A, B));
  assert.deepEqual([...L.calls].sort(), [key(A), key(B), key(C)].sort(), "both the target and the coarser tiles are requested");
  L.finish(C);
  await tick();
  assert.deepEqual(ready, [[16, [key(C)]]], "the coarser set is shown while the target loads");
  L.finish(A);
  await tick();
  assert.equal(ready.length, 1, "still waiting for B");
  L.finish(B);
  await tick();
  assert.deepEqual(ready[1], [17, [key(A), key(B)]]);
});

test("staged: nothing coarser is shown if the target arrives first, or after the first delivery", async () => {
  const L = manualLoader();
  const ready: number[] = [];
  const s = new TileStreamer<string>({ candidates: [A, B, C], load: L.load, staged: true, onReady: (_set, z) => ready.push(z) });
  s.update(17.2, bothOf(A, B));
  L.finish(A); L.finish(B);
  await tick();
  assert.deepEqual(ready, [17]);
  L.finish(C); // the coarse set completes late: not delivered
  await tick();
  assert.deepEqual(ready, [17]);
  // A later move to another zoom does not stage again (the layer already shows something).
  const calls = L.calls.length;
  s.update(16.2, around(C));
  assert.equal(L.calls.length, calls, "C is held, nothing new to load, and no coarser stage is requested");
});

test("staged: reset makes the next update stage again", async () => {
  const L = manualLoader();
  const ready: number[] = [];
  const s = new TileStreamer<string>({ candidates: [A, B, C], load: L.load, staged: true, onReady: (_set, z) => ready.push(z) });
  s.update(17.2, bothOf(A, B));
  L.finish(A); L.finish(B); L.finish(C);
  await tick();
  s.reset();
  s.update(17.2, bothOf(A, B));
  L.finish(C); // the reset dropped everything, so all three are loaded again; the coarse set arrives first
  await tick();
  L.finish(A); L.finish(B);
  await tick();
  assert.deepEqual(ready.slice(1), [16, 17], "after reset the coarse set is delivered first, then the target");
});

test("select: the streamer holds the tiles the selector returns, of mixed zooms, and reports the finest zoom", async () => {
  const L = manualLoader();
  const ready: Array<[number, string[]]> = [];
  const s = new TileStreamer<string>({
    candidates: [A, B, C], load: L.load,
    select: () => [A, C],
    onReady: (set, z) => ready.push([z, set.map((x) => x.data)]),
  });
  s.update(17.2, bothOf(A, B));
  assert.deepEqual([...L.calls].sort(), [key(A), key(C)].sort());
  L.finish(A); L.finish(C);
  await tick();
  assert.deepEqual(ready, [[17, [key(A), key(C)]]]);
});

test("select with staged: the first delivery comes from the selector capped one zoom lower", async () => {
  const L = manualLoader();
  const ready: Array<[number, string[]]> = [];
  const caps: Array<number | undefined> = [];
  const s = new TileStreamer<string>({
    candidates: [A, B, C], load: L.load, staged: true,
    select: (_z, _b, maxZoom) => { caps.push(maxZoom); return maxZoom === undefined ? [A, B] : [C]; },
    onReady: (set, z) => ready.push([z, set.map((x) => x.data)]),
  });
  s.update(17.2, bothOf(A, B));
  assert.deepEqual(caps, [undefined, 16]);
  L.finish(C);
  await tick();
  assert.deepEqual(ready, [[16, [key(C)]]]);
  L.finish(A); L.finish(B);
  await tick();
  assert.deepEqual(ready[1], [17, [key(A), key(B)]]);
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("progressive: tiles that have arrived are shown before the set is complete; the old tile stays where the new one is still on its way", async () => {
  const L = manualLoader();
  const ready: string[][] = [];
  const D = { z: 17, x: 0, y: 1 }; // C (z16 0/0) covers A and D
  const s = new TileStreamer<string>({ candidates: [A, D, C], load: L.load, onReady: (set) => ready.push(set.map((x) => x.data).sort()), progressive: 5 });
  s.update(16.5, around(A));
  L.finish(C);
  await tick();
  assert.deepEqual(ready, [[key(C)]]);
  s.update(17.2, bothOf(D, A)); // now D and A
  L.finish(A);
  await wait(20);
  assert.deepEqual(ready.at(-1), [key(A), key(C)].sort(), "A shown; C kept because D, which it covers, has not arrived");
  L.finish(D);
  await tick();
  assert.deepEqual(ready.at(-1), [key(A), key(D)].sort(), "complete: C is gone");
});

test("progressive is off by default: nothing is shown until the set is complete", async () => {
  const L = manualLoader();
  const ready: string[][] = [];
  const s = new TileStreamer<string>({ candidates: [A, B, C], load: L.load, onReady: (set) => ready.push(set.map((x) => x.data)) });
  s.update(17.2, bothOf(A, B));
  L.finish(A);
  await wait(20);
  assert.deepEqual(ready, []);
});

test("cache: a tile that left the set is found again without loading it; prefetch loads ahead without showing", async () => {
  const L = manualLoader();
  const ready: string[][] = [];
  const s = new TileStreamer<string>({ candidates: [A, B, C], load: L.load, onReady: (set) => ready.push(set.map((x) => x.data)), cache: 8 });
  assert.equal(s.prefetch([B, B]), 1, "one load, not two");
  L.finish(B);
  await tick();
  assert.deepEqual(ready, [], "a prefetch shows nothing");
  s.update(17.2, around(A));
  L.finish(A);
  await tick();
  s.update(17.2, around(B)); // B came from the prefetch: no new load
  await tick();
  assert.deepEqual(ready.at(-1), [key(B)]);
  s.update(17.2, around(A)); // A left the set and is in the cache
  await tick();
  assert.deepEqual(ready.at(-1), [key(A)]);
  assert.equal(L.calls.filter((c) => c === key(A)).length, 1);
  assert.equal(L.calls.filter((c) => c === key(B)).length, 1);
  assert.equal(s.prefetch([A, B]), 0, "nothing new to load");
});

test("E055 one zoom with a cache: going back and forth between two views loads nothing twice and hands over the same data", async () => {
  const calls: string[] = [];
  const ready: Array<Array<{ id: string }>> = [];
  const s = new TileStreamer<{ id: string }>({
    candidates: [A, B],
    load: async (t) => { calls.push(key(t)); return { id: key(t) }; },
    onReady: (set) => ready.push(set.map((x) => x.data)),
    cache: 32,
  });
  for (const view of [A, B, A, B]) { s.update(17.2, around(view)); await tick(); }
  assert.deepEqual(calls, [key(A), key(B)]);
  assert.equal(ready.length, 4);
  assert.equal(ready[2]![0], ready[0]![0], "the very object delivered before, so what it carries is still there");
});

test("E043 protect: protected tiles do not count against the cache, so a prefetched tile is kept beside them", async () => {
  const L = manualLoader();
  const s = new TileStreamer<string>({ candidates: [A, B, C], load: L.load, onReady: () => {}, cache: 1 });
  const tour = Array.from({ length: 5 }, (_, i) => ({ z: 17, x: 10 + i, y: 1 }));
  s.protect(tour.map(key));
  s.request(tour);
  for (const t of tour) L.finish(t);
  await tick();
  assert.ok(tour.every((t) => s.state(key(t)) === "have"), "five protected tiles held with a cache of one");
  s.prefetch([A]);
  L.finish(A);
  await tick();
  assert.equal(s.state(key(A)), "have", "the look-ahead's tile stays (it was dropped on arrival when the protected tiles counted)");
  s.prefetch([B]);
  L.finish(B);
  await tick();
  assert.deepEqual([s.state(key(A)), s.state(key(B))], ["none", "have"], "beyond the cache the oldest unprotected goes");
  s.protect([]);
  assert.equal(tour.filter((t) => s.state(key(t)) === "have").length, 0, "unprotected, the tour's tiles go before the newer B");
  assert.equal(s.state(key(B)), "have");
});

test("onInflight counts the loads on their way, and the oldest wait is reported (hfu, 2026-11-29)", async () => {
  const L = manualLoader();
  const counts: number[] = [];
  const s = new TileStreamer<string>({ candidates: [A, B], load: L.load, onReady: () => {}, onInflight: (n) => counts.push(n) });
  assert.equal(s.oldestInflightMs(), 0);
  s.update(17.2, bothOf(A, B));
  assert.deepEqual(counts, [1, 2]);
  assert.ok(s.oldestInflightMs(performance.now() + 5000) >= 5000);
  L.finish(A);
  await tick();
  L.finish(B, null);
  await tick();
  assert.deepEqual(counts, [1, 2, 1, 0]);
  assert.equal(s.inflightCount, 0);
  assert.equal(s.oldestInflightMs(), 0);
});

test("2026-11-30: a failed load is tried again, and the set is handed over once it arrives", async () => {
  let tries = 0;
  const ready: string[][] = [];
  const s = new TileStreamer<string>({
    candidates: [A, B, C], retryDelaysMs: [1, 1],
    load: async (t) => { if (key(t) === key(A) && ++tries < 3) throw new Error("connection reset"); return key(t); },
    onReady: (set) => ready.push(set.map((x) => x.data)),
  });
  s.update(17, around(A));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(tries, 3);
  assert.deepEqual(ready, [[key(A)]]);
  assert.equal(s.inflightCount, 0);
});

test("2026-11-30: a load that fails every try is left out of the set, not stuck in flight, and asked for again later", async () => {
  let fail = true, calls = 0;
  const ready: string[][] = [];
  const warn = console.warn; console.warn = () => {};
  try {
    const s = new TileStreamer<string>({
      candidates: [A, B, C], retryDelaysMs: [1],
      load: async (t) => { if (key(t) === key(A)) { calls++; if (fail) throw new Error("connection reset"); } return key(t); },
      onReady: (set) => ready.push(set.map((x) => x.data)),
    });
    s.update(17, bothOf(A, B));
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(calls, 2, "one try and one retry");
    assert.deepEqual(ready, [[key(B)]], "the set is handed over without A");
    assert.equal(s.inflightCount, 0);
    fail = false;
    s.update(17, around(A)); // a new set that wants A loads it again
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(calls, 3);
    assert.deepEqual(ready.at(-1), [key(A)]);
  } finally { console.warn = warn; }
});

// E050: a cap on loads at once, a queue (the view's set first), and cancellation of loads nobody wants.

/** A loader whose promises the test resolves by hand and that rejects when its signal aborts. */
function abortableLoader() {
  const calls: string[] = [];
  const aborted: string[] = [];
  const waiting = new Map<string, (v: string | null) => void>();
  const load = (t: TileAddress, signal?: AbortSignal) => new Promise<string | null>((resolve, reject) => {
    calls.push(key(t)); waiting.set(key(t), resolve);
    signal?.addEventListener("abort", () => { aborted.push(key(t)); reject(new DOMException("aborted", "AbortError")); }, { once: true });
  });
  return { calls, aborted, load, finish: (t: TileAddress, v: string | null = key(t)) => waiting.get(key(t))!(v) };
}
/** Tiles of one row at z17. */
const row = (x0: number, n: number, y = 1): TileAddress[] => Array.from({ length: n }, (_, i) => ({ z: 17, x: x0 + i, y }));
const span = (ts: readonly TileAddress[]): [number, number, number, number] => bothOf(ts[0]!, ts[ts.length - 1]!);

test("maxInflight: at most that many loads start; the rest wait and start as slots free", async () => {
  const L = abortableLoader();
  const tiles = row(0, 5);
  const ready: string[][] = [];
  const s = new TileStreamer<string>({ candidates: tiles, load: L.load, limit: 9, maxInflight: 2, onReady: (set) => ready.push(set.map((x) => x.data)) });
  s.update(17, span(tiles));
  assert.equal(L.calls.length, 2);
  assert.equal(s.inflightCount, 5, "queued loads count as on their way");
  assert.equal(s.activeCount, 2);
  for (let i = 0; i < 5; i++) { L.finish(tiles.find((t) => key(t) === L.calls[i])!); await tick(); }
  assert.equal(L.calls.length, 5);
  assert.equal(ready.length, 1);
  assert.equal(ready[0]!.length, 5);
});

test("liveDelivery: tiles that arrive while the camera keeps asking for new sets are handed over on the running timer; without it nothing is until it pauses", async () => {
  const run = async (liveDelivery: boolean): Promise<number> => {
    const L = abortableLoader();
    const all = row(0, 30);
    const ready: number[] = [];
    const s = new TileStreamer<string>({ candidates: all, load: L.load, limit: 9, progressive: 20, ...(liveDelivery ? { liveDelivery: true } : {}), select: (_z, b) => all.filter((t) => t.x >= b[0] && t.x < b[2]), onReady: (set) => ready.push(set.length) });
    for (let i = 0; i < 12; i++) {                      // a camera that moves at every frame: each frame a set shifted by one tile
      s.update(17, [i, 0, i + 3, 1]);
      L.finish(all[i]!);                                  // a tile of the set just asked for arrives
      await new Promise((r) => setTimeout(r, 10));
    }
    return ready.length;
  };
  assert.equal(await run(false), 0, "the timer is restarted by every set: nothing handed over while the camera moves");
  assert.ok(await run(true) >= 2, "with liveDelivery the timer runs on");
});

test("coverOf: the cover is asked for first, kept while it covers the wanted tiles, and handed over when it arrives", async () => {
  const L = abortableLoader();
  const cover: TileAddress = { z: 10, x: 1, y: 1 }, near: TileAddress[] = [{ z: 14, x: 16, y: 16 }, { z: 14, x: 17, y: 16 }];
  const ready: number[] = [];
  const s = new TileStreamer<string>({ candidates: [cover, ...near], load: L.load, limit: 9, maxInflight: 1, progressive: 10, liveDelivery: true,
    select: () => near, coverOf: (wanted) => (wanted.length > 0 ? [cover] : []), onReady: (set) => ready.push(set.length) });
  s.update(14, [0, 0, 1, 1]);
  assert.deepEqual(L.calls, ["10/1/1"], "the cover takes the free slot before the view's own tiles");
  L.finish(cover); await new Promise((r) => setTimeout(r, 30));
  assert.equal(s.coverTiles().length, 1, "it has arrived and is kept");
  assert.ok(ready.length >= 1, "a delivery was handed over for the cover alone");
  assert.equal(L.calls[1], "14/16/16");
  assert.equal(s.cancelled.started + s.cancelled.queued, 0, "the cover is not cancelled by the set that follows");
  // Nothing wanted any more under it: it is let go.
  const empty = new TileStreamer<string>({ candidates: [cover], load: L.load, select: () => [], coverOf: (wanted) => (wanted.length > 0 ? [cover] : []), onReady: () => {} });
  empty.update(14, [0, 0, 1, 1]);
  assert.equal(empty.coverTiles().length, 0);
});

test("coarseFirst: the coarsest tiles of a set start first, whatever order the selection gives", async () => {
  const L = abortableLoader();
  const near: TileAddress[] = [{ z: 17, x: 4, y: 4 }, { z: 17, x: 5, y: 4 }], far: TileAddress[] = [{ z: 12, x: 1, y: 1 }, { z: 14, x: 9, y: 9 }];
  const want = [...near, ...far]; // as the budgeted selection sorts: nearest to the view's centre first
  const s = new TileStreamer<string>({ candidates: want, load: L.load, limit: 9, maxInflight: 1, coarseFirst: true, select: () => want, onReady: () => {} });
  s.update(17, [0, 0, 1, 1]);
  assert.deepEqual(L.calls, ["12/1/1"], "the free slot goes to the coarsest");
  L.finish(far[0]!); await tick();
  assert.equal(L.calls[1], "14/9/9");
  L.finish(far[1]!); await tick();
  assert.deepEqual(L.calls.slice(2), ["17/4/4"], "then the nearer finer ones, in the order asked");
  const N = abortableLoader();
  const plain = new TileStreamer<string>({ candidates: want, load: N.load, limit: 9, maxInflight: 1, select: () => want, onReady: () => {} });
  plain.update(17, [0, 0, 1, 1]);
  assert.deepEqual(N.calls, ["17/4/4"], "without the flag: the nearest first, as before");
});

test("maxInflight: the view's set goes before prefetches", async () => {
  const L = abortableLoader();
  const view = row(0, 2), ahead = row(10, 3);
  const s = new TileStreamer<string>({ candidates: [...view, ...ahead], load: L.load, maxInflight: 1, onReady: () => {} });
  s.prefetch(ahead, 8);
  assert.deepEqual(L.calls, [key(ahead[0]!)], "the first prefetch takes the free slot");
  s.update(17, span(view));
  L.finish(ahead[0]!); await tick();
  assert.equal(L.calls[1], key(view[0]!), "then the view's tiles, before the other prefetches");
  L.finish(view[0]!); await tick();
  assert.equal(L.calls[2], key(view[1]!));
});

test("maxInflight: a queued tile the new view no longer wants is never fetched", async () => {
  const L = abortableLoader();
  const first = row(0, 4), second = row(20, 2);
  const s = new TileStreamer<string>({ candidates: [...first, ...second], load: L.load, maxInflight: 2, onReady: () => {} });
  s.update(17, span(first));
  s.update(17, span(second));
  const started = [...L.calls];
  assert.equal(started.length, 2, "the two started loads of the old set stay (no cancelStale)");
  assert.equal(s.cancelled.queued, 2);
  assert.equal(s.inflightCount, 4, "two started, two of the new set queued");
  for (const k of started) L.finish(first.find((t) => key(t) === k)!);
  await tick();
  assert.deepEqual([...L.calls.slice(2)].sort(), second.map(key).sort());
  assert.equal(L.calls.length, 4, "the other two tiles of the old set were never fetched");
});

test("cancelStale: a started load nobody wants is aborted, oldest first, when the view's tiles wait; it is not tried again", async () => {
  const L = abortableLoader();
  const first = row(0, 2), second = row(20, 1);
  const ready: string[][] = [];
  const s = new TileStreamer<string>({ candidates: [...first, ...second], load: L.load, maxInflight: 2, cancelStale: true, retryDelaysMs: [1], onReady: (set) => ready.push(set.map((x) => x.data)) });
  s.update(17, span(first));
  s.update(17, span(second));
  await tick(); await tick();
  const oldest = L.calls[0]!;
  assert.deepEqual(L.aborted, [oldest], "one slot was needed: the oldest stale load goes");
  assert.equal(s.cancelled.started, 1);
  assert.ok(L.calls.includes(key(second[0]!)));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(L.calls.filter((k) => k === oldest).length, 1, "not tried again");
  assert.equal(s.state(oldest), "none", "not remembered as missing");
  L.finish(second[0]!); await tick(); await tick();
  assert.deepEqual(ready, [[key(second[0]!)]]);
  // The camera comes back: the cancelled tile is asked for anew.
  s.update(17, span(first));
  await tick();
  assert.equal(L.calls.filter((k) => k === oldest).length, 2);
});

test("cancelStale: tiles a tour protects and tiles a prefetch just named are not cancelled", async () => {
  const L = abortableLoader();
  const route = row(0, 1), ahead = row(5, 1), view = row(20, 2);
  const s = new TileStreamer<string>({ candidates: [...route, ...ahead, ...view], load: L.load, maxInflight: 2, cancelStale: true, onReady: () => {} });
  s.protect([key(route[0]!)]);
  s.request(route);
  s.prefetch(ahead, 8);
  s.update(17, span(view));
  await tick();
  assert.deepEqual(L.aborted, []);
  assert.equal(s.activeCount, 2);
  assert.equal(s.inflightCount, 4);
});

test("cancelStale: a load waiting to be tried again is cancelled in its wait", async () => {
  let calls = 0;
  const first = row(0, 1), second = row(20, 1);
  const s = new TileStreamer<string>({
    candidates: [...first, ...second], maxInflight: 1, cancelStale: true, retryDelaysMs: [50, 50],
    load: (t) => { calls++; return key(t) === key(first[0]!) ? Promise.reject(new Error("reset")) : Promise.resolve(key(t)); },
    onReady: () => {},
  });
  s.update(17, span(first));
  await tick();
  s.update(17, span(second));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(calls, 2, "the failed tile once, then the new view's tile; no second try of the cancelled one");
  assert.equal(s.cancelled.started, 1);
  assert.equal(s.state(key(second[0]!)), "have");
});

test("F1: a tile asked for again while its aborted load is still settling is loaded anew, not joined (A to B to A)", async () => {
  // A loader that does not look at its signal: the load of A stays pending after it was aborted, as an .equat leaf read does.
  const calls: string[] = [];
  const resolvers: Array<{ k: string; done: (v: string | null) => void }> = [];
  const load = (t: TileAddress) => new Promise<string | null>((resolve) => { calls.push(key(t)); resolvers.push({ k: key(t), done: resolve }); });
  const ready: string[][] = [];
  const s = new TileStreamer<string>({ candidates: [A, B], load, maxInflight: 1, cancelStale: true, retryDelaysMs: [1], onReady: (set) => ready.push(set.map((x) => x.data)) });
  s.update(17, around(A));
  await tick();
  s.update(17, around(B)); // A is stale: aborted, its load goes on
  await tick(); await tick();
  assert.deepEqual(calls, [key(A), key(B)]);
  s.update(17, around(A)); // back to A while its old load has not returned
  await tick(); await tick();
  assert.equal(calls.filter((k) => k === key(A)).length, 2, "A is loaded again");
  resolvers.filter((r) => r.k === key(A))[0]!.done(key(A)); // the old load returns late: ignored
  resolvers.filter((r) => r.k === key(A))[1]!.done(key(A));
  await tick(); await tick();
  assert.deepEqual(ready.at(-1), [key(A)], "A is delivered");
});

test("F5: while the camera keeps moving and no set completes, the tiles held stay within the cache and the present set", async () => {
  const L = manualLoader();
  const cache = 4;
  const tiles: TileAddress[] = [];
  for (let i = 0; i < 60; i++) tiles.push({ z: 17, x: 10 + 2 * i, y: 5 }, { z: 17, x: 11 + 2 * i, y: 5 });
  const s = new TileStreamer<string>({ candidates: tiles, load: L.load, cache, onReady: () => {} });
  for (let i = 0; i < 60; i++) {
    const a = tiles[2 * i]!, b = tiles[2 * i + 1]!;
    s.update(17, bothOf(a, b)); // wants a and b
    L.finish(a); // a arrives; b never does, so the set never completes
    await tick();
  }
  assert.ok(s.residents().length <= cache + 2, `${s.residents().length} tiles held after 60 views, cache ${cache}`);
});
