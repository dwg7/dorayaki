/**
 * The `.equat` file (EqualTiles Package 0.1 draft): one EqualTiles bundle in one file with the structure of PMTiles v3.
 * The format is https://github.com/hfu/equat documents/SPEC.md (CC0-1.0, an experiment made as input to EqualTiles; not a standard);
 * this is our own small writer and reader of it, following that text and, for the TileID and the header, its packages/core
 * (CC0-1.0). Directories are PMTiles v3 directories (src/pmtiles.ts). What differs from PMTiles: the magic, a 144 byte header with a
 * face mask, and TileIDs in Norder, then face, then Morton order. No DOM and no Node dependency; tile bytes are not touched.
 */
import { buildDirectories, PmtilesCompression, utf8, type DirEntry } from "../pmtiles.js";

export const EQUAT_HEADER_BYTES = 144;
/** The header and the compressed root directory fit in the first bytes of the file: a reader's first range request. */
export const EQUAT_ROOT_AREA = 16384;
export const EQUAT_VERSION = 1;
const MAGIC = [0x65, 0x71, 0x75, 0x61, 0x74]; // "equat"
export const EQUAT_MAX_ORDER = 24;

export interface EquatTile { face: number; order: number; ix: number; iy: number }

/** Norder k starts at TileID 4 (4^k - 1): the number of tiles of all lower orders. */
const orderBase = (order: number): number => 4 * (4 ** order - 1);

/** TileID = (4 * 4^order - 4) + face * 4^order + the Morton number of (ix in the even bits, iy in the odd ones). */
export function equatTileId(face: number, order: number, ix: number, iy: number): number {
  if (!Number.isInteger(order) || order < 0 || order > EQUAT_MAX_ORDER) throw new RangeError(`Norder ${order} outside 0..${EQUAT_MAX_ORDER}`);
  const n = 2 ** order;
  if (!Number.isInteger(face) || face < 0 || face > 11) throw new RangeError(`face ${face} outside 0..11`);
  if (!Number.isInteger(ix) || !Number.isInteger(iy) || ix < 0 || iy < 0 || ix >= n || iy >= n) throw new RangeError(`tile ${ix}, ${iy} outside order ${order}`);
  let morton = 0;
  for (let i = 0; i < order; i++) morton += (Math.floor(ix / 2 ** i) % 2) * 4 ** i + (Math.floor(iy / 2 ** i) % 2) * 2 * 4 ** i;
  return orderBase(order) + face * 4 ** order + morton;
}

export function equatTile(tileId: number): EquatTile {
  if (!Number.isSafeInteger(tileId) || tileId < 0) throw new RangeError(`bad TileID ${tileId}`);
  let order = 0;
  while (order < EQUAT_MAX_ORDER && tileId >= orderBase(order + 1)) order++;
  const per = 4 ** order, npix = tileId - orderBase(order), face = Math.floor(npix / per);
  if (face > 11) throw new RangeError(`TileID ${tileId} beyond Norder ${EQUAT_MAX_ORDER}`);
  let rest = npix - face * per, ix = 0, iy = 0;
  for (let i = 0; i < order; i++) {
    ix += (rest % 2) * 2 ** i;
    iy += (Math.floor(rest / 2) % 2) * 2 ** i;
    rest = Math.floor(rest / 4);
  }
  return { face, order, ix, iy };
}

export interface EquatIndexEntry { tileId: number; length: number }

export interface EquatOptions {
  metadata: Record<string, unknown>;
  /** [west, south, east, north] of the data, degrees. */
  bounds: [number, number, number, number];
  /** [lng, lat]. */
  center: [number, number];
  /** PMTiles tile type (6: MLT) and compression; tiles are stored as given. */
  tileType: number;
  tileCompression?: PmtilesCompression;
  /** Compression of the directories and the metadata. */
  internal: { compression: PmtilesCompression; compress: (bytes: Uint8Array) => Uint8Array };
}

function setU64(v: DataView, offset: number, value: number): void {
  v.setUint32(offset, value % 2 ** 32, true);
  v.setUint32(offset + 4, Math.floor(value / 2 ** 32), true);
}

/**
 * Everything before the tile data, for tiles stored one after the other in the order of `index` (ascending TileID, unique): the
 * header, the root directory, the metadata and the leaf directories. A writer appends the tiles (`tileDataLength` bytes in all)
 * in that order; the lengths are all it needs beforehand. Identical tiles are not stored once: none were found (E087).
 */
