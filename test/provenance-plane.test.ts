import assert from "node:assert/strict";
import { test } from "node:test";
import { gunzipSync, gzipSync } from "node:zlib";

import { inferredFrames, readInferredPart } from "../src/inferred.js";
import { concatFrames, encodeFrame, extractClassPlanes, extractSurfelBlocks, readFrames, wrapInferredBlock, wrapProvenancePlane, wrapSurfelBlock } from "../src/mlt-frame.js";
import { decodeProvenancePlane, encodeProvenancePlane, readProvenancePlane, ProvenancePlaneError } from "../src/provenance-plane.js";
import { surfelToSplat } from "../src/splat.js";
import { decodeSurfelBlock, encodeSurfelBlock } from "../src/surfel-block.js";
import { generatePlane } from "../src/fixtures/plane.js";

const splats = generatePlane({ tileWidthMetres: 100 }).slice(0, 5).map(surfelToSplat);
const codes = Uint8Array.of(1, 2, 2, 1, 2);
const gz = (b: Uint8Array) => new Uint8Array(gzipSync(b));
const inflate = (b: Uint8Array, max: number) => new Uint8Array(gunzipSync(b, { maxOutputLength: Math.max(1, max) }));
const code = (c: string) => (e: unknown) => e instanceof ProvenancePlaneError && e.code === c;

test("a provenance plane round-trips, raw and gzip, and with no splats", async () => {
  for (const g of [undefined, gz]) {
    const plane = readProvenancePlane(encodeProvenancePlane(codes, g));
    assert.equal(plane.count, 5);
    assert.deepEqual(await decodeProvenancePlane(plane, inflate), codes);
    assert.equal((await decodeProvenancePlane(readProvenancePlane(encodeProvenancePlane(new Uint8Array(0), g)), inflate)).length, 0);
  }
});

test("a provenance plane rejects a wrong count, truncated input and reserved codes", async () => {
  const body = encodeProvenancePlane(codes);
  assert.throws(() => readProvenancePlane(body.subarray(0, 8)), code("TRUNCATED_HEADER"));
  assert.throws(() => readProvenancePlane(body.subarray(0, body.length - 1)), code("LENGTH_MISMATCH"));
  const zipped = readProvenancePlane(encodeProvenancePlane(codes, gz));
  await assert.rejects(decodeProvenancePlane({ ...zipped, count: 6 }, inflate), code("LENGTH_MISMATCH"));
  assert.throws(() => encodeProvenancePlane(Uint8Array.of(200)), code("INVALID_CODE"));
});

test("inferred splats travel in frames an unaware reader skips", () => {
  const observed = wrapSurfelBlock(encodeSurfelBlock(splats));
  const tile = concatFrames([observed, ...inferredFrames(splats, codes, gz)]);
  assert.equal(extractSurfelBlocks(tile).length, 1);
  assert.equal(extractClassPlanes(tile).length, 0);
  assert.equal(decodeSurfelBlock(extractSurfelBlocks(tile)[0]!).length, splats.length);
  // A reader that knows only the frames it wants walks past the others by their sizes.
  assert.deepEqual(readFrames(tile).map((f) => f.tag), [0xd0, 0xd3, 0xd2]);
  const part = readInferredPart(tile)!;
  assert.equal(part.plane.count, 5);
  assert.equal(decodeSurfelBlock(part.block).length, 5);
});

test("a tile without the frames has observed splats only; no splats write no frames", () => {
  assert.equal(readInferredPart(wrapSurfelBlock(encodeSurfelBlock(splats))), undefined);
  assert.deepEqual(inferredFrames([], new Uint8Array(0)), []);
  assert.equal(readInferredPart(encodeFrame(0x7e, new Uint8Array(3))), undefined);
});

test("an inferred block without its plane, or of another count, is refused, and no inferred splat can be coded observed", () => {
  const block = wrapInferredBlock(encodeSurfelBlock(splats));
  assert.throws(() => readInferredPart(block));
  assert.throws(() => readInferredPart(concatFrames([block, wrapProvenancePlane(encodeProvenancePlane(Uint8Array.of(1, 1)))])));
  assert.throws(() => inferredFrames(splats, Uint8Array.of(1, 0, 1, 1, 1)));
  assert.throws(() => inferredFrames(splats, Uint8Array.of(1)));
});
