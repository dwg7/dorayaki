/**
 * E052: a splat tileset read straight from a PMTiles archive with HTTP range requests, without a tile server (overseas tilesets on
 * static storage that answers ranges with CORS). It gives the same tile source as a TileJSON (tilejson.ts), with the archive's header
 * for bounds, zooms and center and its metadata for the attribution; a tile's bytes then go the same way, to the same Surfel Block
 * decoder. The load takes an AbortSignal, so E050's cap and cancelling apply: one load is at most the shared directory reads and one
 * range for the tile.
 */
import { FetchSource, PMTiles, type Source } from "pmtiles";
import type { TileAddress } from "../../src/tile-geometry.js";
import { boundsIndex } from "./tile-index.js";
import type { TileSource } from "./tilejson.js";

/** Whether a tileset or DEM address names a PMTiles archive (`….pmtiles`, with or without a query, or `pmtiles://…`). */
export function isPmtilesUrl(url: string): boolean {
  return url.startsWith("pmtiles://") || /\.pmtiles(\?[^#]*)?$/.test(url);
}

/** The archive's absolute address; `baseUrl` resolves a relative one (the page's base URI). */
export function pmtilesHref(url: string, baseUrl: string): string {
  return new URL(url.replace(/^pmtiles:\/\//, ""), baseUrl).href;
}

/** A tile source whose tiles are read from the archive. `open` makes the byte source (tests give their own). */
export async function loadPmtiles(url: string, baseUrl: string, open: (href: string) => Source = (href) => new FetchSource(href)): Promise<TileSource> {
  const href = pmtilesHref(url, baseUrl);
  let archive = new PMTiles(open(href));
  const h = await archive.getHeader();
  const meta = ((await archive.getMetadata()) ?? {}) as { attribution?: unknown };
  const bounds: [number, number, number, number] = [h.minLon, h.minLat, h.maxLon, h.maxLat];
  return {
    template: `${href}#{z}/{x}/{y}`, // a name for the tile in logs; nothing fetches it
    index: boundsIndex(bounds, h.minZoom, h.maxZoom),
    bounds,
    minzoom: h.minZoom,
    maxzoom: h.maxZoom,
    center: [h.centerLon, h.centerLat],
    attribution: typeof meta.attribution === "string" ? meta.attribution : "",
    async read(t: TileAddress, signal?: AbortSignal): Promise<Uint8Array | null> {
      const used = archive;
      try {
        const r = await used.getZxy(t.z, t.x, t.y, signal);
        return r && r.data.byteLength > 0 ? new Uint8Array(r.data) : null;
      } catch (e) {
        // The library keeps a failed read of the header or a directory in its cache, so every later try would fail with it:
        // start over with an empty cache. (An aborted load is not a failure: a directory others still wait for goes on.)
        if (!signal?.aborted && archive === used) archive = new PMTiles(open(href));
        throw e;
      }
    },
  };
}
