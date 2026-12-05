import assert from "node:assert/strict";
import { test } from "node:test";

import { ChurnLedger } from "../demo/src/churn.js";

const parent = { z: 16, x: 10, y: 10 }, child = { z: 17, x: 20, y: 21 }, other = { z: 17, x: 90, y: 90 };
const drawn = (...t: Array<{ z: number; x: number; y: number }>) => t.map((tile) => ({ tile, bytes: 1e6, splats: 10 }));

test("churn ledger: how tiles leave the drawn set, with the camera still or moved", () => {
  const c = new ChurnLedger();
  c.set(0, drawn(child, other), "A", "start", () => true);
  c.set(1, drawn(parent), "A", "dem", (t) => t !== other);
  const s = c.summary();
  assert.equal(s.leftCoarser.count, 1);
  assert.equal(s.leftCoarserStillCamera.count, 1);
  assert.deepEqual([s.leftGone.count, s.leftGoneInView.count, s.setsStillCamera], [1, 0, 1]);
  c.set(2, drawn(child), "B", "move", () => true);
  assert.equal(c.summary().leftFiner.count, 1);
  assert.equal(c.summary(2).leftCoarser.count, 0, "since");
});

test("churn ledger: fetched again, and churn within the window after a drop", () => {
  const c = new ChurnLedger();
  const held = [{ tile: child, bytes: 2e6 }];
  c.fetch(0, "17/20/21", 2e6);
  c.residents(1, held);
  c.residents(2, []);
  c.fetch(10_000, "17/20/21", 2e6);
  c.residents(10_001, held);
  c.residents(20_000, []);
  c.fetch(90_000, "17/20/21", 2e6);
  const s = c.summary();
  assert.deepEqual([s.fetches.count, s.fetchedAgain.count, s.churn.count, s.drops.count, s.heldMaxMB], [3, 2, 1, 2, 2]);
});

test("churn ledger: detail taken back is a loaded tile that a later choice covers with a coarser one", () => {
  const c = new ChurnLedger();
  c.selected(0, [child, other], "A", "start");
  c.fetch(1, "17/20/21", 2e6); // `other` has not arrived
  c.selected(2, [parent], "A", "dem");
  const s = c.summary();
  assert.deepEqual([s.selections, s.selectionsStillCamera, s.takenBack.count, s.takenBackStillCamera.MB], [2, 1, 1, 2]);
  c.selected(3, [child], "B", "move");
  c.selected(4, [parent], "C", "move");
  const t = c.summary(3);
  assert.deepEqual([t.takenBack.count, t.takenBackStillCamera.count], [1, 0]);
});
