/** The off-browser DEM (scripts/dem-terrain.ts): a tile the source lacks is remembered; any other failure is an error. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { countingGround, DemTerrain } from "../scripts/dem-terrain.js";

test("DemTerrain: 404 is cached as absent; a server error or no server throws and leaves no file", async () => {
  // A server of its own process: DemTerrain downloads synchronously.
  const server = spawn(process.execPath, ["-e", `
    const s = require("node:http").createServer((q, r) => { r.writeHead(404); r.end("x"); });
    s.listen(0, "127.0.0.1", () => console.log(s.address().port));`], { stdio: ["ignore", "pipe", "inherit"] });
  const port = await new Promise<string>((ok) => server.stdout.once("data", (d) => ok(String(d).trim())));
  const cache = mkdtempSync(join(tmpdir(), "dem-"));
  try {
    const at = { lng: 129.87, lat: 32.74 };
    const dem = new DemTerrain(cache, `http://127.0.0.1:${port}`);
    const counted = countingGround((lng, lat) => dem.queryTerrainElevation({ lng, lat }));
    assert.equal(counted.ground(at.lng, at.lat), null);
    assert.equal(counted.unknown(), 1);
    const x = readdirSync(join(cache, "15"))[0]!, file = join(cache, "15", x, readdirSync(join(cache, "15", x))[0]!);
    assert.equal(statSync(file).size, 0);
    server.kill();
    assert.equal(new DemTerrain(cache, `http://127.0.0.1:${port}`).queryTerrainElevation(at), null, "the next run does not ask again");
    rmSync(file);
    assert.throws(() => new DemTerrain(cache, `http://127.0.0.1:${port}`).queryTerrainElevation(at), /download failed/);
    assert.ok(!existsSync(file));
    assert.deepEqual(readdirSync(join(cache, "15", x)), []);
  } finally {
    server.kill();
    rmSync(cache, { recursive: true, force: true });
  }
});

test("DemTerrain: HTTP 500 is an error", async () => {
  const server = spawn(process.execPath, ["-e", `
    const s = require("node:http").createServer((q, r) => { r.writeHead(500); r.end("x"); });
    s.listen(0, "127.0.0.1", () => console.log(s.address().port));`], { stdio: ["ignore", "pipe", "inherit"] });
  const port = await new Promise<string>((ok) => server.stdout.once("data", (d) => ok(String(d).trim())));
  const cache = mkdtempSync(join(tmpdir(), "dem-"));
  try {
    assert.throws(() => new DemTerrain(cache, `http://127.0.0.1:${port}`).queryTerrainElevation({ lng: 129.87, lat: 32.74 }), /HTTP 500/);
  } finally {
    server.kill();
    rmSync(cache, { recursive: true, force: true });
  }
});
