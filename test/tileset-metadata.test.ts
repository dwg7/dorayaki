import assert from "node:assert/strict";
import { test } from "node:test";
import { tilesetProvenance, tilesetSummary } from "../src/tileset-metadata.js";

const manifest = (tiles: number) => ({
  name: "n", attribution: "a", verticalDatum: "d", centre: [1, 2] as [number, number], maxzoom: 17, bounds: [0, 0, 1, 1],
  tiles: Array.from({ length: tiles }, (_, i) => ({ z: 17, x: i, y: i, levels: [1], bytes: 12 })),
  stats: { inputs: ["/somewhere/on/a/disk.las"], workers: 3, points: 10, tiles, maxzoomTiles: tiles, tileBytes: 12 * tiles, perZoom: { "17": { tiles, splats: tiles, bytes: 12 * tiles } } },
});

test("an archive's summary does not grow with its tiles and names no file", () => {
  const small = JSON.stringify(tilesetSummary(manifest(1)));
  const large = JSON.stringify(tilesetSummary(manifest(60000)));
  assert.ok(large.length < small.length + 40, `${small.length} -> ${large.length} B`);
  assert.ok(!large.includes("disk.las") && !large.includes('"inputs"') && !large.includes('"levels"'));
  assert.equal(tilesetSummary(manifest(60000)).tileCount, 60000);
});

test("provenance counts the files read with the same rules, and says nothing a record did not", () => {
  const rules = { noColor: "drop", minZ: -30, colorMatched: true, colorTable: "abc" };
  const p = tilesetProvenance([{ ...rules, dropped: 2, belowMinZ: 1 }, {}, { ...rules, dropped: 3, belowMinZ: 0 }], { builder: "1234abc", colorOffsets: "def" });
  assert.deepEqual(p, {
    builder: "1234abc", colorOffsets: "def", files: 3,
    scatterRules: [{ files: 2, noColor: "drop", minZ: -30, colorTable: "abc" }, { files: 1 }],
    droppedNoColor: 5, droppedBelowMinZ: 1,
  });
  const many = tilesetProvenance(Array.from({ length: 8000 }, () => ({ ...rules })));
  assert.ok(JSON.stringify(many).length < 300);
  assert.deepEqual(tilesetSummary(manifest(1), many).provenance, many);
});
