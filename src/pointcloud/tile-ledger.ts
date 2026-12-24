/**
 * D26: a work area that grows. Sheets are scattered as they arrive into one work area for the whole prefecture; a z17 tile is built
 * from the shard files (one per sheet) in its shard directory. When a later sheet adds a shard file to a tile that was already built,
 * that tile must be built again, and its pieces of the lower zooms replaced; the lower zooms are gathered again from all pieces.
 * A tile's marker records the shard files it was built from (`sources`); a tile is stale when its shard directory now holds a file
 * that is not among them, or when a file it was built from is gone (a sheet scattered again without its points). Markers written before
 * `sources` existed fall back to modification times. A sheet scattered again keeps its file names: the scatter job removes the markers of the
 * tiles whose shards it changes (scripts/build-tiled.ts). No file access here.
 */

/** Whether a built tile must be built again: its shard files are no longer the files it was built from. */
export function isStale(shardFiles: readonly string[], marker: { sources?: readonly string[] } | undefined, newestShardMs: number, markerMs: number): boolean {
  if (!marker) return true; // never built
  if (marker.sources) {
    const had = new Set(marker.sources);
    const has = new Set(shardFiles);
    return shardFiles.some((f) => !had.has(f)) || marker.sources.some((f) => !has.has(f));
  }
  return newestShardMs > markerMs;
}

/**
 * Why a done marker cannot be trusted, or undefined when the tile's output is all there. A marker only says a job reached its last line:
 * the caller gives what the disk holds, the marker as parsed (undefined when it did not parse), the byte size of the z17 tile file
 * (undefined when it is missing) and the pieces of the lower zooms that are missing.
 */
export function markerProblem(marker: unknown, tileBytes: number | undefined, missingPieces: readonly string[], tileZoom = 17): string | undefined {
  const perZoom = marker && typeof marker === "object" ? (marker as { perZoom?: Record<number, unknown> }).perZoom : undefined;
  if (!perZoom || typeof perZoom !== "object") return "the marker does not parse or has no per-zoom counts";
  if (typeof perZoom[tileZoom] !== "number") return `the marker has no z${tileZoom} splat count`;
  if (tileBytes === undefined) return `the z${tileZoom} tile file is missing`;
  if (tileBytes === 0) return `the z${tileZoom} tile file is empty`;
  if (missingPieces.length > 0) return `${missingPieces.length} piece file(s) of the lower zooms are missing`;
  return undefined;
}

/** The pieces a z17 tile contributes to its ancestors: `pieces/<z>/<X>/<Y>/<x>_<y>.f64.gz` for each lower zoom. */
export function piecePaths(x: number, y: number, lowerZooms: readonly number[], tileZoom = 17): string[] {
  return lowerZooms.map((z) => {
    const d = tileZoom - z;
    return `pieces/${z}/${x >> d}/${y >> d}/${x}_${y}.f64.gz`;
  });
}
