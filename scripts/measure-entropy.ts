/**
 * E041: how small version 6 tiles could get with entropy coding, in bits per splat over a sample of tiles: raw (96), deflate and brotli
 * of the block as it is, and of its records rearranged (Morton order of x, y; then each field its own column: Morton deltas and z deltas
 * as zigzag varints, the rest as bytes; each column compressed on its own). Lossless against version 6. No format change.
 *
 *   npm run measure:entropy -- <tiles dir of one zoom, e.g. out/<name>/17> [sample tiles, default 200]
 */
import { readFileSync, readdirSync } from "node:fs";
import { brotliCompressSync, constants, deflateRawSync } from "node:zlib";
import { extractSurfelBlocks } from "../src/mlt-frame.js";
import { readBits, readSurfelBlockLayout } from "../src/surfel-block.js";

const dir = process.argv[2]!;
const sample = Number(process.argv[3] ?? 200);
const files: string[] = [];
for (const x of readdirSync(dir)) for (const f of readdirSync(`${dir}/${x}`)) files.push(`${dir}/${x}/${f}`);
files.sort();
const step = Math.max(1, Math.floor(files.length / sample));
const picked = files.filter((_, i) => i % step === 0).slice(0, sample);

const br = (b: Uint8Array): number => brotliCompressSync(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_LGWIN]: 22 } }).byteLength;
const df = (b: Uint8Array): number => deflateRawSync(b, { level: 9 }).byteLength;
const varints = (vals: number[]): Uint8Array => {
  const out: number[] = [];
  for (let v of vals) { while (v >= 0x80) { out.push((v & 0x7f) | 0x80); v = Math.floor(v / 128); } out.push(v); }
  return Uint8Array.from(out);
};
const zig = (v: number): number => (v >= 0 ? 2 * v : -2 * v - 1);
const morton = (x: number, y: number): number => { let m = 0; for (let i = 0; i < 13; i++) m += (((x >> i) & 1) * 2 ** (2 * i)) + (((y >> i) & 1) * 2 ** (2 * i + 1)); return m; };

let splats = 0;
const tot = { raw: 0, deflate: 0, brotli: 0, colDeflate: 0, colBrotli: 0 };
const fieldBrotli: Record<string, number> = {};
for (const f of picked) {
  const tile = new Uint8Array(readFileSync(f));
  for (const block of extractSurfelBlocks(tile)) {
    const L = readSurfelBlockLayout(block);
    const n = L.count, base = L.tableEnd;
    const recs = Array.from({ length: n }, (_, i) => {
      const o = base + i * 12, g = (off: number, len: number): number => readBits(block, o, off, len);
      return { x: g(0, 13), y: g(13, 13), z: g(26, 14), sx: g(40, 7), sy: g(47, 7), sz: g(54, 7), rot: g(61, 17), r: g(78, 6), g: g(84, 6), b: g(90, 6) };
    });
    recs.sort((a, b) => morton(a.x, a.y) - morton(b.x, b.y));
    let pm = 0, pz = 0;
    const cols: Record<string, Uint8Array> = {
      xy: varints(recs.map((r) => { const m = morton(r.x, r.y), d = m - pm; pm = m; return d; })),
      z: varints(recs.map((r) => { const d = zig(r.z - pz); pz = r.z; return d; })),
      scale: Uint8Array.from(recs.flatMap((r) => [r.sx, r.sy, r.sz])),
      rot: Uint8Array.from(recs.flatMap((r) => [r.rot & 255, (r.rot >> 8) & 255, r.rot >> 16])),
      color: Uint8Array.from(recs.flatMap((r) => [r.r, r.g, r.b])),
    };
    splats += n;
    tot.raw += block.byteLength; tot.deflate += df(block); tot.brotli += br(block);
    for (const [k, c] of Object.entries(cols)) { const b = br(c); fieldBrotli[k] = (fieldBrotli[k] ?? 0) + b; tot.colBrotli += b; tot.colDeflate += df(c); }
  }
}
const bps = (bytes: number): string => ((bytes * 8) / splats).toFixed(1);
console.log(`${picked.length} tiles, ${splats} splats; bits per splat:`);
for (const [k, v] of Object.entries(tot)) console.log(`  ${k}: ${bps(v)}`);
console.log("  by column (brotli):", Object.fromEntries(Object.entries(fieldBrotli).map(([k, v]) => [k, bps(v)])));