export function equatHead(index: readonly EquatIndexEntry[], o: EquatOptions): { head: Uint8Array; tileDataLength: number } {
  if (index.length === 0) throw new RangeError("no tiles");
  const entries: DirEntry[] = [];
  let offset = 0, faceMask = 0, last = -1;
  for (const e of index) {
    if (!(e.tileId > last)) throw new RangeError(`TileID ${e.tileId} is not after ${last} (duplicate or unsorted)`);
    if (!(Number.isInteger(e.length) && e.length > 0)) throw new RangeError(`tile ${e.tileId}: length ${e.length}`);
    last = e.tileId;
    entries.push({ tileId: e.tileId, offset, length: e.length, runLength: 1 });
    offset += e.length;
    faceMask |= 1 << equatTile(e.tileId).face;
  }
  const minOrder = equatTile(index[0]!.tileId).order, maxOrder = equatTile(last).order;
  const { root, leaves } = buildDirectories(entries, o.internal.compress, EQUAT_HEADER_BYTES);
  const metadata = o.internal.compress(utf8(JSON.stringify(o.metadata)));
  const rootOffset = EQUAT_HEADER_BYTES;
  const metadataOffset = rootOffset + root.byteLength;
  const leafOffset = metadataOffset + metadata.byteLength;
  const dataOffset = leafOffset + leaves.byteLength;
  const head = new Uint8Array(dataOffset);
  const v = new DataView(head.buffer);
  head.set(MAGIC, 0); // bytes 5 and 6 stay 0
  head[7] = EQUAT_VERSION;
  [rootOffset, root.byteLength, metadataOffset, metadata.byteLength, leafOffset, leaves.byteLength, dataOffset, offset,
    index.length, index.length, index.length].forEach((n, i) => setU64(v, 8 + 8 * i, n));
  head[0x60] = 1; // clustered
  head[0x61] = o.internal.compression;
  head[0x62] = o.tileCompression ?? PmtilesCompression.None;
  head[0x63] = o.tileType;
  head[0x64] = minOrder;
  head[0x65] = maxOrder;
  const e7 = (deg: number): number => Math.round(deg * 1e7);
  o.bounds.forEach((d, i) => v.setInt32(0x66 + 4 * i, e7(d), true));
  head[0x76] = minOrder;
  v.setInt32(0x77, e7(o.center[0]), true);
  v.setInt32(0x7b, e7(o.center[1]), true);
  v.setUint16(0x7f, faceMask, true);
  head.set(root, rootOffset);
  head.set(metadata, metadataOffset);
  head.set(leaves, leafOffset);
  return { head, tileDataLength: offset };
}

export interface EquatHeader {
  rootOffset: number; rootLength: number;
  metadataOffset: number; metadataLength: number;
  leafOffset: number; leafLength: number;
  dataOffset: number; dataLength: number;
  addressedTiles: number; tileEntries: number; tileContents: number;
  clustered: boolean;
  internalCompression: number; tileCompression: number; tileType: number;
  minOrder: number; maxOrder: number;
  bounds: [number, number, number, number];
  center: [number, number];
  centerOrder: number;
  /** Bit f: face f has tiles. */
  faceMask: number;
}

/** Throws on a file that is not `.equat`, on a version it does not know, and on a short header. */
export function readEquatHeader(bytes: Uint8Array): EquatHeader {
  if (bytes.byteLength < EQUAT_HEADER_BYTES) throw new Error("equat: the header is shorter than 144 bytes");
  if (MAGIC.some((c, i) => bytes[i] !== c) || bytes[5] !== 0 || bytes[6] !== 0) throw new Error("equat: not an .equat file (wrong magic)");
  if (bytes[7] !== EQUAT_VERSION) throw new Error(`equat: unknown version ${bytes[7]}`);
  const v = new DataView(bytes.buffer, bytes.byteOffset, EQUAT_HEADER_BYTES);
  const u64 = (i: number): number => {
    const n = v.getUint32(8 * i + 12, true) * 2 ** 32 + v.getUint32(8 * i + 8, true);
    if (!Number.isSafeInteger(n)) throw new Error("equat: an offset beyond 2^53");
    return n;
  };
  const deg = (o: number): number => v.getInt32(o, true) / 1e7;
  return {
    rootOffset: u64(0), rootLength: u64(1), metadataOffset: u64(2), metadataLength: u64(3), leafOffset: u64(4), leafLength: u64(5),
    dataOffset: u64(6), dataLength: u64(7), addressedTiles: u64(8), tileEntries: u64(9), tileContents: u64(10),
    clustered: v.getUint8(0x60) === 1, internalCompression: v.getUint8(0x61), tileCompression: v.getUint8(0x62), tileType: v.getUint8(0x63),
    minOrder: v.getUint8(0x64), maxOrder: v.getUint8(0x65),
    bounds: [deg(0x66), deg(0x6a), deg(0x6e), deg(0x72)], center: [deg(0x77), deg(0x7b)], centerOrder: v.getUint8(0x76),
    faceMask: v.getUint16(0x7f, true),
  };
}

/** A decompressed PMTiles v3 directory (the same in `.equat`). runLength 0: a leaf directory. */
export function readDirectory(bytes: Uint8Array): DirEntry[] {
  let pos = 0;
  const varint = (): number => {
    let value = 0, scale = 1;
    for (;;) {
      const b = bytes[pos++];
      if (b === undefined) throw new Error("equat: a directory ends early");
      value += (b % 128) * scale;
      if (b < 128) return value;
      scale *= 128;
    }
  };
  const n = varint();
  if (n > bytes.byteLength) throw new Error("equat: a directory's entry count is larger than the directory");
  const entries: DirEntry[] = [];
  let id = 0;
  for (let i = 0; i < n; i++) { id += varint(); entries.push({ tileId: id, offset: 0, length: 0, runLength: 0 }); }
  for (const e of entries) e.runLength = varint();
  for (const e of entries) e.length = varint();
  entries.forEach((e, i) => {
    const v = varint();
    e.offset = v === 0 && i > 0 ? entries[i - 1]!.offset + entries[i - 1]!.length : v - 1;
  });
  return entries;
}
