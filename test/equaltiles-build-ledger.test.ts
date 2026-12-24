import assert from "node:assert/strict";
import { test } from "node:test";

import { inputSignature, sliceSetProblem } from "../src/equaltiles/build-ledger.js";

test("inputSignature changes with the recipe and with a shard's name, size or time, not with the order", () => {
  const a = { name: "1_2_3/a.bin", size: 15, mtimeMs: 1 }, b = { name: "1_2_3/b.bin", size: 30, mtimeMs: 1 };
  const sig = inputSignature({ cell: 1, latitude: "authalic" }, [a, b]);
  assert.equal(inputSignature({ latitude: "authalic", cell: 1 }, [b, a]), sig);
  for (const other of [
    inputSignature({ cell: 2, latitude: "authalic" }, [a, b]),
    inputSignature({ cell: 1, latitude: "geodetic" }, [a, b]),
    inputSignature({ cell: 1, latitude: "authalic" }, [a]),
    inputSignature({ cell: 1, latitude: "authalic" }, [a, { ...b, size: 45 }]),
    inputSignature({ cell: 1, latitude: "authalic" }, [a, { ...b, mtimeMs: 2 }]),
  ]) assert.notEqual(other, sig);
});

test("sliceSetProblem wants every slice of one count", () => {
  assert.equal(sliceSetProblem(["slice-0-of-1.json"]), undefined);
  assert.equal(sliceSetProblem(["slice-1-of-2.json", "slice-0-of-2.json", "slice-0-of-2.journal"]), undefined);
  assert.match(sliceSetProblem([])!, /no slice/);
  assert.match(sliceSetProblem(["slice-0-of-3.json", "slice-2-of-3.json"])!, /slice 1 of 3/);
  assert.match(sliceSetProblem(["slice-0-of-1.json", "slice-0-of-3.json"])!, /different slice counts/);
});
