/**
 * E056 (issue 123): does the budgeted selection (mixed-selection.ts) take back detail it has just loaded? It counts a tile never
 * loaded at a guess (the mean of the loaded tiles of its zoom) and a loaded one at its size. This replays that loop off the browser
 * with an archive's real tile sizes (read from its directories; no tile data is read): select for a camera, "load" what was selected,
 * select again, as the viewer does when something asks it to (a move's end, an arriving terrain tile). Flat ground at 0 m (no
 * terrain), so the sets are not exactly the browser's. Pure counting: tiles and bytes.
 *
 *   npm run simulate:selection -- <archive.pmtiles> [--budget 40] [--size 1024x768] [--batch 0] [--guess mean]
 *
 * E060: `--guess` is how a tile never loaded is counted: `mean` (the viewer's rule), `high-default` (the mean, else a high default),
 * `high` (always the high default), `p90` (the 90th percentile of the loaded tiles of its zoom, else the high default), `max` (the
 * largest tile of its zoom in nagasaki-s5) or `exact` (every size known ahead, as a size table or the directories would give it).
 * The last line is the first choice of a fresh page, held still, then turned by half a degree.
 * `--batch n`: only n of the missing tiles arrive between two selections (0: all).
 */
import { fstatSync, openSync, readSync } from "node:fs";
import { findTile, PMTiles, zxyToTileId, type RangeResponse, type Source } from "pmtiles";
import type { View } from "michiyuki";
import { viewBounds } from "../demo/src/view-bounds.js";
import { selectBudgetedTiles } from "../demo/src/mixed-selection.js";
import { boundsIndex } from "../demo/src/tile-index.js";
import type { TileAddress } from "../src/tile-geometry.js";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1]! : fallback; };
const budget = Number(opt("budget", "40")) * 1e6;
const [width, height] = opt("size", "1024x768").split("x").map(Number) as [number, number];
const batch = Number(opt("batch", "0"));
const RULES = ["mean", "high-default", "high", "p90", "max", "exact"] as const;
const rule = opt("guess", "mean") as (typeof RULES)[number];
if (!RULES.includes(rule)) { console.error(`--guess: one of ${RULES.join(", ")}`); process.exit(1); }
const high = (z: number): number => (z >= 17 ? 2.0e6 : z === 16 ? 0.8e6 : 1.35e6);
const largest = (z: number): number => (z >= 17 ? 2.0e6 : z === 16 ? 1.02e6 : 1.53e6);
const [path] = args;
if (!path) { console.error("usage: simulate-selection <archive.pmtiles> [--budget MB] [--size WxH] [--batch n]"); process.exit(1); }

class FileSource implements Source {
  private readonly fd: number;
  constructor(private readonly p: string) { this.fd = openSync(p, "r"); void fstatSync(this.fd); }
  getKey(): string { return this.p; }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const b = Buffer.alloc(length);
    const n = readSync(this.fd, b, 0, length, offset);
    return { data: b.buffer.slice(b.byteOffset, b.byteOffset + n) };
  }
}
const source = new FileSource(path);
const archive = new PMTiles(source);
const header = await archive.getHeader();
/** A tile's stored length from the directories alone; undefined when the archive lacks it. */
async function lengthOf(t: TileAddress): Promise<number | undefined> {
  const id = zxyToTileId(t.z, t.x, t.y);
  let offset = header.rootDirectoryOffset, length = header.rootDirectoryLength;
  for (let depth = 0; depth <= 3; depth++) {
    const e = findTile(await archive.cache.getDirectory(source, offset, length, header), id);
    if (!e) return undefined;
    if (e.runLength > 0) return e.length;
    offset = header.leafDirectoryOffset + e.offset; length = e.length;
  }
  return undefined;
}

const key = (t: TileAddress): string => `${t.z}/${t.x}/${t.y}`;
type Cam = { name: string; center: [number, number]; zoom: number; bearing: number; pitch: number };
const cam = (name: string, lng: number, lat: number, zoom: number, bearing: number, pitch = 60): Cam => ({ name, center: [lng, lat], zoom, bearing, pitch });
/** E055's ten views (scripts/e055-reload.js). */
const VIEWS: Cam[] = [
  cam("sasebo z14", 129.722, 33.157, 14, 20), cam("sasebo z15", 129.722, 33.152, 15, 20), cam("sasebo z15 east", 129.736, 33.159, 15, 20),
  cam("sasebo z16", 129.722, 33.157, 16, 20), cam("sasebo z17", 129.722, 33.162, 17, -30),
  cam("nagasaki z14", 129.87, 32.745, 14, 0), cam("nagasaki z15", 129.87, 32.745, 15, 0), cam("nagasaki z15 north", 129.87, 32.756, 15, 0),
  cam("nagasaki z16", 129.87, 32.745, 16, 40), cam("nagasaki z17", 129.874, 32.744, 17, 40),
];

