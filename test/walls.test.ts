import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { fixtureWalls, wallError } from "../src/fixtures/wall-error.js";
import { wallFixture, ROOF_RGB, GROUND_RGB, type WallFixtureName } from "../src/fixtures/walls.js";
import { readInferredPart } from "../src/inferred.js";
import { writeLas12Format3 } from "../src/pointcloud/las.js";
import { PROVENANCE_WALL_FLAT, PROVENANCE_WALL_NEAR_COLOR } from "../src/provenance-plane.js";
import { splatAxes, splatAxisOrder } from "../src/splat.js";
import { decodeSurfelBlock } from "../src/surfel-block.js";

const run = (name: WallFixtureName) => {
  const fixture = wallFixture(name);
  const walls = fixtureWalls(fixture);
  return { fixture, walls, error: wallError(fixture, walls.splats) };
};

for (const [name, median, covered] of [["box", 0.25, 0.99], ["courtyard", 0.35, 0.99], ["touching", 0.4, 0.97]] as const) {
  test(`walls of the ${name} fixture stand where its walls are`, () => {
    const { walls, error } = run(name);
    assert.ok(walls.splats.length > 500);
    assert.equal(error.stray, 0);
    assert.ok(error.median < median, `median ${error.median}`);
    assert.ok(error.covered > covered, `covered ${error.covered}`);
  });
}

test("wall splats are upright: the normal is horizontal", () => {
  for (const s of run("box").walls.splats) assert.ok(Math.abs(splatAxes(s)[splatAxisOrder(s)[0]]![2]) < 1e-6);
});

test("where wall points were observed, no splat is inferred", () => {
  const { walls } = run("partial");
  const plain = run("box").walls;
  assert.ok(walls.stats.duplicates > 100);
  assert.equal(walls.splats.length + walls.stats.duplicates, plain.splats.length);
});

test("between two touching buildings only the step above the lower roof is built", () => {
  assert.ok(run("touching").walls.stats.shared > 0);
});

test("eaves are a known failure: the wall is built at the roof's edge, 1 m outside the true wall", () => {
  const { error } = run("eaves");
  assert.ok(error.median > 0.8 && error.median < 1.6, `median ${error.median}`);
});

test("no ground point, no wall", () => {
  const fixture = wallFixture("box");
  const roof = fixture.points.filter((p) => p.cls === 6);
  assert.equal(fixtureWalls({ ...fixture, points: roof }).splats.length, 0);
});

test("the same points give the same walls", () => {
  assert.deepEqual(run("courtyard").walls, run("courtyard").walls);
});

test("a wall's colors come from the roof at the top and the ground at the foot; flat is a placeholder", () => {
  const { walls, fixture } = run("box");
  assert.ok(walls.codes.every((c) => c === PROVENANCE_WALL_NEAR_COLOR));
  const red = (z0: number, z1: number) => {
    const s = walls.splats.filter((p) => p.z > z0 && p.z < z1);
    return s.reduce((n, p) => n + p.r, 0) / s.length;
  };
  assert.ok(Math.abs(red(5.4, 6) - ROOF_RGB[0]) < 40);
  assert.ok(Math.abs(red(0, 0.6) - GROUND_RGB[0]) < 40);
  const flat = fixtureWalls(fixture, { color: "flat" });
  assert.equal(flat.splats.length, walls.splats.length);
  assert.ok(flat.codes.every((c) => c === PROVENANCE_WALL_FLAT));
});

/** The builder itself, run on a LAS file of the box fixture in a temporary folder. */
test("build:tiled: off, the tiles are what they were; on, the walls are only appended to the z17 tiles, the same every time", { timeout: 120_000 }, () => {
  const dir = mkdtempSync(join(tmpdir(), "walls-"));
  try {
    const points = wallFixture("box").points.map((p) => ({
      x: 40000 + p.e, y: -134000 + p.n, z: 10 + p.z, cls: p.cls, rgb: p.rgb.map((c) => c * 256) as [number, number, number],
    }));
    writeFileSync(join(dir, "box.las"), writeLas12Format3(points));
    const script = fileURLToPath(new URL("../scripts/build-tiled.js", import.meta.url));
    const env = { ...process.env, DORAYAKI_ADAPTIVE_LEVELS: "3" };
    const build = (name: string, extra: Record<string, string>): Map<string, Buffer> => {
      execFileSync(process.execPath, [script, name, "8", "box.las", "--workers", "2"], { cwd: dir, env: { ...env, ...extra }, stdio: "ignore" });
      const root = join(dir, "demo/tiles", name);
      const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith(".mlt")).sort();
      return new Map(files.map((f) => [f, readFileSync(join(root, f))]));
    };
    const off = build("off", {}), on = build("on", { DORAYAKI_INFER_WALLS: "1" }), again = build("again", { DORAYAKI_INFER_WALLS: "1" });
    // The default output, pinned from the builder before E082 (main at 7382cd6).
    const digest = createHash("sha256");
    for (const [name, bytes] of off) digest.update(name).update(bytes);
    assert.equal(digest.digest("hex"), "a007e27099a7bb61247e9fcc62ec6d477b64aaeeac848fc0b84d83bf5c24d873");
    assert.deepEqual([...on.keys()], [...off.keys()]);
    let inferred = 0;
    for (const [name, bytes] of on) {
      const before = off.get(name)!;
      assert.ok(bytes.subarray(0, before.length).equals(before), `${name}: the observed frames changed`);
      assert.ok(bytes.equals(again.get(name)!), `${name}: not deterministic`);
      const part = readInferredPart(new Uint8Array(bytes));
      if (part) { assert.ok(name.startsWith("17/")); inferred += decodeSurfelBlock(part.block).length; }
      else assert.equal(bytes.length, before.length);
    }
    assert.ok(inferred > 500, `${inferred} inferred splats`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
