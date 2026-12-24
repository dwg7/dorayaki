import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { cameraOfMapView, parseShotScript } from "michiyuki";
import { keptTiles, mergeNeeds, nextRequests, planTour, waitBeforePlaying, type TourNeed } from "../demo/src/tour-plan.js";
import { boundsIndex } from "../demo/src/tile-index.js";
import type { TileAddress } from "../src/tile-geometry.js";

const need = (key: string, t: number, bytes: number, until = t): TourNeed => {
  const [z, x, y] = key.split("/").map(Number) as [number, number, number];
  return { tile: { z, x, y }, key, t, until, bytes };
};

test("E029 waitBeforePlaying: zero when the rate delivers every missing tile by its deadline, else the shortfall in seconds", () => {
  const needs = [need("17/0/0", 0, 2e6), need("17/1/0", 1, 2e6), need("17/2/0", 10, 2e6)];
  // 1 MB/s: the first 2 MB need 2 s by t = 0, then 4 MB by t = 1 (3 s short), 6 MB by t = 10 (fine).
  assert.equal(waitBeforePlaying(needs, () => false, 1e6), 3);
  assert.equal(waitBeforePlaying(needs, (k) => k !== "17/2/0", 1e6), 0, "only the late tile is missing, and it has 10 s");
  assert.equal(waitBeforePlaying(needs, () => false, 0), Infinity);
});

test("E029 nextRequests: deadline order, skipping held and in-flight tiles, at most `slots`, stopping at the bytes allowed ahead", () => {
  const needs = [need("17/0/0", 0, 1e6), need("17/1/0", 2, 1e6), need("17/2/0", 4, 1e6), need("17/3/0", 6, 1e6), need("17/4/0", 8, 1e6)];
  const state = (k: string): "have" | "inflight" | "none" => (k === "17/0/0" ? "have" : k === "17/1/0" ? "inflight" : "none");
  assert.deepEqual(nextRequests(needs, 0, state, 2, 1e9).map((n) => n.key), ["17/2/0", "17/3/0"]);
  // Ahead of time 1: 17/1/0 (in flight) and 17/2/0 make 2 MB; with 2 MB allowed ahead nothing more is requested.
  assert.deepEqual(nextRequests(needs, 1, state, 6, 2e6).map((n) => n.key), ["17/2/0"]);
  assert.deepEqual(nextRequests(needs, 0, state, 0, 1e9), []);
});

test("keptTiles: only the tiles still wanted, up to the bytes allowed ahead (a long tour does not keep its whole plan)", () => {
  // Wanted 0-5 s, 0-30 s, 10-20 s, 40-50 s, 60-70 s; 1 MB each.
  const needs = [need("17/0/0", 0, 1e6, 5), need("17/1/0", 0, 1e6, 30), need("17/2/0", 10, 1e6, 20), need("17/3/0", 40, 1e6, 50), need("17/4/0", 60, 1e6, 70)];
  assert.deepEqual(keptTiles(needs, 0, 1e9), ["17/0/0", "17/1/0", "17/2/0", "17/3/0", "17/4/0"]);
  // At 25 s: the first tile is done (last wanted at 5 s), the third too (20 s, more than 2 s ago); 2 MB ahead allowed.
  assert.deepEqual(keptTiles(needs, 25, 2e6), ["17/1/0", "17/3/0", "17/4/0"]);
  assert.deepEqual(keptTiles(needs, 25, 1e6), ["17/1/0", "17/3/0"], "the bytes ahead stop at 1 MB");
  assert.deepEqual(keptTiles(needs, 21, 0), ["17/1/0", "17/2/0"], "a tile last wanted 1 s ago is still kept");
});

test("E029 planTour: every tile a held view wants, once, at the first time it is wanted, in deadline order", () => {
  // A 4 x 4 block of z17 tiles and their z16 and z15 parents around Sasebo.
  const candidates: TileAddress[] = [];
  const x0 = 112760, y0 = 52720;
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) candidates.push({ z: 17, x: x0 + i, y: y0 + j });
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) candidates.push({ z: 16, x: (x0 >> 1) + i, y: (y0 >> 1) + j });
  candidates.push({ z: 15, x: x0 >> 2, y: y0 >> 2 });
  const lng = ((x0 + 2) / 2 ** 17) * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y0 + 2)) / 2 ** 17))) * 180) / Math.PI;
  const script = parseShotScript({ shots: [{ type: "hold", duration_s: 2, look_at: { lng, lat }, camera: { zoom: 17.5, pitch: 0, bearing: 0 } }] });
  const start = cameraOfMapView({ lng, lat, zoom: 17.5, pitch: 0, bearing: 0 }, 600);
  const needs = planTour(script.shots, start, { candidates, width: 800, height: 600, maxBytes: 40e6, maxSplats: 4e6, knownBytes: () => 1e6, priorBytes: () => 1e6 });
  assert.ok(needs.length > 0);
  assert.equal(new Set(needs.map((n) => n.key)).size, needs.length, "each tile once");
  assert.ok(needs.every((n) => n.t === 0), "a still camera wants everything at the start");
  assert.ok(needs.every((n) => n.until >= 1.75), "and still wants it at the end");
  assert.ok(needs.every((n, i) => i === 0 || needs[i - 1]!.t <= n.t));
});

