/**
 * The tileset the tour linter reads: a tile directory (`<z>/<x>/<y>.mlt`), or anything the viewer opens, read by the viewer's own tile
 * sources: a `.pmtiles` or `.equat` file (local or by URL), an EqualTiles `index.json` or a TileJSON (by URL). A directory is listed
 * whole. An archive is not: the tiles asked about are read as they come up (`need`, then `load`), and a tile it does not have is marked
 * missing in the index, as the viewer does, so a caller repeats its pass until it asks for nothing new.
 */
import { closeSync, openSync, readdirSync, readFileSync, readSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Source } from "pmtiles";

import { isEqualTilesUrl, isEquatUrl, loadEqualTiles, loadEquat } from "../demo/src/equaltiles-source.js";
import { isPmtilesUrl, loadPmtiles } from "../demo/src/pmtiles-source.js";
import { listIndex, type TileIndex } from "../demo/src/tile-index.js";
import { loadTileJson, tileUrl, type TileSource } from "../demo/src/tilejson.js";
import { fromTileAddress, NOMINAL_ZOOM_OFFSET, toTileAddress } from "../src/equaltiles/address.js";
import { lonLatToXYF } from "../src/equaltiles/geo.js";
import type { TileAddress } from "../src/tile-geometry.js";

export const tileKey = (t: TileAddress): string => `${t.z}/${t.x}/${t.y}`;

export interface LintTiles {
  index: TileIndex;
  /** The tile's bytes on the wire, when it is known to exist. */
  size(t: TileAddress): number | undefined;
  /** The finest tile over a point. */
  tileAt(lng: number, lat: number): TileAddress;
  /** True when the tile exists. Unknown: false, and it is noted for `load`. */
  need(t: TileAddress): boolean;
  /** Read the noted tiles; the number read (0: every answer given so far stands). */
  load(): Promise<number>;
  /** Tiles known to exist. */
  known(): number;
}

const mercatorTile = (lng: number, lat: number, z: number): TileAddress => {
  const n = 2 ** z;
  return {
    z, x: Math.floor(((lng + 180) / 360) * n),
    y: Math.floor(((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n),
  };
};

function directory(dir: string): LintTiles {
  const sizes = new Map<string, number>();
  const tiles: TileAddress[] = [];
  for (const z of readdirSync(dir).filter((d) => /^\d+$/.test(d))) {
    for (const x of readdirSync(join(dir, z))) {
      for (const f of readdirSync(join(dir, z, x))) {
        if (!f.endsWith(".mlt")) continue;
        const t = { z: Number(z), x: Number(x), y: Number(f.slice(0, -4)) };
        tiles.push(t);
        sizes.set(tileKey(t), statSync(join(dir, z, x, f)).size);
      }
    }
  }
  const finest = Math.max(...tiles.map((t) => t.z));
  return {
    index: listIndex(tiles),
    size: (t) => sizes.get(tileKey(t)),
    tileAt: (lng, lat) => mercatorTile(lng, lat, finest),
    need: (t) => sizes.has(tileKey(t)),
    load: async () => 0,
    known: () => sizes.size,
  };
}

const fileSource = (path: string): Source => ({
  getKey: () => path,
  async getBytes(offset: number, length: number) {
    const fd = openSync(path, "r");
    try {
      const data = new Uint8Array(length);
      const n = readSync(fd, data, 0, length, offset);
      return { data: data.buffer.slice(0, n) };
    } finally {
      closeSync(fd);
    }
  },
});

async function open(spec: string): Promise<TileSource> {
  const remote = /^https?:\/\//.test(spec);
  const base = remote ? spec : "file:///";
  const source = remote ? undefined : () => fileSource(spec);
  const url = remote ? spec : `file:///${encodeURI(spec.replace(/^\/+/, ""))}`;
  if (isEquatUrl(spec)) return loadEquat(url, base, source);
  if (isPmtilesUrl(spec)) return loadPmtiles(url, base, source);
  if (!remote) throw new Error(`${spec}: a local tileset is a tile directory, a .pmtiles or a .equat file`);
  return isEqualTilesUrl(spec) ? loadEqualTiles(spec, spec) : loadTileJson(spec, spec);
}

function archive(source: TileSource): LintTiles {
  const sizes = new Map<string, number>(), asked = new Map<string, TileAddress>(), absent = new Set<string>();
  const equal = source.place !== undefined;
  const read = source.read ?? (async (t: TileAddress): Promise<Uint8Array | null> => {
    const r = await fetch(tileUrl(source.template, t));
    if (r.status === 204 || r.status === 404) return null;
    if (!r.ok) throw new Error(`${tileUrl(source.template, t)}: HTTP ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  });
  return {
    index: source.index,
    size: (t) => sizes.get(tileKey(t)),
    tileAt: (lng, lat) => {
      if (!equal) return mercatorTile(lng, lat, source.maxzoom);
      const p = lonLatToXYF(lng, lat), n = 2 ** (source.maxzoom - NOMINAL_ZOOM_OFFSET);
      const t = toTileAddress({ face: p.face, order: source.maxzoom - NOMINAL_ZOOM_OFFSET, ix: Math.floor(p.x * n), iy: Math.floor(p.y * n) });
      fromTileAddress(t); // throws on an address outside the face
      return t;
    },
    need: (t) => {
      const k = tileKey(t);
      if (sizes.has(k)) return true;
      if (!absent.has(k) && source.index.has(t)) asked.set(k, t);
      return false;
    },
    load: async () => {
      const list = [...asked.entries()];
      asked.clear();
      for (let i = 0; i < list.length; i += 16) {
        await Promise.all(list.slice(i, i + 16).map(async ([k, t]) => {
          const bytes = await read(t);
          if (bytes && bytes.byteLength > 0) sizes.set(k, bytes.byteLength);
          else { absent.add(k); source.index.markMissing(t); }
        }));
      }
      return list.length;
    },
    known: () => sizes.size,
  };
}

export async function openTileSet(spec: string): Promise<LintTiles> {
  if (!/^https?:\/\//.test(spec) && statSync(spec).isDirectory()) return directory(spec);
  return archive(await open(spec));
}
