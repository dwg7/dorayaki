/**
 * Takes the tiles of the orders from `from` up out of an existing face bundle (index.json + face{f}.pmtiles) and lays them out as
 * the builder's own tile directory, so that the pyramid phase of scripts/equaltiles-build.ts can make the orders below and write the
 * bundle again when the shards are gone. Node only. The tiles' bytes are not changed.
 */
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { tileIdToZxy } from "pmtiles";

import { extractSurfelBlocks } from "../mlt-frame.js";
import { decodeSurfelBlock } from "../surfel-block.js";
import { readCatalog } from "./catalog.js";
import { readDirectory } from "./equat.js";

export interface TakenTile { order: number; face: number; ix: number; iy: number; splats: number; bytes: number; low: number }

/** Below this order a legacy bundle's x, y are not the face coordinates (D37), so its tiles cannot be carried over. */
const LEGACY_FACE_FROM = 13;

export function takeTiles(bundle: string, out: string, work: string, from: number): TakenTile[] {
  const catalog = readCatalog(JSON.parse(readFileSync(`${bundle}/index.json`, "utf8")), `${bundle}/index.json`);
  if (!catalog.faceCoordinates && from < LEGACY_FACE_FROM) throw new Error(`${bundle} has bent x, y below order ${LEGACY_FACE_FROM} (D37): take from ${LEGACY_FACE_FROM} or higher`);
  if (existsSync(`${out}/.listed`) || existsSync(`${work}/.done`)) throw new Error(`${out} or ${work} already has a build: take into empty directories`);
  const taken: TakenTile[] = [];
  for (const [face, file] of catalog.faces) {
    const fd = openSync(`${bundle}/${file}`, "r");
    try {
      const read = (offset: number, length: number): Uint8Array => {
        const b = new Uint8Array(length);
        for (let done = 0; done < length;) {
          const n = readSync(fd, b, done, length - done, offset + done);
          if (n === 0) throw new Error(`${bundle}/${file} ends early`);
          done += n;
        }
        return b;
      };
      const head = read(0, 127);
      const v = new DataView(head.buffer);
      const u64 = (o: number): number => v.getUint32(o + 4, true) * 2 ** 32 + v.getUint32(o, true);
      const [internal, tileCompression] = [head[97], head[98]];
      if (String.fromCharCode(...head.subarray(0, 7)) !== "PMTiles" || head[7] !== 3) throw new Error(`${bundle}/${file}: not PMTiles v3`);
      if (tileCompression !== 1 || (internal !== 1 && internal !== 2)) throw new Error(`${bundle}/${file}: compression this cannot read`);
      const directory = (offset: number, length: number) => {
        const bytes = read(offset, length);
        return readDirectory(internal === 2 ? gunzipSync(bytes) : bytes);
      };
      const walk = (entries: ReturnType<typeof readDirectory>): void => {
        for (const e of entries) {
          if (e.runLength === 0) { walk(directory(u64(40) + e.offset, e.length)); continue; }
          for (let r = 0; r < e.runLength; r++) {
            const [order, ix, iy] = tileIdToZxy(e.tileId + r);
            if (order < from) continue;
            const bytes = read(u64(56) + e.offset, e.length);
            let splats = 0, low = Infinity;
            for (const block of extractSurfelBlocks(bytes)) for (const s of decodeSurfelBlock(block)) { splats++; low = Math.min(low, s.z); }
            mkdirSync(`${out}/${order}/${face}/${ix}`, { recursive: true });
            writeFileSync(`${out}/${order}/${face}/${ix}/${iy}.mlt`, bytes);
            taken.push({ order, face, ix, iy, splats, bytes: bytes.byteLength, low });
          }
        }
      };
      walk(directory(u64(8), u64(16)));
    } finally {
      closeSync(fd);
    }
  }
  if (taken.length === 0) throw new Error(`${bundle} has no tile of order ${from} or higher`);
  // What the pyramid phase reads: the listing of the tiles, the bounds (its "points" are the splats taken, there are no points here)
  // and the latitude the tile boundaries are on.
  mkdirSync(`${out}/.listed`, { recursive: true });
  writeFileSync(`${out}/.listed/slice-0-of-1.json`, JSON.stringify({ listed: taken, worstFrame: 0 }));
  mkdirSync(`${work}/.done`, { recursive: true });
  writeFileSync(`${work}/.done/taken.json`, JSON.stringify({ input: bundle, points: taken.reduce((s, t) => s + t.splats, 0), bounds: catalog.bounds }));
  writeFileSync(`${work}/.latitude`, `${catalog.latitude ?? "geodetic"}\n`);
  return taken;
}
