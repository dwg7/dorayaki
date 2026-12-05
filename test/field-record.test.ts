import assert from "node:assert/strict";
import { test } from "node:test";

import { FieldRecord, Histogram, resourceKind } from "../demo/src/field-record.js";

test("field record: percentiles of frame intervals", () => {
  const h = new Histogram();
  assert.equal(h.percentile(0.95), null);
  for (let i = 1; i <= 100; i++) h.add(i);
  h.add(5000);
  assert.deepEqual(h.summary(), { frames: 101, p50: 51, p95: 96, p99: 100, max: 5000 });
});

test("field record: first, again, aborted and asked again after an abort", () => {
  const r = new FieldRecord();
  r.request("17/1/1", 0, 10, 1e6, "ok");
  r.request("17/1/1", 20, 30, 1e6, "ok");
  r.request("17/2/2", 40, 50, 0, "aborted");
  r.request("17/2/2", 60, 70, 2e6, "ok");
  r.request("17/2/2", 80, 90, 2e6, "ok");
  r.request("17/3/3", 80, 90, 0, "missing");
  const s = r.summary().splatTiles as Record<string, unknown>;
  assert.deepEqual(s, {
    requests: 6, firstTime: { count: 2, MB: 3 }, again: { count: 2, MB: 3 }, missing: 1, aborted: 1, failed: 0,
    askedAfterAbort: 1, arrivedAfterAbort: { count: 1, MB: 2 },
  });
});

test("field record: frames per second and per condition; responses by kind", () => {
  const r = new FieldRecord();
  r.frame(16, "hand-terrain");
  r.second({ ms: 1000 });
  r.frame(40, "tour-terrain");
  r.second({ ms: 2000 });
  r.second({ ms: 3000 });
  assert.deepEqual(r.seconds.map((s) => (s.frames as { frames: number }).frames), [1, 1, 0]);
  const f = r.summary().frames as Record<string, { frames: number; p95: number | null }>;
  assert.equal(f.all!.frames, 2);
  assert.equal(f["tour-terrain"]!.p95, 40);
  r.resource("splats", { transferSize: 100, encodedBodySize: 90 });
  r.resource("splats", { transferSize: 0, encodedBodySize: 90 });
  r.resource("splats", { transferSize: 0, encodedBodySize: 0 });
  assert.deepEqual(r.resources.splats, { responses: 3, transferBytes: 100, fromCache: 1, noSize: 1 });
});

test("field record: kinds of addresses", () => {
  const marks = ["/dorayaki-", "http://127.0.0.1:8090/"];
  assert.equal(resourceKind("https://stars.optgeo.org/dorayaki-nagasaki/15/1/2?v=1", marks), "splats");
  assert.equal(resourceKind("http://127.0.0.1:8090/17/1/2", marks), "splats");
  assert.equal(resourceKind("https://data.source.coop/x/dorayaki-hk-central-dtm.pmtiles", marks), "dem");
  assert.equal(resourceKind("https://stars.optgeo.org/mapterhorn-japan-bridge/12/1/2", marks), "dem");
  assert.equal(resourceKind("https://stars.optgeo.org/style/bvmap-nightsky", marks), "basemap");
  assert.equal(resourceKind("https://dwg7.unopengis.org/dorayaki/viewer.html", marks), "other");
});
