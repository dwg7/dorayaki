import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { build } from "esbuild";

import { writeLas12Format3 } from "../src/pointcloud/las.js";

test("equaltiles:build leaves out points below DORAYAKI_MIN_Z, and says the lowest splat of each order", async () => {
  const dir = mkdtempSync(join(tmpdir(), "eqbuild-"));
  try {
    const script = join(dir, "build.mjs");
    await build({ entryPoints: ["scripts/equaltiles-build.ts"], bundle: true, platform: "node", format: "esm", outfile: script, logLevel: "warning" });
    const points = Array.from({ length: 400 }, (_, i) => ({ x: -20000 + (i % 20), y: 11000 + Math.floor(i / 20), z: 5, cls: 1, rgb: [30000, 30000, 30000] as [number, number, number] }));
    points.push({ x: -19990, y: 11010, z: -10000, cls: 1, rgb: [30000, 30000, 30000] });
    writeFileSync(join(dir, "a.las"), writeLas12Format3(points));
    const run = (out: string, minZ?: string) => {
      const env = { ...process.env, DORAYAKI_EQ_OUTPUT: "equat", ...(minZ ? { DORAYAKI_MIN_Z: minZ } : {}) };
      return JSON.parse(execFileSync(process.execPath, [script, join(dir, "a.las"), "1", join(dir, out), "t", "14"], { env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })) as { points: number; perOrder: Record<string, { lowestMetres: number }> };
    };
    const all = run("all"), cut = run("cut", "-30");
    assert.equal(all.points, 401);
    assert.ok(all.perOrder["15"]!.lowestMetres < -9000);
    assert.equal(cut.points, 400);
    assert.ok(cut.perOrder["15"]!.lowestMetres > 0);
    assert.ok(readFileSync(join(dir, "cut", "bundle.equat")).length > 0);
    assert.notEqual(spawnSync(process.execPath, [script, join(dir, "a.las"), "1", join(dir, "x"), "t", "14"], { env: { ...process.env, DORAYAKI_MIN_Z: "low" } }).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
