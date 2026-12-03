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