test("E066c planTour with coverZoom: the cover of the route is due at the start and kept as long as the route passes over it", () => {
  // Two z17 tiles a long way apart (different z14 parents), a z14 parent each: a cut from one to the other at 2 s.
  const a: TileAddress = { z: 17, x: 112760, y: 52720 }, b: TileAddress = { z: 17, x: 112960, y: 52720 };
  const parent = (t: TileAddress): TileAddress => ({ z: 14, x: t.x >> 3, y: t.y >> 3 });
  const candidates = [a, b, parent(a), parent(b)];
  const at = (t: TileAddress) => ({ lng: ((t.x + 0.5) / 2 ** 17) * 360 - 180, lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (t.y + 0.5)) / 2 ** 17))) * 180) / Math.PI });
  const hold = (t: TileAddress) => ({ type: "hold", duration_s: 2, look_at: at(t), camera: { zoom: 18.5, pitch: 0, bearing: 0 } });
  const script = parseShotScript({ shots: [hold(a), hold(b)] });
  const start = cameraOfMapView({ ...at(a), zoom: 18.5, pitch: 0, bearing: 0 }, 600);
  const base = { candidates, width: 400, height: 300, maxBytes: 40e6, maxSplats: 4e6, knownBytes: () => 1e6, priorBytes: () => 1e6 };
  const without = planTour(script.shots, start, base), withCover = planTour(script.shots, start, { ...base, coverZoom: 14 });
  assert.equal(without.filter((n) => n.tile.z === 14).length, 0);
  const covers = withCover.filter((n) => n.tile.z === 14);
  assert.equal(covers.length, 2, "one cover tile for each place the route reaches");
  assert.ok(covers.every((n) => n.t === 0), "both due at the start, though the second place comes at 2 s");
  const second = covers.find((n) => n.key === `14/${parent(b).x}/${parent(b).y}`)!;
  assert.ok(second.until >= 3.5, "kept to the end of its place");
  assert.equal(withCover.length, without.length + 2);
});

test("E043 nextRequests: a tile the tour is done with is not requested again", () => {
  const needs = [need("17/0/0", 0, 1e6, 5), need("17/1/0", 0, 1e6, 30)];
  const none = (): "none" => "none";
  assert.deepEqual(nextRequests(needs, 6, none, 6, 1e9).map((n) => n.key), ["17/0/0", "17/1/0"], "last wanted 1 s ago: still within 2 s");
  assert.deepEqual(nextRequests(needs, 8, none, 6, 1e9).map((n) => n.key), ["17/1/0"], "last wanted 3 s ago: done with");
});

test("E043 the route scheduler against the streamer's cache: each tile of a long tour is fetched once", async () => {
  // 200 tiles, each wanted for 1 s, one starting every 0.25 s (the Sasebo tour wants about 217); the demo's settings: cache 64,
  // 6 loads in flight, the scheduler every 100 ms with the tour's clock. Loads take 50 ms. Before E043 the tiles the camera had
  // passed were evicted and requested again on every tick.
  const needs = Array.from({ length: 200 }, (_, i) => need(`17/${i}/0`, i * 0.25, 1e6, i * 0.25 + 1));
  const loads = new Map<string, number>();
  const { TileStreamer } = await import("../demo/src/tile-streamer.js");
  const streamer = new TileStreamer<string>({
    candidates: needs.map((n) => n.tile),
    cache: 64,
    load: async (t) => { const k = `${t.z}/${t.x}/${t.y}`; loads.set(k, (loads.get(k) ?? 0) + 1); await new Promise((r) => setTimeout(r, 5)); return k; },
    onReady: () => {},
  });
  for (let tourTime = 0; tourTime <= 52; tourTime += 0.1) {
    streamer.request(nextRequests(needs, tourTime, (k) => streamer.state(k), Math.max(0, 6 - streamer.inflightCount), 120e6).map((n) => n.tile));
    streamer.protect(keptTiles(needs, tourTime, 120e6));
    await new Promise((r) => setTimeout(r, 1)); // let the loads in flight arrive now and then
  }
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(loads.size, 200, "every tile fetched");
  assert.equal(Math.max(...loads.values()), 1, "and fetched once");
});

test("planTour from far above (nagasaki-all's opening, about 119 km up) still wants tiles", () => {
  const script = parseShotScript(JSON.parse(readFileSync("demo/shots/nagasaki-all.json", "utf8")));
  const height = 800, width = 1280;
  const start = cameraOfMapView({ lng: 129.6, lat: 33.0, zoom: 9, pitch: 45, bearing: 0 }, height);
  const bounds = boundsIndex([128.1, 31.9, 130.4, 34.8], 6, 17);
  const needs = planTour([script.shots[0]!], start, { candidates: bounds, width, height, maxBytes: 40e6, maxSplats: 4e6, knownBytes: () => undefined, priorBytes: () => 1e6 });
  assert.ok(needs.some((n) => n.t === 0), "the first view has tiles");
});

test("mergeNeeds: each tile once, earliest first and latest last, in deadline order", () => {
  const merged = mergeNeeds([need("17/0/0", 0, 1, 2), need("17/1/0", 5, 1, 6)], [need("17/1/0", 3, 1, 9), need("17/2/0", 1, 1, 1)]);
  assert.deepEqual(merged.map((n) => [n.key, n.t, n.until]), [["17/0/0", 0, 2], ["17/2/0", 1, 1], ["17/1/0", 3, 9]]);
});
