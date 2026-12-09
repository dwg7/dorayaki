import assert from "node:assert/strict";
import { test } from "node:test";

test("E029: the waiting state of the tour control: no estimate before 4 s, then about, then more than a minute", async () => {
  const { bufferingState } = await import("../demo/src/status-format.js");
  assert.equal(bufferingState(0.5, Infinity).text, "Loading tiles before the tour · 0 s, measuring the line");
  assert.equal(bufferingState(2, 370).text, "Loading tiles before the tour · 2 s, measuring the line");
  assert.equal(bufferingState(5.2, 4.1).text, "Loading tiles before the tour · 5 s, about 5 s more");
  assert.equal(bufferingState(6, 90).text, "Loading tiles before the tour · 6 s, more than a minute");
  assert.equal(bufferingState(6, 90).busy, true);
});
