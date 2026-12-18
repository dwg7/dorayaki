import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { writeFileAtomic } from "../src/atomic-write.js";

test("writeFileAtomic leaves the whole file, replaces an old one, and no temporary file", () => {
  const dir = mkdtempSync(join(tmpdir(), "atomic-"));
  try {
    const path = join(dir, "marker.json");
    writeFileAtomic(path, JSON.stringify({ a: 1 }));
    assert.equal(readFileSync(path, "utf8"), '{"a":1}');
    writeFileAtomic(path, new Uint8Array([1, 2, 3, 4]));
    assert.deepEqual([...readFileSync(path)], [1, 2, 3, 4], "an existing file is replaced");
    writeFileAtomic(path, new Uint8Array(0));
    assert.equal(readFileSync(path).byteLength, 0, "zero bytes are written too");
    assert.deepEqual(readdirSync(dir), ["marker.json"], "no .tmp file is left");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("writeFileAtomic into a missing directory fails and leaves nothing", () => {
  const dir = mkdtempSync(join(tmpdir(), "atomic-"));
  try {
    writeFileSync(join(dir, "x"), "old");
    assert.throws(() => writeFileAtomic(join(dir, "no-such-dir", "f"), "data"));
    assert.equal(existsSync(join(dir, "no-such-dir")), false);
    assert.equal(readFileSync(join(dir, "x"), "utf8"), "old");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
