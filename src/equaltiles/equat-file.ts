/**
 * Writes an `.equat` file (equat.ts) from tiles read one at a time (Node). The header and directories are made first from the
 * lengths, then the tiles go straight into the file: no temporary copy of the data, and memory is the index and one tile.
 */
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeSync } from "node:fs";

import { equatHead, equatTileId, type EquatOptions, type EquatTile } from "./equat.js";

export interface EquatFileTile extends EquatTile {
  length: number;
  /** The tile's stored bytes, `length` of them. Called once, in TileID order. */
  read: () => Uint8Array;
}

function writeAll(fd: number, bytes: Uint8Array): void {
  let done = 0;
  while (done < bytes.byteLength) done += writeSync(fd, bytes, done, bytes.byteLength - done);
}

/** Writes `path` (through `<path>.tmp`, so a failed run leaves nothing under the name) and returns the file's size. */
export function writeEquatFile(path: string, tiles: readonly EquatFileTile[], options: EquatOptions): number {
  const order = tiles.map((t) => ({ t, tileId: equatTileId(t.face, t.order, t.ix, t.iy) })).sort((a, b) => a.tileId - b.tileId);
  const { head, tileDataLength } = equatHead(order.map((o) => ({ tileId: o.tileId, length: o.t.length })), options);
  const tmp = `${path}.tmp`;
  let fd = -1;
  try {
    fd = openSync(tmp, "w");
    writeAll(fd, head);
    for (const { t } of order) {
      const data = t.read();
      if (data.byteLength !== t.length) throw new Error(`tile ${t.order}/${t.face}/${t.ix}/${t.iy} is ${data.byteLength} bytes, ${t.length} were listed`);
      writeAll(fd, data);
    }
    fsyncSync(fd); // on the disk before the name points at it
    closeSync(fd);
    fd = -1;
    renameSync(tmp, path);
    return head.byteLength + tileDataLength;
  } finally {
    if (fd >= 0) closeSync(fd);
    rmSync(tmp, { force: true });
  }
}
