/**
 * E042: ground samples of a tileset, for measuring the terrain against the data (scripts/measure-terrain.py).
 *
 * Usage: npm run terrain:samples -- <archive.pmtiles> <out.json> [--tiles 300] [--per-tile 20] [--cell 2] [--seed 42]
 *
 * Picks z17 tiles at random (seeded) inside the archive's bounds until `--tiles` of them exist, decodes each, grids its
 * splats in `--cell` metre cells and keeps the lowest splat centre of each cell: the data's ground there (under trees,
 * the lowest returns; under a roof with no return below it, the roof). `--per-tile` occupied cells of each tile are
 * written as [lng, lat, ground, top] at the cell's centre (top: the highest splat centre of the cell). Writes { archive, bounds, cell, samples }.
 */
import { openSync, readSync, writeFileSync } from "node:fs";
import { PMTiles, type Source } from "pmtiles";
import { extractSurfelBlocks } from "../src/mlt-frame.js";
import { decodeSurfelBlock } from "../src/surfel-block.js";
import { tileLatitude, tileLongitude, tileWidthMetres } from "../src/tile-geometry.js";

class FileRangeSource implements Source {
  private readonly fd: number;
  constructor(private readonly path: string) { this.fd = openSync(path, "r"); }
  getKey(): string { return this.path; }
  async getBytes(offset: number, length: number): Promise<{ data: ArrayBuffer }> {
    const b = Buffer.alloc(length);
    readSync(this.fd, b, 0, length, offset);
    return { data: b.buffer.slice(b.byteOffset, b.byteOffset + length) };
  }
}

/** mulberry32: a small seeded generator, so the samples are reproducible. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const args = process.argv.slice(2);
const opt = (name: string, fallback: number): number => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const [archive, out] = args.filter((a, i) => !a.startsWith("--") && !(i > 0 && args[i - 1]!.startsWith("--")));
if (!archive || !out) {
  console.error("usage: terrain-samples <archive.pmtiles> <out.json> [--tiles 300] [--per-tile 20] [--cell 2] [--seed 42]");
  process.exit(2);
}
const wantTiles = opt("tiles", 300);
const perTile = opt("per-tile", 20);
const cellM = opt("cell", 2);
const random = rng(opt("seed", 42));

const p = new PMTiles(new FileRangeSource(archive));
const h = await p.getHeader();
const Z = 17;
const tx = (lng: number): number => Math.floor(((lng + 180) / 360) * 2 ** Z);
const ty = (lat: number): number => Math.floor(((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * 2 ** Z);
const [x0, x1, y0, y1] = [tx(h.minLon), tx(h.maxLon), ty(h.maxLat), ty(h.minLat)];
const seen = new Set<string>();
const samples: [number, number, number, number][] = [];
let tiles = 0;
let tries = 0;
while (tiles < wantTiles && tries < wantTiles * 200) {
  tries++;
  const t = { z: Z, x: x0 + Math.floor(random() * (x1 - x0 + 1)), y: y0 + Math.floor(random() * (y1 - y0 + 1)) };
  const key = `${t.x}/${t.y}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const r = await p.getZxy(t.z, t.x, t.y);
  if (!r) continue;
  const blocks = extractSurfelBlocks(new Uint8Array(r.data));
  if (blocks.length === 0) continue;
  const splats = blocks.flatMap((b) => decodeSurfelBlock(b));
  const n = Math.max(1, Math.round(tileWidthMetres(t) / cellM));
  const low = new Map<number, number>();
  const high = new Map<number, number>();
  for (const s of splats) {
    const c = Math.min(n - 1, Math.floor(s.y * n)) * n + Math.min(n - 1, Math.floor(s.x * n));
    const z = low.get(c);
    if (z === undefined || s.z < z) low.set(c, s.z);
    const h = high.get(c);
    if (h === undefined || s.z > h) high.set(c, s.z);
  }
  const cells = [...low.keys()];
  if (cells.length === 0) continue;
  tiles++;
  for (let k = 0; k < perTile; k++) {
    const c = cells[Math.floor(random() * cells.length)]!;
    const u = ((c % n) + 0.5) / n;
    const v = (Math.floor(c / n) + 0.5) / n;
    samples.push([+tileLongitude(t, u).toFixed(7), +tileLatitude(t, v).toFixed(7), +low.get(c)!.toFixed(2), +high.get(c)!.toFixed(2)]);
  }
}
writeFileSync(out, JSON.stringify({ archive, bounds: [h.minLon, h.minLat, h.maxLon, h.maxLat], cell: cellM, tiles, samples }));
console.log(`${tiles} tiles (${tries} tried), ${samples.length} samples -> ${out}`);
