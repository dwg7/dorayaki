/**
 * E061: the size table of a splat archive (demo/src/size-table.ts), read from its directories; no tile data is read.
 *
 *   npm run pack:sizes -- <archive.pmtiles> <out.sizes>
 *
 * Only for archives with tiles stored uncompressed: the viewer counts the bytes it decodes.
 */
import { closeSync, openSync, readSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { Compression, PMTiles, type RangeResponse, type Source } from "pmtiles";
import { encodeSizeTable } from "../demo/src/size-table.js";

const [path, out] = process.argv.slice(2);
if (!path || !out) { console.error("usage: pack-sizes <archive.pmtiles> <out.sizes>"); process.exit(1); }

const fd = openSync(path, "r");
const source: Source = {
  getKey: () => path,
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const b = Buffer.alloc(length);
    const n = readSync(fd, b, 0, length, offset);
    return { data: b.buffer.slice(b.byteOffset, b.byteOffset + n) };
  },
};
const archive = new PMTiles(source);
const header = await archive.getHeader();
if (header.tileCompression !== Compression.None) throw new Error(`${path}: tiles are compressed; the table would count stored bytes, not decoded ones`);

const tiles: { id: number; bytes: number }[] = [];
async function walk(offset: number, length: number): Promise<void> {
  for (const e of await archive.cache.getDirectory(source, offset, length, header)) {
    if (e.runLength === 0) await walk(header.leafDirectoryOffset + e.offset, e.length);
    else for (let i = 0; i < e.runLength; i++) tiles.push({ id: e.tileId + i, bytes: e.length });
  }
}
await walk(header.rootDirectoryOffset, header.rootDirectoryLength);
closeSync(fd);
const table = encodeSizeTable(tiles);
writeFileSync(out, table);
console.log(`${out}: ${tiles.length} tiles, ${table.byteLength} bytes (${gzipSync(table, { level: 9 }).byteLength} gzipped)`);