/** `--guess exact`: every size ahead, filled before a selection asks (0: the archive lacks the tile). */
const exact = new Map<string, number>();

/** One page: the index with its missing tiles and the sizes learned so far, as in main.ts. */
function page() {
  const index = boundsIndex([header.minLon, header.minLat, header.maxLon, header.maxLat], header.minZoom, header.maxZoom);
  const sizes = new Map<string, number>();
  const guess = (zoom: number): number => {
    if (rule === "high") return high(zoom);
    if (rule === "max") return largest(zoom);
    const seen = [...sizes].filter(([k]) => k.startsWith(`${zoom}/`)).map(([, v]) => v).sort((a, b) => a - b);
    if (rule === "p90") return seen.length >= 4 ? seen[Math.floor(0.9 * (seen.length - 1))]! : Math.max(high(zoom), ...seen);
    if (seen.length > 0) return seen.reduce((n, v) => n + v, 0) / seen.length;
    return rule === "high-default" ? high(zoom) : zoom >= 17 ? 1.5e6 : 0.8e6;
  };
  const select = (c: Cam): TileAddress[] => {
    const view: View = { lng: c.center[0], lat: c.center[1], zoom: c.zoom, bearing: c.bearing, pitch: c.pitch, width, height, centreZ: 0 };
    return selectBudgetedTiles(index, viewBounds(view), view, { maxBytes: budget, maxSplats: 4_000_000, knownBytes: (t) => sizes.get(key(t)) ?? (rule === "exact" ? exact.get(key(t)) : undefined), priorBytes: guess });
  };
  const loaded = new Set<string>();
  const load = async (t: TileAddress): Promise<number> => {
    const n = await lengthOf(t);
    if (n === undefined) index.markMissing(t); else sizes.set(key(t), n);
    loaded.add(key(t));
    return n ?? 0;
  };
  return { select, load, loaded, sizes, index };
}

const ancestorIn = (t: TileAddress, set: readonly TileAddress[]): boolean => set.some((a) => a.z < t.z && t.x >> (t.z - a.z) === a.x && t.y >> (t.z - a.z) === a.y);

interface Result { rounds: number; stable: boolean; cycled: boolean; fetchedMB: number; finalMB: number; firstMB: number; peakMB: number; coarsened: number; coarsenedMB: number; zFirst: Record<number, number>; zFinal: Record<number, number> }
const zooms = (set: readonly TileAddress[]): Record<number, number> => set.reduce<Record<number, number>>((m, t) => { m[t.z] = (m[t.z] ?? 0) + 1; return m; }, {});

/** The still camera, selected again and again until the set no longer changes and is all loaded. */
async function settle(p: ReturnType<typeof page>, c: Cam): Promise<Result> {
  let previous: TileAddress[] = [], fetched = 0, coarsened = 0, coarsenedBytes = 0, first = 0, peak = 0;
  let zFirst: Record<number, number> = {};
  const seen: string[] = [];
  let cycled = false;
  for (let round = 1; round <= 200; round++) {
    const set = p.select(c);
    const sig = set.map(key).sort().join(",");
    if (seen.length > 0 && seen[seen.length - 1] !== sig && seen.includes(sig)) cycled = true;
    seen.push(sig);
    // Tiles of the previous set that had arrived and are now replaced by an ancestor: detail taken back.
    const now = new Set(set.map(key));
    for (const t of previous) if (!now.has(key(t)) && p.sizes.has(key(t)) && ancestorIn(t, set)) { coarsened++; coarsenedBytes += p.sizes.get(key(t))!; }
    const missing = set.filter((t) => !p.loaded.has(key(t)));
    const arriving = batch > 0 ? missing.slice(0, batch) : missing;
    for (const t of arriving) fetched += await p.load(t);
    const bytes = set.reduce((n, t) => n + (p.sizes.get(key(t)) ?? 0), 0);
    peak = Math.max(peak, bytes);
    if (round === 1) { zFirst = zooms(set.filter((t) => p.index.has(t))); }
    if (round === 1 && batch === 0) first = bytes;
    previous = set;
    if (missing.length === 0 && seen.length > 1 && seen[seen.length - 2] === sig) {
      return { rounds: round, stable: true, cycled, fetchedMB: fetched / 1e6, finalMB: bytes / 1e6, firstMB: first / 1e6, peakMB: peak / 1e6, coarsened, coarsenedMB: coarsenedBytes / 1e6, zFirst, zFinal: zooms(set.filter((t) => p.index.has(t))) };
    }
  }
  return { rounds: 200, stable: false, cycled, fetchedMB: fetched / 1e6, finalMB: NaN, firstMB: first / 1e6, peakMB: peak / 1e6, coarsened, coarsenedMB: coarsenedBytes / 1e6, zFirst, zFinal: {} };
}

