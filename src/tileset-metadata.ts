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
  provenance?: TilesetProvenance;
}

/** What one input file's scatter record says about how it was read; a field a record lacks was not recorded then. */
export interface ScatterRecord {
  noColor?: string;
  dropped?: number;
  minZ?: number;
  belowMinZ?: number;
  colorMatched?: boolean;
  colorTable?: string;
}

/** How the archive was made: the builder, and the rules the input files were read with, counted (files read with the same rules share an entry). */
export interface TilesetProvenance {
  builder?: string;
  /** SHA-256 (first 16 digits) of the E051 color offsets applied by the tile jobs: the table and its field file together. */
  colorOffsets?: string;
  files: number;
  scatterRules: { files: number; noColor?: string; minZ?: number; colorTable?: string }[];
  droppedNoColor: number;
  droppedBelowMinZ: number;
}

export function tilesetProvenance(records: readonly ScatterRecord[], build: { builder?: string | undefined; colorOffsets?: string | undefined } = {}): TilesetProvenance {
  const rules = new Map<string, TilesetProvenance["scatterRules"][number]>();
  let droppedNoColor = 0, droppedBelowMinZ = 0;
  for (const r of records) {
    const rule = { ...(r.noColor !== undefined ? { noColor: r.noColor } : {}), ...(r.minZ !== undefined ? { minZ: r.minZ } : {}), ...(r.colorTable !== undefined ? { colorTable: r.colorTable } : {}) };
    const key = JSON.stringify(rule);
    const entry = rules.get(key) ?? { files: 0, ...rule };
    entry.files++;
    rules.set(key, entry);
    droppedNoColor += r.dropped ?? 0;
    droppedBelowMinZ += r.belowMinZ ?? 0;
  }
  return {
    ...(build.builder ? { builder: build.builder } : {}), ...(build.colorOffsets ? { colorOffsets: build.colorOffsets } : {}),
    files: records.length, scatterRules: [...rules.values()].sort((a, b) => b.files - a.files), droppedNoColor, droppedBelowMinZ,
  };
}

/** Picks the summary's fields: anything else in the builder's manifest is left out. */
export function tilesetSummary(manifest: {
  verticalDatum: string; centre: [number, number]; maxzoom: number;
  stats: { points: number; tiles: number; maxzoomTiles: number; tileBytes: number; perZoom: Record<string, { tiles: number; splats: number; bytes: number }> };
}, provenance?: TilesetProvenance): TilesetSummary {
  const { points, tiles, maxzoomTiles, tileBytes, perZoom } = manifest.stats;
  return { verticalDatum: manifest.verticalDatum, centre: manifest.centre, maxzoom: manifest.maxzoom, points, tileCount: tiles, maxzoomTiles, tileBytes, perZoom, ...(provenance ? { provenance } : {}) };
}
