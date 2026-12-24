/**
 * Reads an `.equat` file (src/equaltiles/equat.ts) with range requests: the header and root directory from the first 16 KiB, then
 * the metadata, leaf directories and tiles as needed. No DOM and no MapLibre: a `Source` of the pmtiles package gives the bytes.
 */
import { findTile, type Source } from "pmtiles";

import { equatTileId, EQUAT_ROOT_AREA, readDirectory, readEquatHeader, type EquatHeader } from "../../src/equaltiles/equat.js";
import { PmtilesCompression, PmtilesTileType, type DirEntry } from "../../src/pmtiles.js";

/** Leaf directories kept: a view's tiles are in a few of them. */
const LEAVES_KEPT = 64;

export interface EquatArchive {
  header: EquatHeader;
  metadata: Record<string, unknown>;
  /** The stored bytes of a tile, or null when the file has none. */
  tile(face: number, order: number, ix: number, iy: number, signal?: AbortSignal): Promise<Uint8Array | null>;
}

export async function openEquat(source: Source, where = "bundle.equat"): Promise<EquatArchive> {
  const first = await source.getBytes(0, EQUAT_ROOT_AREA);
  const head = new Uint8Array(first.data);
  const header = readEquatHeader(head);
  if (header.tileType !== PmtilesTileType.Mlt) throw new Error(`${where}: tile type ${header.tileType} is not MLT`);
  if (header.tileCompression !== PmtilesCompression.None) throw new Error(`${where}: compressed tiles are not read`);
  const gzip = header.internalCompression === PmtilesCompression.Gzip;
  if (!gzip && header.internalCompression !== PmtilesCompression.None) throw new Error(`${where}: directory compression ${header.internalCompression} is not read`);

  const bytes = async (offset: number, length: number, signal?: AbortSignal): Promise<Uint8Array> => {
    if (offset + length <= head.byteLength) return head.subarray(offset, offset + length);
    const r = await source.getBytes(offset, length, signal, first.etag);
    if (r.data.byteLength < length) throw new Error(`${where} ends early`);
    return new Uint8Array(r.data, 0, length);
  };
  const unpack = async (packed: Uint8Array): Promise<Uint8Array> => {
    if (!gzip) return packed;
    const stream = new Blob([packed.slice()]).stream().pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  };
  const root = readDirectory(await unpack(await bytes(header.rootOffset, header.rootLength)));
  const metadata = JSON.parse(new TextDecoder().decode(await unpack(await bytes(header.metadataOffset, header.metadataLength)))) as Record<string, unknown>;

  // A leaf is shared by the tiles under it, so its read takes no tile's signal: one aborted tile must not fail the others.
  const leaves = new Map<number, Promise<DirEntry[]>>();
  const leaf = (e: DirEntry): Promise<DirEntry[]> => {
    let p = leaves.get(e.offset);
    if (p) leaves.delete(e.offset); // put back below, as the most recently used
    else {
      p = bytes(header.leafOffset + e.offset, e.length).then(unpack).then(readDirectory);
      p.catch(() => leaves.delete(e.offset)); // a failed read is tried again
    }
    leaves.set(e.offset, p);
    if (leaves.size > LEAVES_KEPT) leaves.delete(leaves.keys().next().value!);
    return p;
  };

  /** A read that gives up when the signal aborts; the read itself goes on for whoever shares it. */
  const abortable = <T>(p: Promise<T>, signal?: AbortSignal): Promise<T> => {
    if (!signal) return p;
    if (signal.aborted) return Promise.reject(signal.reason);
    return new Promise<T>((resolve, reject) => {
      const onAbort = (): void => reject(signal.reason);
      signal.addEventListener("abort", onAbort, { once: true });
      p.then(resolve, reject).finally(() => signal.removeEventListener("abort", onAbort));
    });
  };

  return {
    header,
    metadata,
    async tile(face, order, ix, iy, signal) {
      if (!(header.faceMask & (1 << face)) || order < header.minOrder || order > header.maxOrder) return null;
      const id = equatTileId(face, order, ix, iy);
      let entries = root;
      for (let depth = 0; depth < 4; depth++) {
        const e = findTile(entries, id);
        if (!e) return null;
        signal?.throwIfAborted();
        if (e.runLength > 0) return bytes(header.dataOffset + e.offset, e.length, signal);
        entries = await abortable(leaf(e), signal);
      }
      throw new Error(`${where}: directories are nested too deeply`);
    },
  };
}
