/**
 * E070 (experiment): a splat tileset on EqualTiles (HEALPix face) tiles, one PMTiles archive per face (z = order, x = ix, y = iy), read
 * with range requests. `equaltiles.json` (scripts/equaltiles-build.ts) names the archives. It gives the same tile source as a TileJSON,
 * with tiles addressed as z/x/y (src/equaltiles/address.ts), so the streamer and the selection are the map tiles' own; only where a tile
 * lies on the ground (`index.point`) and how its splats are placed (`place`) differ. A tile's bytes go to the same Surfel Block decoder.
 * E088: the same from one `.equat` file (equat-reader.ts), whose header and metadata stand for the catalog.
 */
import { readCatalog } from "../../src/equaltiles/catalog.js";
import { EtagMismatch, FetchSource, PMTiles, type Source } from "pmtiles";
import { openEquat } from "./equat-reader.js";
import { fromTileAddress, hpxTilePoint, NOMINAL_ZOOM_OFFSET } from "../../src/equaltiles/address.js";
import { frameWarp, hpxFrame, WARP_BELOW } from "../../src/equaltiles/frame.js";
import { lonLatToXYF, setLatitudeMode } from "../../src/equaltiles/geo.js";
import type { TileAddress } from "../../src/tile-geometry.js";
import { MAX_WITHIN, type BoundsIndex } from "./tile-index.js";
import type { TileSource } from "./tilejson.js";
import type { LngLatBoundsArray } from "./tile-view.js";

