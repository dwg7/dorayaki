/// <reference lib="dom" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { SurfelLayer, type LayerTile, type RetainOptions } from "../demo/src/surfel-layer.js";

/** A WebGL context that only counts: every method succeeds, and the calls the tests look at are tallied. */
function fakeGl() {
  const calls = { vaoMade: 0, vaoDeleted: 0, uploads: 0, finish: 0 };
  const gl = new Proxy({} as Record<string, unknown>, {
    get: (_t, name: string) => {
      if (/^[A-Z0-9_]+$/.test(name)) return 1; // constants
      return (...args: unknown[]) => {
        if (name === "createVertexArray") calls.vaoMade++;
        if (name === "deleteVertexArray") calls.vaoDeleted++;
        if (name === "bufferData" && args[1] instanceof Uint8Array) calls.uploads++;
        if (name === "finish") calls.finish++;
        if (name === "getExtension") return null;
        return {};
      };
    },
  }) as unknown as WebGL2RenderingContext;
  return { gl, calls };
}
const map = { triggerRepaint: () => {}, getZoom: () => 16 };
const options = { defaultProjectionData: { mainMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } };
const tile = (x: number, count = 100): LayerTile => ({ tile: { z: 16, x, y: 25000 }, packed: { count, records: new Uint8Array(12 * count), zOrigin: 0, zStep: 1, scaleLog2Min: 0 } });
const bare = (t: LayerTile): LayerTile => ({ tile: t.tile });

function setup(retain?: RetainOptions) {
  const { gl, calls } = fakeGl();
  const layer = new SurfelLayer("s", [], retain);
  layer.onAdd(map as never, gl);
  const show = (...tiles: LayerTile[]): void => { layer.setTiles(tiles); layer.render(gl, options as never); };
  return { layer, gl, calls, show };
}

test("E055: a tile that leaves and returns is drawn from its retained buffers, with or without its data", () => {
  const { layer, calls, show } = setup();
  const a = tile(1), b = tile(2);
  show(a);
  show(b);
  assert.deepEqual([calls.uploads, calls.vaoDeleted, layer.retainedSize.tiles], [2, 0, 1]);
  show(a);
  show(bare(b));
  assert.deepEqual([calls.uploads, calls.vaoDeleted, layer.retainedHits], [2, 0, 2]);
  assert.equal(layer.lastDraw?.surfels, 100);
});

test("E055: beyond the byte budget the least recently left is freed and uploaded again on return", () => {
  const { layer, calls, show } = setup({ bytes: 2000, tiles: 128 }); // one tile of 100 splats is 1332 bytes
  show(tile(1));
  show(tile(2));
  show(tile(3));
  assert.deepEqual([calls.vaoDeleted, layer.retainedSize.tiles], [1, 1]);
  show(tile(1));
  assert.equal(calls.uploads, 4);
});

test("E055: a zero budget frees a tile as soon as it leaves, as before", () => {
  const { calls, show } = setup({ bytes: 0, tiles: 128 });
  show(tile(1));
  show(tile(2));
  show(tile(1));
  assert.deepEqual([calls.uploads, calls.vaoDeleted], [3, 2]);
});

test("E055: dropRetained frees what is retained, and removing the layer frees everything", () => {
  const { layer, gl, calls, show } = setup();
  show(tile(1));
  show(tile(2));
  layer.dropRetained();
  show(tile(2));
  assert.deepEqual([calls.vaoDeleted, layer.retainedSize.tiles], [1, 0]);
  show(tile(3));
  layer.onRemove(map as never, gl);
  assert.equal(calls.vaoDeleted, calls.vaoMade);
});

test("E055: class codes reach a tile that left before they could be applied", () => {
  const { layer, gl, calls, show } = setup();
  const a = tile(1);
  show(a);
  layer.setTiles([tile(2)]);
  layer.setTileClasses(a.tile, new Uint8Array(100));
  const before = calls.uploads;
  layer.render(gl, options as never);
  assert.equal(calls.uploads - before, 2, "the new tile's records and the retained tile's codes");
});

test("E065: onFirstDraw tells each tile once, after the frame that drew it, and again when it comes back", () => {
  const { layer, gl, show } = setup();
  const told: string[] = [];
  layer.onFirstDraw = (t) => told.push(`${t.x}`);
  show(tile(1));
  show(tile(1), tile(2));
  layer.render(gl, options as never);
  assert.deepEqual(told, ["1", "2"]);
  show(tile(2));
  show(tile(1), tile(2));
  assert.deepEqual(told, ["1", "2", "1"]);
});

test("E065: a tile that is not drawn this frame is not told, and a throwing callback does not stop the frame", () => {
  const { layer, show } = setup();
  const told: number[] = [];
  const other: LayerTile = { tile: { z: 15, x: 1, y: 1 }, packed: tile(1).packed! }; // the layer draws the zoom the map is at: 16
  layer.onFirstDraw = (t, ms) => { told.push(t.z); assert.ok(ms > 0); throw new Error("the viewer's bug"); };
  const log = console.error;
  console.error = () => {};
  try {
    show(tile(1), other);
  } finally { console.error = log; }
  assert.deepEqual(told, [16]);
  assert.equal(layer.lastDraw?.tiles, 1);
});

test("E065: replaces and the load state are kept for the looks to come, and change nothing drawn", () => {
  const { layer, calls, show } = setup();
  const cover = { z: 14, x: 1, y: 6250 };
  show({ ...tile(1), replaces: [cover] });
  assert.deepEqual(layer.replacesOf(tile(1).tile), [cover]);
  show(bare(tile(1)));
  assert.deepEqual(layer.replacesOf(tile(1).tile), []);
  assert.deepEqual(layer.replacesOf(tile(9).tile), []);
  assert.deepEqual(layer.getLoadState(), { moving: false, settled: false });
  const state = { moving: true, settled: false };
  layer.setLoadState(state);
  state.moving = false;
  assert.deepEqual(layer.getLoadState(), { moving: true, settled: false });
  assert.equal(layer.lastDraw?.surfels, 100);
  assert.equal(calls.uploads, 1);
});

test("E067: the surface look has an offscreen pass only while it is on, draws and composites, and reports first draws", () => {
  const { layer, gl, show } = setup();
  assert.equal(layer.prerender, undefined);
  layer.look = "surface";
  assert.equal(typeof layer.prerender, "function");
  const told: number[] = [];
  layer.onFirstDraw = (t) => told.push(t.x);
  layer.setTiles([tile(1), tile(2)]);
  layer.prerender!(gl, options as never);
  layer.render(gl, options as never);
  assert.equal(layer.lastDraw?.tiles, 2);
  assert.equal(layer.lastDraw?.surfels, 200);
  assert.deepEqual(told, [1, 2]);
  show(tile(1), tile(2)); // a frame whose offscreen pass did not run is drawn flat, and tiles are not told twice
  assert.deepEqual(told, [1, 2]);
  layer.look = "flat";
  assert.equal(layer.prerender, undefined);
});

test("E067: without depth testing the surface look draws flat", () => {
  const { layer, gl } = setup();
  layer.look = "surface";
  layer.depthTest = false;
  layer.setTiles([tile(1)]);
  layer.prerender!(gl, options as never);
  layer.render(gl, options as never);
  assert.equal(layer.lastDraw?.surfels, 100);
});
