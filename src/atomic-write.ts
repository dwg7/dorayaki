/**
 * A file that appears whole or not at all (Node): the bytes go to `<path>.tmp`, are flushed to the disk, and only then is the temporary
 * file renamed to `path`. A crash or a power loss leaves either the old file or no file under the name, never a short one. The builder's
 * tile jobs use it for their output and their done marker, because a rerun treats a marker's existence as "this tile is built".
 */
import { closeSync, fsyncSync, openSync, renameSync, rmSync, writeSync } from "node:fs";

export function writeFileAtomic(path: string, data: Uint8Array | string): void {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  const tmp = `${path}.tmp`;
  const fd = openSync(tmp, "w");
  try {
    let done = 0;
    while (done < bytes.byteLength) done += writeSync(fd, bytes, done, bytes.byteLength - done);
    fsyncSync(fd);
  } catch (e) {
    closeSync(fd);
    rmSync(tmp, { force: true });
    throw e;
  }
  closeSync(fd);
  renameSync(tmp, path);
}