const f = (x: number): string => x.toFixed(1);
// `exact`: select on what is known, read the sizes of what was chosen, until nothing chosen is unknown.
if (rule === "exact") {
  const index = page().index;
  for (const c of VIEWS.flatMap((v) => [v, { ...v, bearing: v.bearing + 0.5 }])) {
    for (let unknown = true; unknown;) {
      const view: View = { lng: c.center[0], lat: c.center[1], zoom: c.zoom, bearing: c.bearing, pitch: c.pitch, width, height, centreZ: 0 };
      unknown = false;
      for (const t of selectBudgetedTiles(index, viewBounds(view), view, { maxBytes: budget, maxSplats: 4_000_000, knownBytes: (x) => exact.get(key(x)), priorBytes: () => 0.1e6 })) {
        if (exact.has(key(t))) continue;
        const n = await lengthOf(t);
        if (n === undefined) index.markMissing(t);
        exact.set(key(t), n ?? 0);
        unknown = true;
      }
    }
  }
}
console.log(`budget ${budget / 1e6} MB, ${width} x ${height}, ${batch > 0 ? `${batch} tiles` : "all tiles"} arrive between selections`);
console.log("view | rounds | first set MB | final set MB | fetched MB | taken back: tiles, MB | cycle | zooms first -> final");
const total = { fetched: 0, final: 0, coarsened: 0, coarsenedMB: 0, cycles: 0, unstable: 0 };
for (const c of VIEWS) {
  const r = await settle(page(), c); // each view on a fresh page
  total.fetched += r.fetchedMB; total.final += r.finalMB; total.coarsened += r.coarsened; total.coarsenedMB += r.coarsenedMB; total.cycles += +r.cycled; total.unstable += +!r.stable;
  console.log(`${c.name} | ${r.rounds} | ${batch > 0 ? "-" : f(r.firstMB)} | ${f(r.finalMB)} | ${f(r.fetchedMB)} | ${r.coarsened}, ${f(r.coarsenedMB)} | ${r.cycled ? "yes" : "no"} | ${JSON.stringify(r.zFirst)} -> ${JSON.stringify(r.zFinal)}`);
}
console.log(`fresh pages: fetched ${f(total.fetched)} MB for final sets of ${f(total.final)} MB; taken back ${total.coarsened} tiles, ${f(total.coarsenedMB)} MB; cycles ${total.cycles}; unsettled ${total.unstable}`);
// One page: the ten views, then back and forth between two of them.
const one = page();
const walk = [...VIEWS, VIEWS[1]!, VIEWS[2]!, VIEWS[1]!, VIEWS[2]!, VIEWS[1]!, VIEWS[2]!];
let wf = 0, wc = 0, wcm = 0, again = 0;
const last = new Map<string, string>();
for (const c of walk) {
  const r = await settle(one, c);
  wf += r.fetchedMB; wc += r.coarsened; wcm += r.coarsenedMB;
  const sig = one.select(c).map(key).sort().join(",");
  if (last.has(c.name) && last.get(c.name) !== sig) again++;
  last.set(c.name, sig);
}
console.log(`one page, ${walk.length} views in turn: fetched ${f(wf)} MB; taken back ${wc} tiles, ${f(wcm)} MB; a view settled differently on a return ${again} times`);
// E060: the viewer's still camera is not selected again, so the first choice is what stays on the screen; then half a degree.
const first = { over: 0, worst: 0, sum: 0, fine: 0, fetched: 0, back: 0, backMB: 0, turned: 0, turnedOver: 0 };
for (const c of VIEWS) {
  const p = page();
  const set = p.select(c);
  let bytes = 0;
  for (const t of set) bytes += await p.load(t);
  const turned = p.select({ ...c, bearing: c.bearing + 0.5 });
  const now = new Set(turned.map(key));
  for (const t of set) if (!now.has(key(t)) && p.sizes.has(key(t)) && ancestorIn(t, turned)) { first.back++; first.backMB += p.sizes.get(key(t))! / 1e6; }
  let added = 0;
  for (const t of turned) if (!p.loaded.has(key(t))) added += await p.load(t);
  const after = turned.reduce((n, t) => n + (p.sizes.get(key(t)) ?? 0), 0);
  first.sum += bytes / 1e6; first.fetched += (bytes + added) / 1e6; first.turned += after / 1e6;
  first.worst = Math.max(first.worst, bytes / 1e6); first.over += +(bytes > budget); first.turnedOver += +(after > budget);
  first.fine += set.filter((t) => t.z >= 16 && (p.sizes.get(key(t)) ?? 0) > 0).length;
}
console.log(`first choices (guess ${rule}): over budget ${first.over}/${VIEWS.length}, worst ${f(first.worst)} MB, sum ${f(first.sum)} MB, z16+z17 tiles ${first.fine}; half a degree takes back ${first.back} tiles, ${f(first.backMB)} MB, then ${f(first.turned)} MB (over ${first.turnedOver}/${VIEWS.length}); fetched ${f(first.fetched)} MB`);
