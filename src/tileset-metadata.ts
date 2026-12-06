/**
 * What a built archive says about itself beyond name and attribution. It stays small on purpose: a tile server may hand the whole
 * metadata out in its TileJSON, and some copy it for every request (stars, 2026-12-06: 4 MB of per-tile entries cost 370 ms of
 * server CPU a request on the prefecture archive). So no list that grows with the number of tiles, and no path of the machine that
 * built it; both stay in the local manifest.json.
 */
export interface TilesetSummary {
  verticalDatum: string;
  centre: [number, number];
  maxzoom: number;
  points: number;
  tileCount: number;
  maxzoomTiles: number;
  tileBytes: number;
  perZoom: Record<string, { tiles: number; splats: number; bytes: number }>;
}

/** Picks the summary's fields: anything else in the builder's manifest is left out. */
export function tilesetSummary(manifest: {
  verticalDatum: string; centre: [number, number]; maxzoom: number;
  stats: { points: number; tiles: number; maxzoomTiles: number; tileBytes: number; perZoom: Record<string, { tiles: number; splats: number; bytes: number }> };
}): TilesetSummary {
  const { points, tiles, maxzoomTiles, tileBytes, perZoom } = manifest.stats;
  return { verticalDatum: manifest.verticalDatum, centre: manifest.centre, maxzoom: manifest.maxzoom, points, tileCount: tiles, maxzoomTiles, tileBytes, perZoom };
}
