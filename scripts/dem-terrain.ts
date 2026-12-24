/**
 * E044: MapLibre's terrain, off the browser, for the tour linter. The demo's ground is `groundOf(map)` (michiyuki's ground.ts, D32); this
 * is the `map` it reads, as E042 found MapLibre GL JS 6.16 builds the terrain for the demo's DEM source: at map zoom Z the terrain is the
 * DEM tile of zoom min(16, floor(Z) - 1), read bilinearly, lowered by the demo's 2 m. Set `zoom` before asking, as the map's zoom.
 *
 * Tiles come from `url` (stars' `mapterhorn-japan-bridge`, Terrarium WebP), are kept under `cache`, and are decoded by
 * scripts/dem-decode.py (Pillow with WebP). Synchronous, for a command-line tool.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import type { GroundMap } from "michiyuki";

export const DEM_URL = "https://stars.optgeo.org/mapterhorn-japan-bridge";
/** The finest DEM zoom of the source; DORAYAKI_DEM_MAX_ZOOM for a terrain with fewer zooms (the New York Midtown DTM has 14). */
export const DEM_MAX_ZOOM = Number(process.env.DORAYAKI_DEM_MAX_ZOOM ?? 16);
/** The demo lowers the DEM by this much (`?terrainshift=`, default 2; E010). */
export const DEM_SHIFT_M = 2;

interface Tile { size: number; h: Float32Array }
/** Decoded tiles kept in memory (1 MB each), the least recently used going first. */
const MAX_TILES_IN_MEMORY = 256;

export class DemTerrain implements GroundMap {
  /** The map zoom the terrain is read at. */
  zoom = 16;
  /** The lowering applied to the DEM (metres). */
  readonly shiftM: number;
  private readonly tiles = new Map<string, Tile | null>();
  private readonly decoder: string;
  constructor(private readonly cache: string, private readonly url: string = DEM_URL, private readonly shift: number = DEM_SHIFT_M) {
    this.shiftM = shift;
    this.decoder = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "scripts", "dem-decode.py");
    if (!existsSync(this.decoder)) this.decoder = join(process.cwd(), "scripts", "dem-decode.py");
  }

  getTerrain(): unknown { return {}; }

  /** The DEM zoom MapLibre reads at this map zoom. */
  demZoom(zoom = this.zoom): number { return Math.max(0, Math.min(DEM_MAX_ZOOM, Math.floor(zoom) - 1)); }

  queryTerrainElevation({ lng, lat }: { lng: number; lat: number }): number | null {
    const z = this.demZoom();
    const n = 2 ** z;
    const fx = ((lng + 180) / 360) * n;
    const fy = ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * n;
    const tx = Math.floor(fx), ty = Math.floor(fy);
    const t = this.tile(z, tx, ty);
    if (!t) return null;
    const s = t.size;
    const x = Math.min(s - 1, Math.max(0, (fx - tx) * s - 0.5)), y = Math.min(s - 1, Math.max(0, (fy - ty) * s - 0.5));
    const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(s - 1, x0 + 1), y1 = Math.min(s - 1, y0 + 1);
    const u = x - x0, v = y - y0;
    const at = (xx: number, yy: number): number => t.h[yy * s + xx]!;
    const top = at(x0, y0) * (1 - u) + at(x1, y0) * u, bottom = at(x0, y1) * (1 - u) + at(x1, y1) * u;
    return top * (1 - v) + bottom * v - this.shift;
  }

  /**
   * Into the cache under a temporary name, then renamed, so an interrupted run leaves no half file behind. A tile the source does not
   * have (204 or 404) becomes an empty file; any other failure (network, server) is an error, not unknown ground.
   */
  private fetch(key: string, path: string): void {
    mkdirSync(dirname(path), { recursive: true });
    const part = `${path}.part-${process.pid}`;
    const url = `${this.url}/${key}`;
    try {
      let status: string;
      try {
        status = execFileSync("curl", ["-s", "-A", "dorayaki-tour-lint", "-o", part, "-w", "%{http_code}", url], { encoding: "utf8" });
      } catch (e) {
        throw new Error(`DEM ${url}: the download failed (curl exit ${(e as { status?: number }).status})`);
      }
      if (status === "204" || status === "404") writeFileSync(part, "");
      else if (status !== "200") throw new Error(`DEM ${url}: HTTP ${status}`);
      renameSync(part, path);
    } finally {
      rmSync(part, { force: true });
    }
  }

  private tile(z: number, x: number, y: number): Tile | null {
    const key = `${z}/${x}/${y}`;
    const have = this.tiles.get(key);
    if (have !== undefined) { this.tiles.delete(key); this.tiles.set(key, have); return have; } // most recent last
    while (this.tiles.size >= MAX_TILES_IN_MEMORY) this.tiles.delete(this.tiles.keys().next().value!);
    // A cached tile is WebP (fetched) or PNG (a local Terrarium directory used as the cache): dem-decode.py reads either.
    let path = join(this.cache, String(z), String(x), `${y}.webp`);
    const png = join(this.cache, String(z), String(x), `${y}.png`);
    if (!existsSync(path) && existsSync(png)) path = png;
    if (!existsSync(path)) this.fetch(key, path);
    // An empty file is a tile the source does not have (kept, so no later run asks again): the ground there is unknown.
    // Any other file that does not decode is an error.
    if (statSync(path).size === 0) { this.tiles.set(key, null); return null; }
    const raw = execFileSync("python3", [this.decoder, path], { maxBuffer: 1 << 26 });
    const w = raw.readUInt32LE(0);
    const h = new Float32Array(raw.buffer.slice(raw.byteOffset + 8, raw.byteOffset + 8 + w * w * 4));
    const t = { size: w, h };
    this.tiles.set(key, t);
    return t;
  }
}

/** A ground function that counts the reads that found no ground, so a tool can refuse to write what it solved without it. */
export function countingGround<F extends (lng: number, lat: number) => number | null>(ground: F): { ground: (lng: number, lat: number) => number | null; unknown: () => number } {
  let n = 0;
  return {
    ground: (lng, lat) => {
      const g = ground(lng, lat);
      if (g === null) n++;
      return g;
    },
    unknown: () => n,
  };
}
