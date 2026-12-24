import assert from "node:assert/strict";
import { test } from "node:test";

import { withRetries } from "../demo/src/retry.js";

const noWait = async (): Promise<void> => {};

test("F7: a startup fetch is tried again after each delay, and its error comes out after the last", async () => {
  let calls = 0;
  assert.equal(await withRetries(async () => { if (++calls < 3) throw new Error("network"); return "ok"; }, [1, 1, 1], noWait), "ok");
  assert.equal(calls, 3);
  let n = 0;
  await assert.rejects(withRetries(async () => { n++; throw new Error("still down"); }, [1, 1], noWait), /still down/);
  assert.equal(n, 3, "the first try and one after each delay");
  assert.equal(await withRetries(async () => 7, [], noWait), 7);
});
