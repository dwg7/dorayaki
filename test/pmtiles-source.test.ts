import assert from "node:assert/strict";
import { test } from "node:test";

import type { RangeResponse, Source } from "pmtiles";

import { isPmtilesUrl, loadPmtiles, pmtilesHref } from "../demo/src/pmtiles-source.js";
import { PmtilesTileType, writePmtiles } from "../src/pmtiles.js";

const tiles = [{ z: 14, x: 1, y: 2, data: Uint8Array.of(1, 2, 3) }, { z: 14, x: 2, y: 2, data: Uint8Array.of(4, 5) }];
const archive = writePmtiles(tiles, { tileType: PmtilesTileType.Mlt, bounds: [-10, -5, 10, 5], center: [1, 2, 14], metadata: { attribution: "someone" } });

/** The archive in memory; `fail` makes the next reads fail, `hold` makes tile reads wait for the abort. */
function memory() {
  const state = { reads: 0, fail: 0, opened: 0 };
  const open = (): Source => {
    state.opened++;
    return {
      getKey: () => "memory",
      async getBytes(offset: number, length: number, signal?: AbortSignal): Promise<RangeResponse> {
        state.reads++;
        if (state.fail > 0) { state.fail--; throw new Error("reset"); }
        signal?.throwIfAborted();
        return { data: archive.slice(offset, offset + length).buffer };
      },
    };
  };
  return { state, open };
}

test("isPmtilesUrl: archives by name or scheme, not TileJSON or tile templates", () => {
  for (const u of ["a/b.pmtiles", "https://x.test/b.pmtiles?v=1", "pmtiles://https://x.test/b"]) assert.ok(isPmtilesUrl(u), u);
  for (const u of ["tiles/x/tilejson.json", "https://x.test/dorayaki-kawazu?v=2", "tiles/dem/{z}/{x}/{y}.png"]) assert.ok(!isPmtilesUrl(u), u);
  assert.equal(pmtilesHref("pmtiles://tiles/a.pmtiles", "http://localhost/demo/"), "http://localhost/demo/tiles/a.pmtiles");
});

test("loadPmtiles: the tile source from the header and metadata; tiles read, a missing one null", async () => {
  const m = memory();
  const s = await loadPmtiles("a.pmtiles", "http://localhost/", m.open);
  assert.deepEqual(s.bounds, [-10, -5, 10, 5]);
  assert.deepEqual([s.minzoom, s.maxzoom, s.center, s.attribution], [14, 14, [1, 2], "someone"]);
  assert.deepEqual([...(await s.read!({ z: 14, x: 1, y: 2 }))!], [1, 2, 3]);
  assert.deepEqual([...(await s.read!({ z: 14, x: 2, y: 2 }))!], [4, 5]);
  assert.equal(await s.read!({ z: 14, x: 3, y: 3 }), null);
});

test("loadPmtiles: an aborted read rejects and the archive goes on", async () => {
  const m = memory();
  const s = await loadPmtiles("a.pmtiles", "http://localhost/", m.open);
  const c = new AbortController();
  const p = s.read!({ z: 14, x: 1, y: 2 }, c.signal);
  c.abort();
  await assert.rejects(p);
  assert.equal(m.state.opened, 1, "an abort is not a failure");
  assert.deepEqual([...(await s.read!({ z: 14, x: 1, y: 2 }))!], [1, 2, 3]);
});

test("loadPmtiles: after a failed read the next try asks the server again", async () => {
  const m = memory();
  const s = await loadPmtiles("a.pmtiles", "http://localhost/", m.open);
  m.state.fail = 1;
  await assert.rejects(s.read!({ z: 14, x: 1, y: 2 }), /reset/);
  assert.deepEqual([...(await s.read!({ z: 14, x: 1, y: 2 }))!], [1, 2, 3]);
});
