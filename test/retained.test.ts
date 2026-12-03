import { test } from "node:test";
import assert from "node:assert/strict";
import { Retained } from "../demo/src/retained.js";

test("E055 retained: the least recently left goes first when the byte budget is exceeded", () => {
  const r = new Retained<string>(100, 10);
  assert.deepEqual(r.put("a", "A", 40), []);
  assert.deepEqual(r.put("b", "B", 40), []);
  assert.deepEqual(r.put("c", "C", 40), ["A"]);
  assert.deepEqual([r.count, r.bytes], [2, 80]);
});

test("E055 retained: a count cap holds beside the bytes", () => {
  const r = new Retained<string>(1000, 2);
  r.put("a", "A", 1);
  r.put("b", "B", 1);
  assert.deepEqual(r.put("c", "C", 1), ["A"]);
});

test("E055 retained: an entry taken back is no longer kept, and a later put makes it the newest", () => {
  const r = new Retained<string>(100, 10);
  r.put("a", "A", 40);
  r.put("b", "B", 40);
  assert.equal(r.take("a"), "A");
  assert.equal(r.take("a"), undefined);
  assert.equal(r.bytes, 40);
  r.put("a", "A", 40);
  assert.deepEqual(r.put("c", "C", 40), ["B"]);
});

test("E055 retained: a value over the whole budget is handed back and evicts nothing; a zero budget keeps nothing", () => {
  const r = new Retained<string>(100, 10);
  r.put("a", "A", 90);
  assert.deepEqual(r.put("big", "BIG", 101), ["BIG"]);
  assert.equal(r.get("a"), "A");
  assert.deepEqual(new Retained<string>(0, 10).put("a", "A", 1), ["A"]);
});

test("E055 retained: another value under the same key hands the old one back; drain empties", () => {
  const r = new Retained<string>(100, 10);
  r.put("a", "A", 10);
  assert.deepEqual(r.put("a", "A2", 20), ["A"]);
  assert.equal(r.bytes, 20);
  assert.deepEqual(r.drain(), ["A2"]);
  assert.deepEqual([r.count, r.bytes], [0, 0]);
});