export function isEqualTilesUrl(url: string): boolean {
  return /(^|\/)index\.json(\?[^#]*)?$/.test(url); // the catalog of EqualTiles SPEC.md: `index.json`
}

export function isEquatUrl(url: string): boolean {
  return /\.equat(\?[^#]*)?$/.test(url);
}

/** Points along each side of a rectangle sampled to find its face coordinates' range (a rectangle is curved in them). */
const SAMPLES = 8;
/** How often a cell on a face boundary is split in four: 2^-7 of a grid cell, under 0.1 % of a view. */
const SPLIT_DEPTH = 7;

/**
 * Per face, the range of face coordinates the rectangle reaches. A grid of samples, and every cell whose corners are not all on one face
 * is split again, so the strip along a face's edge is found (a rectangle over the 0 meridian at London lost 9.5 to 12 % of it with the
 * grid alone: review B, F4).
 */
export function faceRanges([w, s, e, n]: LngLatBoundsArray): Map<number, [number, number, number, number]> {
  const out = new Map<number, [number, number, number, number]>();
  const at = (lng: number, lat: number): number => {
    const p = lonLatToXYF(lng, lat);
    const r = out.get(p.face);
    if (!r) out.set(p.face, [p.x, p.y, p.x, p.y]);
    else { r[0] = Math.min(r[0], p.x); r[1] = Math.min(r[1], p.y); r[2] = Math.max(r[2], p.x); r[3] = Math.max(r[3], p.y); }
    return p.face;
  };
  const split = (x0: number, y0: number, x1: number, y1: number, faces: [number, number, number, number], depth: number): void => {
    if (depth >= SPLIT_DEPTH || (faces[0] === faces[1] && faces[1] === faces[2] && faces[2] === faces[3])) return;
    const xm = (x0 + x1) / 2, ym = (y0 + y1) / 2;
    const fm = at(xm, ym), fb = at(xm, y0), ft = at(xm, y1), fl = at(x0, ym), fr = at(x1, ym);
    split(x0, y0, xm, ym, [faces[0], fb, fl, fm], depth + 1);
    split(xm, y0, x1, ym, [fb, faces[1], fm, fr], depth + 1);
    split(x0, ym, xm, y1, [fl, fm, faces[2], ft], depth + 1);
    split(xm, ym, x1, y1, [fm, fr, ft, faces[3]], depth + 1);
  };
  const lng = (i: number): number => w + ((e - w) * i) / SAMPLES, lat = (j: number): number => s + ((n - s) * j) / SAMPLES;
  const grid: number[][] = [];
  for (let i = 0; i <= SAMPLES; i++) { grid.push([]); for (let j = 0; j <= SAMPLES; j++) grid[i]!.push(at(lng(i), lat(j))); }
  for (let i = 0; i < SAMPLES; i++) for (let j = 0; j < SAMPLES; j++) {
    split(lng(i), lat(j), lng(i + 1), lat(j + 1), [grid[i]![j]!, grid[i + 1]![j]!, grid[i]![j + 1]!, grid[i + 1]![j + 1]!], 0);
  }
  return out;
}

/** Like boundsIndex: every tile of the data's face ranges may exist, until the archive says it does not. */
export function equalTilesIndex(bounds: LngLatBoundsArray, minOrder: number, maxOrder: number, faces: ReadonlySet<number>): BoundsIndex {
  const data = faceRanges(bounds);
  const missing = new Set<string>();
  const zooms: number[] = [];
  for (let o = minOrder; o <= maxOrder; o++) zooms.push(o + NOMINAL_ZOOM_OFFSET);
  const key = (t: TileAddress): string => `${t.z}/${t.x}/${t.y}`;
  const tilesOf = (rect: LngLatBoundsArray, z: number): TileAddress[] => {
    const order = z - NOMINAL_ZOOM_OFFSET;
    const n = 2 ** order;
    const at = (v: number): number => Math.min(n - 1, Math.max(0, Math.floor(v * n)));
    const out: TileAddress[] = [];
    for (const [face, r] of faceRanges(rect)) {
      const d = data.get(face);
      if (!d || !faces.has(face)) continue;
      const x0 = at(Math.max(r[0], d[0])), x1 = at(Math.min(r[2], d[2])), y0 = at(Math.max(r[1], d[1])), y1 = at(Math.min(r[3], d[3]));
      if (x1 < x0 || y1 < y0) continue;
      if (out.length + (x1 - x0 + 1) * (y1 - y0 + 1) > MAX_WITHIN) throw new Error(`more than ${MAX_WITHIN} tiles of order ${order} in one view`);
      for (let iy = y0; iy <= y1; iy++) for (let ix = x0; ix <= x1; ix++) {
        const t = { z, x: face * n + ix, y: iy };
        if (!missing.has(key(t))) out.push(t);
      }
    }
    return out;
  };
  return {
    zooms,
    point: hpxTilePoint,
    has: (t) => {
      const order = t.z - NOMINAL_ZOOM_OFFSET;
      if (order < minOrder || order > maxOrder || missing.has(key(t))) return false;
      const h = fromTileAddress(t);
      const d = data.get(h.face);
      if (!d || !faces.has(h.face)) return false;
      const n = 2 ** order;
      return h.ix >= Math.floor(d[0] * n) && h.ix <= Math.floor(d[2] * n) && h.iy >= Math.floor(d[1] * n) && h.iy <= Math.floor(d[3] * n);
    },
    within: (view, z) => {
      if (!zooms.includes(z)) return [];
      const [w, s, e, n] = view;
      const cut: LngLatBoundsArray = [Math.max(w, bounds[0]), Math.max(s, bounds[1]), Math.min(e, bounds[2]), Math.min(n, bounds[3])];
      return cut[0] >= cut[2] || cut[1] >= cut[3] ? [] : tilesOf(cut, z);
    },
    markMissing: (t) => { missing.add(key(t)); },
    get missing() { return missing.size; },
  };
}

/** The placement of one tile: its metric frame onto Web Mercator, and, for face coordinates below order 13 (D37), the correction. */
export function placeEqualTile(t: TileAddress, faceCoordinates: boolean): { widthMetres: number; model: Float64Array; xy: [number, number, number, number]; warp?: number[] } {
  const h = fromTileAddress(t);
  const f = hpxFrame(h);
  const s = 1 / f.metresPerUnit;
  return {
    widthMetres: Math.hypot(f.uv[0], f.uv[1]),
    model: Float64Array.of(s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, f.originX, f.originY, 0, 1),
    xy: [...f.uv] as [number, number, number, number],
    ...(faceCoordinates && h.order < WARP_BELOW ? { warp: frameWarp(h, f) } : {}),
  };
}

/** The tile source of a catalog, whatever holds the tiles: `read` gets a tile's bytes by its EqualTiles address. */
function equalTilesSource(name: string, m: ReturnType<typeof readCatalog>, read: (face: number, order: number, ix: number, iy: number, signal?: AbortSignal) => Promise<Uint8Array | null>): TileSource {
  setLatitudeMode(m.latitude); // E079: the tile boundaries' latitude is the tileset's property; before any address is computed
  return {
    template: `${name}#{z}/{x}/{y}`, // a name for the tile in logs; nothing fetches it
    index: equalTilesIndex(m.bounds, m.minOrder, m.maxOrder, new Set(m.faces.keys())),
    bounds: m.bounds,
    minzoom: m.minOrder + NOMINAL_ZOOM_OFFSET,
    maxzoom: m.maxOrder + NOMINAL_ZOOM_OFFSET,
    center: m.center ?? [(m.bounds[0] + m.bounds[2]) / 2, (m.bounds[1] + m.bounds[3]) / 2],
    attribution: m.attribution ?? "",
    place: (t) => placeEqualTile(t, m.faceCoordinates),
    read: async (t, signal) => {
      const h = fromTileAddress(t);
      if (!m.faces.has(h.face)) return null;
      const bytes = await read(h.face, h.order, h.ix, h.iy, signal);
      return bytes && bytes.byteLength > 0 ? bytes : null;
    },
  };
}

export async function loadEqualTiles(url: string, baseUrl: string, open: (href: string) => Source = (href) => new FetchSource(href)): Promise<TileSource> {
  const base = new URL(url, baseUrl);
  const response = await fetch(base);
  if (!response.ok) throw new Error(`GET ${url} failed: ${response.status}`);
  const m = readCatalog(await response.json(), url);
  const archives = new Map([...m.faces].map(([face, file]) => {
    const href = new URL(file, base).href;
    return [face, { href, archive: new PMTiles(open(href)) }] as [number, { href: string; archive: PMTiles }];
  }));
  return equalTilesSource(base.href, m, async (face, order, ix, iy, signal) => {
    const a = archives.get(face)!;
    const used = a.archive;
    try {
      const r = await used.getZxy(order, ix, iy, signal);
      return r ? new Uint8Array(r.data) : null;
    } catch (e) {
      // As in pmtiles-source.ts: a failed directory read stays in the library's cache; start over (not on an abort).
      if (!signal?.aborted && a.archive === used) a.archive = new PMTiles(open(a.href));
      throw e;
    }
  });
}

/** Chromium queues concurrent range requests of one URL behind its HTTP cache (seconds on a first view; hfu/equat D16): not used there. */
function httpSource(href: string): Source {
  const source = new FetchSource(href);
  if (/Chrome|Chromium|Edg|OPR/.test(globalThis.navigator?.userAgent ?? "")) source.chromeWindowsNoCache = true; // pmtiles' name for `cache: "no-store"`
  return source;
}

/** A bundle in one `.equat` file. The header gives orders, bounds, center and faces; the metadata the rest of the catalog. */
export async function loadEquat(url: string, baseUrl: string, open: (href: string) => Source = httpSource): Promise<TileSource> {
  const href = new URL(url, baseUrl).href;
  let archive = openEquat(open(href), url);
  const { header: h, metadata } = await archive;
  if (metadata.kind !== "surfels") throw new Error(`${url}: kind ${JSON.stringify(metadata.kind)} is not surfels`);
  if (h.bounds[0] <= -180 && h.bounds[2] >= 180) throw new Error(`${url}: this viewer needs the data's bounds in the header, not the whole world`);
  const faces = Array.from({ length: 12 }, (_, face) => ({ face, file: url })).filter(({ face }) => h.faceMask & (1 << face));
  const m = readCatalog({ ...metadata, minOrder: h.minOrder, maxOrder: h.maxOrder, bounds: h.bounds, center: h.center, faces }, url);
  return equalTilesSource(href, m, async (face, order, ix, iy, signal) => {
    const used = archive;
    try {
      return await (await used).tile(face, order, ix, iy, signal);
    } catch (e) {
      // The file was replaced, or the reopening failed: open it again for the next read.
      if (!signal?.aborted && archive === used && (e instanceof EtagMismatch || !(await used.then(() => true, () => false)))) archive = openEquat(open(href), url);
      throw e;
    }
  });
}
