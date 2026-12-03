/**
 * E053: the heights of what stands in the data. A footprint's or a circle's splats from a tile directory (`<z>/<x>/<y>.mlt`): the
 * ground there (a low percentile of the splats' heights) and the top (the `TOP_RANK`th highest splat, so a few stray points do not
 * make a tower and a thin mast among much ground still counts).
 * The DEM has no structures (E046: the Hario towers were cleared by a height given by hand); the splats do.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { extractSurfelBlocks } from "../src/mlt-frame.js";
import { decodeSurfelBlock } from "../src/surfel-block.js";
import { tileLatitude, tileLongitude, tileWidthMetres } from "../src/tile-geometry.js";

export interface Heights { ground_m: number; top_m: number; splats: number }

const cache = new Map<string, Array<[number, number, number]>>();
/** A tile's splats as [lng, lat, height]. */
function tileSplats(dir: string, z: number, x: number, y: number): Array<[number, number, number]> {
  const path = join(dir, String(z), String(x), `${y}.mlt`);
  let out = cache.get(path);
  if (out) return out;
  out = [];
  if (existsSync(path)) {
    const t = { z, x, y };
    for (const b of extractSurfelBlocks(new Uint8Array(readFileSync(path))))
      for (const s of decodeSurfelBlock(b)) out.push([tileLongitude(t, s.x), tileLatitude(t, s.y), s.z]);
  }
  cache.set(path, out);
  return out;
}

const tileX = (lng: number, z: number): number => Math.floor(((lng + 180) / 360) * 2 ** z);
const tileY = (lat: number, z: number): number => Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z);

/** The splats within `radius` metres of a point, as [east, north, height] metres from it. */
export function splatsNear(dir: string, lng: number, lat: number, radius: number, z = 17): Array<[number, number, number]> {
  const mx = 111320 * Math.cos((lat * Math.PI) / 180), my = 110574;
  const out: Array<[number, number, number]> = [];
  for (let x = tileX(lng - radius / mx, z); x <= tileX(lng + radius / mx, z); x++)
    for (let y = tileY(lat + radius / my, z); y <= tileY(lat - radius / my, z); y++) {
      if (tileWidthMetres({ z, x, y }) <= 0) continue;
      for (const [a, b, h] of tileSplats(dir, z, x, y)) {
        const e = (a - lng) * mx, n = (b - lat) * my;
        if (e * e + n * n <= radius * radius) out.push([e, n, h]);
      }
    }
  return out;
}

/** The splat counted as the top: this many splats stand as high or higher. */
export const TOP_RANK = 20;

const percentile = (sorted: number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)))]!;

export function heightsNear(dir: string, lng: number, lat: number, radius: number): Heights | null {
  const h = splatsNear(dir, lng, lat, radius).map((s) => s[2]).sort((a, b) => a - b);
  if (!h.length) return null;
  return { ground_m: percentile(h, 0.02), top_m: h[Math.max(0, h.length - TOP_RANK)]!, splats: h.length };
}
