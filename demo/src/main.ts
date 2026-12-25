/**
 * Demo entry point: wires loading -> decoding -> custom layer.
 */
import { tourCaption } from "./tour-caption.js";
import { LngLat, Map as MapLibreMap, NavigationControl, setWorkerUrl, type ExpressionSpecification, type FilterSpecification, type SymbolLayerSpecification, addProtocol } from "maplibre-gl";

import { packSurfelTile } from "./decode-tile.js";
import type { PackedBlock } from "../../src/surfel-block.js";
import { tileLatitude, tileLongitude, tileWidthMetres, type TileAddress } from "../../src/tile-geometry.js";
import { DEMO_TILESETS, isDemoTileset, tilesetTiles, tileUrlPath, type DemoTileset } from "./demo-tile.js";
import { fetchTilesBytes } from "./load-tile.js";
import { Protocol } from "pmtiles";
import { FieldRecord, resourceKind } from "./field-record.js";
import { attachRecorder } from "./record-page.js";
import { isPmtilesUrl, loadPmtiles, pmtilesHref } from "./pmtiles-source.js";
import { isEqualTilesUrl, isEquatUrl, loadEqualTiles, loadEquat } from "./equaltiles-source.js";
import { loadTileJson, tileUrl, type TileSource } from "./tilejson.js";
import { decodeSizeTable, type SizeTable } from "./size-table.js";
import { tileIntersects, listIndex, type TileIndex } from "./tile-index.js";
import { RETAIN, SurfelLayer } from "./surfel-layer.js";
import { TileStreamer, type StreamedTile } from "./tile-streamer.js";
import { keepZoomAcrossPans } from "./pan-zoom-keeper.js";
import { LIFT_PX, terrainLift } from "./terrain-lift.js";
import { keepCameraClearance } from "./camera-clearance.js";
import { groundOf } from "michiyuki";
import { recolorRouteShield } from "./route-shield.js";
import { renderFrames, type RenderPlan } from "./frame-render.js";
import { cameraOfMapView, parseShotScript, playShots, scriptDuration, timelineOnMap, tourTrack, type GroundAt, type MapView, type TourHandle } from "michiyuki";
import { TrackLayer } from "michiyuki/maplibre";
import { TileTachometerControl } from "maplibre-gl-tile-tachometer-control";
import { countingGround } from "./loaded-ground.js";
import { keptTiles, mergeNeeds, nextRequests, planTour, waitBeforePlaying } from "./tour-plan.js";
import { isShotControlEvent, ShotControl } from "michiyuki";
import { buildSliders } from "./controls.js";
import { changedParams } from "./tune-params.js";
import { vegetationFlags } from "./vegetation.js";
import { classStyle } from "./class-palette.js";
import { decodeClassPlane, readClassPlane, VEGETATION_CLASSES, CLASS_DERIVED_CANOPY, CLASS_UNCLASSIFIED, type ClassPlane } from "../../src/class-plane.js";
import { extractClassPlanes } from "../../src/mlt-frame.js";
import { FrameBudget } from "./frame-budget.js";
import { showStartupError, withRetries } from "./retry.js";
import { readInferredPart } from "../../src/inferred.js";
import { decodeProvenancePlane } from "../../src/provenance-plane.js";
import { packedSurfelBlock } from "../../src/surfel-block.js";
import { bufferingState } from "./status-format.js";
import { applyLayoutC, type LayoutC } from "./layout-c.js";
import { mountPlacePanel } from "./place-panel.js";
import { placeById, tilesetUrls } from "./places.js";
import { ChurnLedger } from "./churn.js";
import { selectBudgetedTiles, selectMixedTiles, finestCut } from "./mixed-selection.js";
import type { View } from "michiyuki";
import { viewBounds } from "./view-bounds.js";
import { loadedGround, type TerrainMap } from "./loaded-ground.js";
import type { LngLatBoundsArray } from "./tile-view.js";

function tileToLngLat(t: TileAddress, x: number, y: number): [number, number] {
  return [tileLongitude(t, x), tileLatitude(t, y)];
}

/** Defined by the site build (scripts/build-site.ts): the page is the site's viewer, and MapLibre's worker lies beside it. */
declare const __DORAYAKI_SITE__: boolean | undefined;
declare const __DORAYAKI_WORKER_URL__: string | undefined;
const SITE = typeof __DORAYAKI_SITE__ !== "undefined" && __DORAYAKI_SITE__;

/**
 * The single-file site build bundles MapLibre into index.html, so
 * MapLibre's own import.meta.url no longer points next to its worker. That
 * build defines the worker's path relative to the page; the dev page
 * (unbundled MapLibre via an import map) leaves it undefined.
 */
if (typeof __DORAYAKI_WORKER_URL__ !== "undefined") {
  setWorkerUrl(new URL(__DORAYAKI_WORKER_URL__, document.baseURI).href);
}

/** The real-data tilesets, from the ledger of places (places.ts, E054): the published ones on the site, all of them on the dev page. */
const EXTERNAL_TILESETS: Readonly<Record<string, string>> = tilesetUrls(SITE);
type ExternalTileset = string;
type Tileset = DemoTileset | ExternalTileset;
const isExternal = (name: string): name is ExternalTileset => Object.hasOwn(EXTERNAL_TILESETS, name);

/** A query flag: the URL's value, else the tileset's default. */
const flag = (name: string, tileset: string): string | null =>
  new URLSearchParams(location.search).get(name) ?? placeById(tileset)?.flags?.[name] ?? null;

/**
 * Tileset from `?fixture=`. Without one: the growing prefecture tileset `nagasaki` (hfu, 2026-11-29: the site opens on real data), or the
 * synthetic `bridge` where `nagasaki` is not listed. An unknown name, or a place the site does not publish, opens the same.
 */
const fallback: Tileset = isExternal("nagasaki") ? "nagasaki" : "bridge";
const requested = new URLSearchParams(location.search).get("fixture") ?? fallback;
const tileset: Tileset = isDemoTileset(requested) || isExternal(requested) ? requested : fallback;

const fixtureEl = document.getElementById("fixture") as HTMLElement;
/** Layout C (the default, layout-c.ts; `?ui=panel` for the old panel): controls on the left, one display in the bottom; built after the tileset links, before the map. */
let layoutC: LayoutC | undefined;
fixtureEl.replaceChildren(
  ...[...(flag("fixtures", tileset) === "0" ? [] : DEMO_TILESETS), ...Object.keys(EXTERNAL_TILESETS)].flatMap((name, i) => {
    const node = name === tileset ? Object.assign(document.createElement("strong"), { textContent: placeById(name)?.title ?? name })
      : Object.assign(document.createElement("a"), { textContent: placeById(name)?.title ?? name, href: `?fixture=${name}` });
    return i === 0 ? [node] : [document.createTextNode(" | "), node];
  }),
);

// E039: `?render=<plan.json>&shots=<script>` renders the tour frame by frame to a local receiver (frame-render.ts): the map alone,
// no controls, labels without fading, one canvas pixel per CSS pixel, a canvas that can be read after drawing, and a fixed size
// (`?size=WxH`, default 1920x1080) whatever the window's.
const RENDER = new URLSearchParams(location.search).get("render");
/** What a splat weighs in a tile: 12 bytes, a little more for the header and the class plane (documents/frame-time-budget.md). */
const BYTES_PER_SPLAT_IN_TILE = 13.2;
if (RENDER) {
  const [w, h] = (new URLSearchParams(location.search).get("size") ?? "1920x1080").split("x").map(Number);
  const style = document.createElement("style");
  style.textContent = `#panel, .maplibregl-control-container { display: none !important; } html, body { overflow: hidden; } #map { width: ${w}px !important; height: ${h}px !important; }`;
  document.head.append(style);
}

// Layout C, floating, is the default (hfu, 2026-11-29); `?ui=panel` keeps the old floating panel until it is removed.
if (new URLSearchParams(location.search).get("ui") !== "panel" && !RENDER) {
  layoutC = applyLayoutC(placeById(tileset)?.title ?? tileset);
  const place = placeById(tileset) ?? { title: tileset, summary: "A synthetic test shape, generated from source code.", attribution: "" };
  mountPlacePanel(document.getElementById("ui-main")!, place, SITE ? { entry: "./" } : {});
}

// Minimize / restore the info panel (the title stays).
const panelEl = document.getElementById("panel") as HTMLElement;
const toggleEl = document.getElementById("panel-toggle") as HTMLButtonElement | null; // none in layout C
toggleEl?.addEventListener("click", () => {
  if (!toggleEl) return;
  const min = panelEl.classList.toggle("min");
  toggleEl.textContent = min ? "+" : "\u2212";
  toggleEl.setAttribute("aria-expanded", String(!min));
  toggleEl.setAttribute("aria-label", min ? "Restore the panel" : "Minimize the panel");
  toggleEl.title = min ? "Restore" : "Minimize";
});

const depthEl = document.getElementById("depth") as HTMLInputElement;
const hideVegEl = document.getElementById("hideveg") as HTMLInputElement;
hideVegEl.checked = new URLSearchParams(location.search).get("hideveg") === "1";
const colorEl = document.getElementById("colormode") as HTMLSelectElement;
{
  const c = new URLSearchParams(location.search).get("color");
  colorEl.value = c === "class" || c === "slope" || c === "aspect" ? c : "stored";
}
/** The tilt color mode of the select (`?color=slope`, `?color=aspect`), or undefined. */
const tiltMode = (): "slope" | "aspect" | undefined => (colorEl.value === "slope" || colorEl.value === "aspect" ? colorEl.value : undefined);
const legendEl = document.getElementById("legend") as HTMLDivElement;

/** A tileset's address names a TileJSON, (E052) a PMTiles archive read with range requests, or an EqualTiles bundle (index.json, .equat). */
const external: TileSource | undefined = isExternal(tileset)
  ? await withRetries(() => (isEquatUrl(EXTERNAL_TILESETS[tileset]!) ? loadEquat : isEqualTilesUrl(EXTERNAL_TILESETS[tileset]!) ? loadEqualTiles : isPmtilesUrl(EXTERNAL_TILESETS[tileset]!) ? loadPmtiles : loadTileJson)(EXTERNAL_TILESETS[tileset]!, document.baseURI))
    .catch((e: unknown) => { showStartupError(`The tileset ${tileset} could not be opened`, e); throw e; })
  : undefined;

/** The synthetic fixtures' tiles (an exact list); an external tileset has no list (D25). */
const fixtureTiles = external ? [] : tilesetTiles(tileset as DemoTileset);
/** Which tiles may exist, asked one view at a time: the TileJSON's bounds for a real tileset (D25), the exact list for a fixture. */
const tiles: TileIndex = external ? external.index : listIndex(fixtureTiles);
/** Outlines: the deepest zoom's tiles of a fixture; for a real tileset, its bounds (its tiles are not listed). */
const deepest = tiles.zooms[tiles.zooms.length - 1]!;
const outlines = external
  ? [(([w, s, e, n]) => [[w, n], [e, n], [e, s], [w, s], [w, n]])(external.bounds)]
  : fixtureTiles.filter((t) => t.z === deepest).map((t) => [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]].map(([x, y]) => tileToLngLat(t, x as number, y as number)));

/**
 * Basemap: hfu/stars' bvmap-starlight style (GSI optimized vector tiles,
 * nationwide), served by stars.optgeo.org. Used for every tileset.
 */
const BASEMAPS = { nightsky: "https://stars.optgeo.org/style/bvmap-nightsky", starlight: "https://stars.optgeo.org/style/bvmap-starlight" } as const;
/** `?basemap=nightsky|starlight` or a style URL; the default is bvmap-nightsky (the dark companion of starlight, dwg7/bvmap#1). */
const BASEMAP_PARAM = new URLSearchParams(location.search).get("basemap") ?? "nightsky";
const BASEMAP_STYLE: string = Object.hasOwn(BASEMAPS, BASEMAP_PARAM) ? BASEMAPS[BASEMAP_PARAM as keyof typeof BASEMAPS] : BASEMAP_PARAM;
/** Under a dark basemap the page behind the map is dark too: the basemap is faded and the gaps must not show white. */
const DARK_BASEMAP = BASEMAP_STYLE === BASEMAPS.nightsky || /night|dark/i.test(BASEMAP_PARAM);

/** The map's credit: the source's own (TileJSON or archive metadata), else the ledger's. */
const credit = external ? external.attribution || (placeById(tileset)?.attribution ?? "") : "";
const map = new MapLibreMap({
  container: "map",
  center: placeById(tileset)?.startView?.center ?? (external ? external.center : tileToLngLat(fixtureTiles[0] as TileAddress, 0.5, 0.5)),
  zoom: placeById(tileset)?.startView?.zoom ?? (external ? external.maxzoom + 1.5 : 18.3), // numazu: 19 + 1.5 = 20.5
  pitch: placeById(tileset)?.startView?.pitch ?? 60,
  bearing: placeById(tileset)?.startView?.bearing ?? -30,
  maxPitch: 85,
  // Terrain skirts (walls hung from the terrain tiles' edges to hide cracks) carry the faded basemap's texture: where
  // a road or a coastline crosses a tile edge they show as vertical lines below the splats (hfu, 2026-11-29).
  // Off by default; `?skirts=1` brings them back.
  terrainSkirtLength: flag("skirts", tileset) === "1" ? "auto" : "none",
  ...(RENDER ? { canvasContextAttributes: { preserveDrawingBuffer: true }, fadeDuration: 0, pixelRatio: 1 } : {}),
  // Camera in the URL fragment as #map=zoom/lat/lng/bearing/pitch; it
  // overrides the initial view above and survives reloads.
  hash: "map",
  style: BASEMAP_STYLE,
  // Real-data tilesets name their source next to the basemap's attribution.
  attributionControl: credit ? { customAttribution: credit, ...(layoutC ? { compact: true } : {}) } : layoutC ? { compact: true } : {},
});
map.addControl(new NavigationControl({ visualizePitch: true }));
// The tiles' tachometer (hfu/maplibre-gl-tile-tachometer-control): the map's own sources counted from its events (the basemap,
// the DEM) plus this page's tiles, which the streamer loads outside the map's sources and reports from `onInflight`
// below. Waiting only: a tile that fails is not counted — it is missing (D25) or dropped after its retries, and
// neither is on its way. The console's `dorayaki.report()` has the totals of loaded and drawn tiles.
const tileControl = new TileTachometerControl({ theme: DARK_BASEMAP ? "dark" : "auto" });
map.addControl(tileControl, "top-right");
layoutC?.attachMap(map);
if (layoutC) layoutC.setData([external ? credit.replace(/<[^>]*>/g, "") : "Synthetic fixture (deterministic, from source code).", ...(external ? [`zoom ${external.minzoom} to ${external.maxzoom}`] : [])]);
if (DARK_BASEMAP) map.getContainer().style.background = "#2f3a30";

/** E028 `?cold=1`: a query that no cache has seen, so every tile comes from the server (a first visit). */
const coldQuery = flag("cold", tileset) === "1" ? `cold=${Date.now().toString(36)}` : "";
const urlOf = (t: TileAddress): string => {
  const url = external ? tileUrl(external.template, t) : tileUrlPath(tileset as DemoTileset, t);
  return coldQuery ? `${url}${url.includes("?") ? "&" : "?"}${coldQuery}` : url;
};

/**
 * One loaded tile. The decoded Splat objects (about 280 bytes each in the JS heap) are not kept: they are turned into
 * instance data (56 bytes per splat) at once, and that is handed to the layer and dropped (E011).
 */
interface LoadedTile {
  tile: TileAddress;
  byteLength: number;
  count: number;
  levels: number[];
  /** The block's 12-byte records, uploaded as they are; kept for a tile handed to the layer again (the streamer's cache). */
  packed: PackedBlock;
  /** Class codes handed over with the records: the guess of vegetation.ts (64 vegetation, 1 other) for a tile without a class plane. */
  classes: Uint8Array | undefined;
  /** The tile's class plane (src/class-plane.ts), still compressed; kept for later decoding. */
  classPlane: ClassPlane | undefined;
  /** Its decoded class codes, once decoded. */
  classCodes?: Uint8Array;
  /** E082: the tile's inferred splats and their method codes (undefined without any, or with `?inferred=0`). */
  inferred?: { packed: PackedBlock; codes: Uint8Array };
  classesRequested?: boolean;
  /** The tile got the guess of vegetation.ts instead of a class plane (made only while a class feature was on). */
  guessed?: boolean;
}

/** E056 (`?measure=1`): tiles fetched, dropped, and leaving the drawn set (churn.ts), in `dorayaki.churn`. */
const recordFlag = new URLSearchParams(location.search).get("record") === "1";
const churn = new URLSearchParams(location.search).get("measure") === "1" || recordFlag ? new ChurnLedger() : undefined;
/** `?record=1` (documents/recording.md): ordinary use on a real machine, saved by the user as a file; field-record.ts. */
const record = recordFlag ? new FieldRecord() : undefined;
const splatMarks = ["/dorayaki-", external?.template.split("#")[0]!.split("{")[0] ?? ""];
if (record && typeof PerformanceObserver !== "undefined") {
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as PerformanceResourceTiming[]) record.resource(resourceKind(e.name, splatMarks), e);
  }).observe({ type: "resource", buffered: true });
}
/** Load-time measurements, summed over every tile loaded (E001 in EXPERIMENTS.md). */
const timings = { fetchMs: 0, decodeMs: 0, classMs: 0, classSplats: 0 };
/** Each set handed to the layer: when (ms since the page started), zoom, tiles, bytes (`dorayaki.deliveries`). */
const deliveries: Array<{ ms: number; zoom: number; tiles: number; bytes: number }> = [];
/** Class codes to hide: vegetation when the checkbox is on, plus `?hide=3,4,...` (codes 0 to 127). */
const extraHide = (flag("hide", tileset) ?? "").split(",").filter((c) => c.trim() !== "").map(Number).filter((c) => Number.isInteger(c) && c >= 0 && c < 128);
const hideCodes = (): number[] => [...(hideVegEl.checked ? VEGETATION_CLASSES : []), ...extraHide];
/** Whether a class feature (hide, color by class) is on. */
const classesNeeded = (): boolean => hideCodes().length > 0 || colorEl.value === "class";
/** The vegetation guess (vegetation.ts): `?vegh=` metres above the local ground, `?vegcell=` cell metres, `?vegshape=0` ignores the shape. */
const vegNumber = (name: string, fallback: number): number => { const v = Number(flag(name, tileset)); return v > 0 ? v : fallback; };
const vegOptions = { minHeight: vegNumber("vegh", 2), cellMetres: vegNumber("vegcell", 4), roundOnly: flag("vegshape", tileset) !== "0" };
/** Sizes of the tiles loaded so far (bytes), by `z/x/y`: the budget of `?mixed=1` uses them instead of a guess. */
const tileSizes = new Map<string, number>();
const sizeKey = (t: TileAddress): string => `${t.z}/${t.x}/${t.y}`;
/**
 * E061 (prototype): `?sizes=<url>`, the archive's size table (size-table.ts): the selection then counts every tile at its size before
 * it is loaded. Without it, or when it cannot be read, tiles never loaded are guessed as before.
 */
let sizeTable: SizeTable | undefined;
const sizesFlag = flag("sizes", tileset);
const sizesLoading = sizesFlag ? (async () => {
  const r = await fetch(new URL(sizesFlag, document.baseURI));
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  sizeTable = decodeSizeTable(new Uint8Array(await r.arrayBuffer()));
})().catch((e) => console.warn(`size table ${sizesFlag}:`, e)) : undefined;
/** A tile's size when it is known: as loaded, else from the size table. */
// The table is keyed by the PMTiles ids of a Web Mercator archive: EqualTiles addresses (face, order) are not those, and every tile would read
// as absent (0 bytes), which switches the budget off (review B, F6). An EqualTiles tileset ignores it.
if (sizesFlag && external?.place) console.warn("?sizes= is for Web Mercator archives: ignored for an EqualTiles tileset");
const knownBytes = (t: TileAddress): number | undefined => tileSizes.get(sizeKey(t)) ?? (external?.place ? undefined : sizeTable?.get(t));
/** A guess for a tile not loaded yet: the mean of the loaded tiles of its zoom, else a default (finest zoom larger, from E024's builds). */
function guessTileBytes(zoom: number): number {
  let n = 0, sum = 0;
  for (const [k, v] of tileSizes) if (k.startsWith(`${zoom}/`)) { n++; sum += v; }
  return n > 0 ? sum / n : zoom >= 17 ? 1.5e6 : 0.8e6;
}
/**
 * E028 (`?measure=1`): every tile fetch (start and end in ms since the page started, bytes; 0 for a missing tile) and, every 250 ms, how much of
 * the view the held tiles cover (`dorayaki.e028`). Without the flag only the fetch log is kept (a few numbers per tile).
 */
const e028 = {
  fetches: [] as Array<{ key: string; startMs: number; endMs: number; bytes: number }>,
  samples: [] as Array<{ ms: number; tourS: number; shot: number; zoom: number; desired: number; cTarget: number; cAny: number; missingBytes: number }>,
  tour: { s: -1, shot: -1 },
  /** E029: the planned tour (tiles, bytes) and the seconds waited before playing. */
  plan: undefined as { tiles: number; bytes: number; waitS?: number } | undefined,
};
/** E050 (`?measure=1`): every 100 ms the loads on their way (asked for, started) and the oldest wait; the tiles ever handed to the layer. */
const e050 = {
  samples: [] as Array<{ ms: number; inflight: number; active: number; oldestMs: number; wanted: number; done: number }>,
  shown: new Set<string>(),
  cancelled: { queued: 0, started: 0 },
  /**
   * Resource Timing of each splat tile response (the stars agent's proposal 1, 2026-12-01): start and end (ms since the page started),
   * time to first byte from the request's start (-1) and bytes on the wire (0) when the browser does not tell them (another origin without Timing-Allow-Origin, as stars), and the splat loads started at the last 100 ms sample before it was asked.
   */
  timing: [] as Array<{ key: string; startMs: number; endMs: number; ttfbMs: number; bytes: number; startedAtOnce: number }>,
};
/** Splat loads started now (set by the streamer's sampling below); read when a response's timing arrives. */
let startedNow = 0;
if (flag("measure", tileset) === "1" && typeof PerformanceObserver !== "undefined") {
  const pending = new Map<string, number>(); // url -> started loads when its fetch began
  new PerformanceObserver((list) => {
    for (const e of list.getEntries() as PerformanceResourceTiming[]) {
      const m = /\/(\d+)\/(\d+)\/(\d+)(?:\.\w+)?(?:\?|$)/.exec(e.name);
      if (!m || !pending.has(e.name)) continue; // only the splat tiles asked for here, not the basemap's or the DEM's
      e050.timing.push({ key: `${m[1]}/${m[2]}/${m[3]}`, startMs: Math.round(e.startTime), endMs: Math.round(e.responseEnd), ttfbMs: e.responseStart > 0 ? Math.round(e.responseStart - e.startTime) : -1,
        bytes: e.transferSize, startedAtOnce: pending.get(e.name) ?? -1 });
      pending.delete(e.name);
    }
  }).observe({ type: "resource", buffered: true });
  (e050 as { noteStart?: (url: string) => void }).noteStart = (url) => pending.set(url, startedNow);
}
// Inflate a gzip payload but never produce more than `max` bytes (the plane's count): a hostile payload cannot expand without bound.
const gunzip = async (bytes: Uint8Array, max: number): Promise<Uint8Array> => {
  const reader = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  const out = new Uint8Array(max);
  let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (n + value.byteLength > max) { await reader.cancel(); throw new Error(`a plane inflates to more than its ${max} bytes`); }
    out.set(value, n);
    n += value.byteLength;
  }
  return out.subarray(0, n);
};
async function loadTile(tile: TileAddress, signal?: AbortSignal): Promise<LoadedTile | null> {
  const t0 = performance.now();
  // Tiles listed from TileJSON bounds may not exist (204/404); those come back as null.
  (e050 as { noteStart?: (url: string) => void }).noteStart?.(urlOf(tile));
  let fetched: Array<Uint8Array | null>;
  try {
    fetched = external?.read ? [await external.read(tile, signal)] : await fetchTilesBytes([urlOf(tile)], signal, { allowMissing: external !== undefined });
  } catch (e) {
    record?.request(sizeKey(tile), t0, performance.now(), 0, signal?.aborted ? "aborted" : "failed");
    if (!signal?.aborted) record?.event(performance.now(), `failed ${sizeKey(tile)}: ${e instanceof Error ? e.message : String(e)}`);
    throw e;
  }
  const [bytes] = fetched;
  record?.request(sizeKey(tile), t0, performance.now(), bytes?.byteLength ?? 0, bytes ? "ok" : "missing");
  timings.fetchMs += performance.now() - t0;
  e028.fetches.push({ key: sizeKey(tile), startMs: Math.round(t0), endMs: Math.round(performance.now()), bytes: bytes?.byteLength ?? 0 });
  if (!bytes) { external?.index.markMissing(tile); return null; } // D25: the server has no such tile; the selection stops asking for it
  tileSizes.set(sizeKey(tile), bytes.byteLength);
  churn?.fetch(performance.now(), sizeKey(tile), bytes.byteLength);
  const t1 = performance.now();
  {
    const packed = packSurfelTile(bytes); // no Splat objects: the records go to the GPU as they are
    timings.decodeMs += performance.now() - t1;
    const [planeBody] = extractClassPlanes(bytes);
    let classPlane: ClassPlane | undefined;
    if (planeBody) {
      const p = readClassPlane(planeBody);
      if (p.count === packed.count) classPlane = { ...p, payload: p.payload.slice() }; // a copy: do not keep the whole tile alive
    }
    // Without a class plane, a guess from the splats stands in for the classes.
    // Without a class plane the guess stands in for the classes, but only when a class feature is on (it costs a pass over the splats);
    // switching one on later reloads the tiles.
    const guessed = !classPlane && classesNeeded();
    const classes = guessed ? Uint8Array.from(vegetationFlags(packed, external?.place?.(tile).widthMetres ?? tileWidthMetres(tile), vegOptions), (f) => (f ? CLASS_DERIVED_CANOPY : CLASS_UNCLASSIFIED)) : undefined;
    // E082: the inferred splats come in frames of their own; `?inferred=0` leaves them out, and a broken part is not drawn.
    let inferred: LoadedTile["inferred"];
    if (flag("inferred", tileset) !== "0") {
      try {
        const part = readInferredPart(bytes);
        if (part) inferred = { packed: packedSurfelBlock(part.block), codes: (await decodeProvenancePlane(part.plane, gunzip)).slice() };
      } catch (e) { console.warn(`inferred part of ${tile.z}/${tile.x}/${tile.y}:`, e); }
    }
    return { tile, byteLength: bytes.byteLength, count: packed.count, levels: packed.levels, packed, classes, classPlane, guessed, ...(inferred ? { inferred } : {}) };
  }
}

map.on("load", () => {
  // The look parameters (the panel's sliders and the flags `?vivid=`, `?shade=`, `?extent=`, `?clearance=`, `?look=soft`,
  // `?softcore=`, `?softscale=`, `?softfalloff=`): one state, applied to the layer by `applyTune`, edited by the sliders.
  // E059: set while a tour with an `eye` shot plays: such a camera stands where the tour says, metres over a square, and the demo's
  // camera clearance (for hand moves) must not lift it.
  let eyeTourPlaying = false;
  let tourPlaying = false; // for `?record=1`
  const tuneFrom = (useUrl: boolean) => {
    const get = (name: string, fallback: number): number => {
      const raw = useUrl ? flag(name, tileset) : (placeById(tileset)?.flags?.[name] ?? null);
      const v = raw === null || raw === "" ? NaN : Number(raw);
      return Number.isFinite(v) ? v : fallback;
    };
    const extent = get("extent", 0);
    return {
      vivid: Math.max(0, get("vivid", isExternal(tileset) ? 1.5 : 0)),
      jitter: Math.max(0, get("jitter", isExternal(tileset) ? 0.6 : 0)),
      shade: Math.min(1, Math.max(0, get("shade", 1))),
      extent: extent > 0 ? extent : 1,
      clearance: Math.max(0, get("clearance", 15)),
      softcore: Math.max(0.05, get("softcore", 1)),
      softscale: Math.max(0.05, get("softscale", 2)),
      softfalloff: Math.max(0.5, get("softfalloff", 5.5)),
    };
  };
  // The soft look (E018, tuned 2026-11-22: core 0.85 until 2026-11-22 evening, then 1.0 to close the dark dots on flat ground; size 2, edge 5.5; 52 against 56 frames per second on an M1) is the default for
  // the point-cloud tilesets; `?look=flat` draws opaque ellipses, `?look=soft` forces the soft look on the synthetic fixtures.
  // `?look=provenance` (E082) is a color mode, not a drawing look: the soft or flat choice stays the default.
  const softOf = (look: string | null): boolean => (look === null || look === "provenance" ? isExternal(tileset) : look === "soft");
  /** E067: `?look=surface`, surface splatting (surface-splat.ts), with `?surfeps=` (depth tolerance in splat radii) and `?surfw=` (weight exponent). */
  const surfaceLook = flag("look", tileset) === "surface";
  /** E068: `?look=stochastic`, the soft look as one dithered pass (surfel-layer.ts). */
  const stochasticLook = flag("look", tileset) === "stochastic";
  const surfaceNumber = (name: string, fallback: number): number => { const v = Number(flag(name, tileset)); return flag(name, tileset) !== null && Number.isFinite(v) && v > 0 ? v : fallback; };
  const tuneDefaults = tuneFrom(false);
  const tune = { ...tuneFrom(true), soft: softOf(flag("look", tileset)) };
  // Fade the basemap from zoom 15.5 (to 20 % at zoom 19) so the splats stand out; `?fade=0` keeps it as is.
  // Only layers whose opacity is a plain number are changed.
  const fade = (v: number): ExpressionSpecification => ["interpolate", ["linear"], ["zoom"], 15.5, v, 19, v * 0.2];
  if (flag("fade", tileset) !== "0") for (const l of map.getStyle().layers) for (const p of (l.type === "symbol" ? ["text-opacity", "icon-opacity"] : [`${l.type}-opacity`]) as "fill-opacity"[]) {
    const v = map.getPaintProperty(l.id, p) ?? 1;
    if (typeof v === "number") map.setPaintProperty(l.id, p, fade(v));
  }
  // hfu (2026-11-29): water that reads as water. The basemap's water areas (source layer WA: sea, lakes, rivers) are filled #14304a on
  // the dark basemap (chosen from four compared over the shipyards tour); `?water=<hex>` sets another, `?water=0` keeps the style's own.
  // The style's water layer ends at maxzoom 17; with terrain the near ground is drawn from z18 tiles even when the map's zoom is 16, so
  // the near sea fell back to the land background (a dark slab with a straight tile edge). The water is kept at every zoom.
  const water = flag("water", tileset) ?? (DARK_BASEMAP ? "14304a" : null);
  const waterHex = water && /^[0-9a-f]{6}$/i.test(water) ? `#${water}` : null;
  for (const l of map.getStyle().layers) {
    if (l.type !== "fill" || (l as { "source-layer"?: string })["source-layer"] !== "WA") continue;
    map.setLayerZoomRange(l.id, l.minzoom ?? 0, 24);
    if (waterHex) map.setPaintProperty(l.id, "fill-color", waterHex);
  }
  // hfu (2026-11-30): the national route number in its sign's colors, so it reads as a route number even over the splats. The style's
  // shield (sprite image `国道番号-20`, a grey inverted triangle) is filled with the road-sign blue, its alpha kept (route-shield.ts); the
  // number on it is white already. `?shield=<hex>` sets another blue, `?shield=0` keeps the style's grey.
  const shield = flag("shield", tileset) ?? "0054a6";
  if (shield !== "0" && /^[0-9a-f]{6}$/i.test(shield)) recolorRouteShield(map, shield);
  // hfu (2026-11-29): a quiet sky. `?sky=<zenith>,<horizon>[,<fog>[,<fog ground blend>]]` (hex colors) sets MapLibre's sky: the zenith
  // color shading into the horizon color, and a fog of the fog color (default: the horizon's) over the terrain from the fog ground blend
  // (0 the map center, 1 the horizon) outward. The fog tints the basemap only, not the splats, so it is kept near the horizon. `?sky=0`
  // leaves the style's (none: black). On the dark basemap the default is #08101e to #2a4060 (hfu, chosen from three compared over the
  // shipyards tour): dark at the zenith, a little lighter at the horizon so the ridges stand off the sky, in the water's blue.
  const sky = (flag("sky", tileset) ?? (DARK_BASEMAP ? "08101e,2a4060" : "")).split(",");
  if (sky.length >= 2 && sky.slice(0, 3).every((c) => /^[0-9a-f]{6}$/i.test(c))) {
    const [zenith, horizon, fog = horizon] = sky;
    const ground = Number(sky[3] ?? 0.9);
    map.setSky({
      "sky-color": `#${zenith}`, "horizon-color": `#${horizon}`, "fog-color": `#${fog}`,
      "sky-horizon-blend": 0.6, "horizon-fog-blend": 0.5, "fog-ground-blend": Number.isFinite(ground) ? Math.min(1, Math.max(0, ground)) : 0.9,
      "atmosphere-blend": 0,
    });
  }
  // Debug (`?terrain=1`): MapLibre terrain from stars' Terrarium DEM, to see how the custom layer behaves with it.
  const terrain = Number(flag("terrain", tileset));
  /** D32: the ground every consumer reads (ground.ts): the terrain where the map has it, 0 m where it has none, null where its tile is not here yet. */
  const ground = groundOf(loadedGround(map as unknown as TerrainMap, (lng, lat) => new LngLat(lng, lat)));
  if (terrain > 0) {
    // The DEM is lowered by `?terrainshift=` metres (default 2): it differs from the point cloud's ground by
    // -0.9 to +0.7 m (5 to 95 %, up to +2.4 m) in the Kawazu area (E010), and where it lies above the ground it
    // hides the splats. The Terrarium decode is spelled out so that `baseShift` can carry the shift
    // (MapLibre computes red*redFactor + green*greenFactor + blue*blueFactor - baseShift).
    const shift = Number(flag("terrainshift", tileset) ?? 2);
    // `?dem=<tile URL template>` (E048): a Terrarium DEM of the tileset's own, relative to the page, up to `?demmaxzoom=`; else stars'.
    // E052: or a PMTiles archive of such tiles, read with range requests through MapLibre's pmtiles protocol (its zooms from the archive).
    const dem = flag("dem", tileset);
    const demArchive = dem && isPmtilesUrl(dem) ? pmtilesHref(dem, document.baseURI) : undefined;
    if (demArchive) addProtocol("pmtiles", new Protocol().tile);
    const demSource = demArchive ? { url: `pmtiles://${demArchive}` }
      : dem ? { tiles: [new URL(dem, document.baseURI).href.replace(/%7B/g, "{").replace(/%7D/g, "}")], maxzoom: Number(flag("demmaxzoom", tileset) ?? 16) }
      : { url: "https://stars.optgeo.org/mapterhorn-japan-bridge" };
    map.addSource("dem", {
      type: "raster-dem", ...demSource, tileSize: 512,
      encoding: "custom", redFactor: 256, greenFactor: 1, blueFactor: 1 / 256, baseShift: 32768 + shift,
    });
    map.setTerrain({ source: "dem", exaggeration: terrain });
    // A pan drag over terrain ends at another zoom, and panning toward higher ground brings the camera down onto the
    // slope (pan-zoom-keeper.ts); keep the zoom instead. `?keepzoom=0` leaves the map as MapLibre moves it.
    if (flag("keepzoom", tileset) !== "0") {
      const ease = Number(flag("zoomease", tileset)); // `?zoomease=` milliseconds the zoom takes to return (default 1500; 0: jump)
      keepZoomAcrossPans(map, Number.isFinite(ease) && flag("zoomease", tileset) ? Math.max(0, ease) : undefined);
    }
    // `?clearance=<metres>`: lower the pitch just enough to keep the camera that high above the ground under it
    // (camera-clearance.ts); 15 m by default with terrain on, `?clearance=0` leaves the map as MapLibre moves it.
    keepCameraClearance(map, () => (eyeTourPlaying ? 0 : tune.clearance), ground);
  }
  // Debug overlay on top of the basemap: the demo tile's boundary.
  map.addSource("tile-outline", {
    type: "geojson",
    data: { type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: outlines } },
  });
  map.addLayer({
    id: "tile-outline",
    type: "line",
    source: "tile-outline",
    paint: { "line-color": "#d03030", "line-width": 2, "line-dasharray": [2, 2] },
  });
  const lod = Number(flag("lod", tileset));
  const dz = Number(flag("dz", tileset));
  // `?mixed=1`: tiles of several zooms at once, by distance from the camera (documents/demo.md, E015).
  // `1`: under a budget that always covers the view (E024; `?budget=` megabytes, default 40, and `?splats=` default 4000000); `2`: the older cap of 24 tiles.
  const mixedMode = flag("mixed", tileset);
  const mixed = mixedMode === "1" || mixedMode === "2";
  const budgetMB = Number(flag("budget", tileset)) > 0 ? Number(flag("budget", tileset)) : 40;
  const budgetSplats = Number(flag("splats", tileset)) > 0 ? Number(flag("splats", tileset)) : 4_000_000;
  // E085 (documents/frame-time-budget.md): `?frame=<ms>` makes the splat budget follow the frame time. The layer's GPU time per splat is
  // measured (a timer query; without one nothing changes), and the budget is what fits in `<ms>` less the map's 5 ms, lowered fast and
  // raised slowly. `?budget=` is then the ceiling in megabytes and `?splats=` (or the frame renderer, or a tour playing) fixes the budget.
  const frameMs = Number(flag("frame", tileset));
  const frameBudget = mixed && frameMs > 0 && !RENDER && !(Number(flag("splats", tileset)) > 0)
    ? new FrameBudget({ targetMs: frameMs, initial: budgetSplats, max: Math.max(budgetSplats, (budgetMB * 1e6) / BYTES_PER_SPLAT_IN_TILE) })
    : undefined;
  const adaptiveNow = (): boolean => frameBudget !== undefined && frameBudget.nsPerSplat !== undefined && !tourPlaying;
  const curSplats = (): number => (adaptiveNow() ? frameBudget!.splats : budgetSplats);
  const curBytes = (): number => (adaptiveNow() ? Math.min(budgetMB * 1e6, frameBudget!.splats * BYTES_PER_SPLAT_IN_TILE) : budgetMB * 1e6);
  // With terrain on, MapLibre's terrain at low zoom is coarser than the ground and lies above it in places, covering
  // the splats; raise them by `?lift=` pixels of the current zoom (default 1.2, E042; terrain-lift.ts). `?dz=` raises
  // everything by dz metres (debug).
  const liftPx = flag("lift", tileset) !== null && Number.isFinite(Number(flag("lift", tileset))) ? Math.max(0, Number(flag("lift", tileset))) : LIFT_PX;
  const zoomLift = (): number => (terrain > 0 ? terrainLift(map.getZoom(), map.getCenter().lat, liftPx) : 0);
  /** The tune state onto a layer (`extent` scales every splat's semi-axes, to cover gaps between neighbours; the soft look is E018). */
  const applyTune = (l: SurfelLayer): void => {
    l.vivid = tune.vivid;
    l.jitter = tune.jitter;
    l.shade = tune.shade;
    l.extent = tune.extent;
    const look = surfaceLook ? "surface" : stochasticLook ? "stochastic" : tune.soft ? "soft" : "flat";
    if (look !== l.look) frameBudget?.reset(); // the cost of a splat differs by a factor of two between the looks
    l.look = look;
    l.surfaceEps = surfaceNumber("surfeps", 0.04);
    l.surfaceFalloff = surfaceNumber("surfw", 4);
    l.lowPass = surfaceNumber("lowpass", 0); // E091
    l.edl = surfaceNumber("edl", 0);
    l.coreScale = tune.softcore;
    l.softScale = tune.softscale;
    l.softFalloff = tune.softfalloff;
  };
  // E055: GPU buffers of tiles that have left the set are kept, so that a camera coming back draws them without an upload:
  // `?gpucache=<MB>` of buffer data (default 32, 0: none, as before E055), at most 128 tiles. None for the frame renderer.
  const gpuCache = flag("gpucache", tileset);
  const gpuCacheMB = RENDER ? 0 : gpuCache !== null && Number.isFinite(Number(gpuCache)) && gpuCache !== "" ? Math.max(0, Number(gpuCache)) : RETAIN.bytes / 1e6;
  const retain = { bytes: gpuCacheMB * 1e6, tiles: RETAIN.tiles };
  const makeLayer = (): SurfelLayer => {
    const l = new SurfelLayer("surfels", [], retain);
    if (frameBudget) l.onGpuFrame = (ms, n) => frameBudget.observe(ms, n, performance.now());
    if (external?.place) l.placement = external.place; // E070: tiles that are not Web Mercator squares
    if (lod > 0) l.zoomOverride = lod; // debug: pick tiles and levels as if the map were at this zoom
    applyTune(l);
    if (mixed) l.drawAllTiles = true; // the streamer chose tiles of several zooms by distance
    l.setZOffset(dz + zoomLift());
    l.setDepthTest(depthEl.checked);
    l.setHideClasses(hideCodes());
    l.classColor = colorEl.value === "class";
    l.provenanceColor = flag("look", tileset) === "provenance"; // E082
    l.tiltColor = tiltMode();
    map.addLayer(l, "tile-outline"); // keep the 2D tile outlines visible on top
    return l;
  };
  let layer = makeLayer();
  let rewireCover: (() => void) | undefined; // the cover's hooks on a new layer (set where `?cover=` is on)
  // Labels (hfu, 2026-11-29): the basemap's place names in front of the splats when the view looks down steeply enough (`?labels=auto`,
  // the default: pitch at most `?labelpitch=` degrees, default 60; in Sasebo the names still sat over their places at 68), where a name placed at its ground point still sits over its place;
  // behind them when the view is flatter (a name at the ground would float in front of what stands before it). `?labels=front` and
  // `?labels=back` fix it either way.
  const labelMode = flag("labels", tileset) ?? "auto";
  const labelPitch = Number(flag("labelpitch", tileset) ?? 60);
  let labelsFront = false;
  // In front (`?labelstyle=0` keeps the basemap as it is): the dark basemap's dim grey names are lost on the bright aerial colours, so
  // white text on a dark halo, not faded with zoom; and only the names of things (stations, mountains, capes, facilities): the town
  // and district names (vt_code 210, 220), spot heights (7201), the symbols without a name (32xx, 63xx) and the contour and depth
  // values crowded the far town in a pitched view (hfu: the splats are the subject, not the names). The style's own values come
  // back when the names go behind again.
  const LABEL_FRONT_PAINT = { "text-color": "#ffffff", "text-halo-color": "rgba(16, 16, 16, 0.85)", "text-halo-width": 1.6, "text-halo-blur": 0.4, "text-opacity": 1 } as const;
  const code = ["get", "vt_code"];
  const NAMES_OF_THINGS = ["!", ["any", ["in", code, ["literal", [210, 220, 7201]]], ["all", [">=", code, 3200], ["<", code, 3300]], ["all", [">=", code, 6300], ["<", code, 6400]]]];
  // A filter that is a zoom `step` keeps `["zoom"]` at its top (the style spec requires it): the condition joins each of its outputs.
  const withNamesOfThings = (f: unknown): FilterSpecification => (Array.isArray(f) && f[0] === "step" ? f.map((x, i) => (i >= 2 && i % 2 === 0 ? ["all", x, NAMES_OF_THINGS] : x)) : ["all", f ?? true, NAMES_OF_THINGS]) as FilterSpecification;
  const styleLabels = map.getStyle().layers.filter((l): l is SymbolLayerSpecification => l.type === "symbol");
  const placeLabels = (force = false): void => {
    const front = labelMode === "front" || (labelMode === "auto" && map.getPitch() <= labelPitch);
    if (front === labelsFront && !force) return;
    labelsFront = front;
    const restyle = flag("labelstyle", tileset) !== "0";
    for (const l of styleLabels) {
      map.moveLayer(l.id, front ? "tile-outline" : "surfels");
      if (!restyle) continue;
      if (l["source-layer"] === "Cntr" || l["source-layer"] === "Isbt") map.setLayoutProperty(l.id, "visibility", front ? "none" : l.layout?.visibility ?? "visible");
      if (l["source-layer"] === "Anno") map.setFilter(l.id, front ? withNamesOfThings(l.filter) : l.filter ?? null);
      if (l.layout?.["text-field"] === undefined) continue;
      for (const k of Object.keys(LABEL_FRONT_PAINT) as Array<keyof typeof LABEL_FRONT_PAINT>) map.setPaintProperty(l.id, k, front ? LABEL_FRONT_PAINT[k] : l.paint?.[k]);
    }
  };
  placeLabels(true);
  map.on("pitch", () => placeLabels());
  depthEl.addEventListener("change", () => layer.setDepthTest(depthEl.checked));
  // The look panel: sliders edit `tune`, the layer follows, and the address bar carries the changed values (`link`).
  type TuneKey = keyof typeof tuneDefaults;
  const softEl = document.getElementById("soft") as HTMLInputElement;
  const basemapEl = document.getElementById("basemap") as HTMLSelectElement;
  softEl.checked = tune.soft;
  if (!Object.hasOwn(BASEMAPS, BASEMAP_PARAM)) basemapEl.add(new Option("custom (?basemap=)", BASEMAP_PARAM, true, true));
  else basemapEl.value = BASEMAP_PARAM;
  const syncUrl = (): string => {
    const q = new URLSearchParams(location.search);
    for (const k of Object.keys(tuneDefaults)) q.delete(k);
    q.delete("look");
    const { soft: _soft, ...numbers } = tune;
    for (const [k, v] of changedParams(numbers, tuneDefaults)) q.set(k, v);
    if (surfaceLook || stochasticLook) q.set("look", surfaceLook ? "surface" : "stochastic");
    else if (flag("look", tileset) === "provenance") q.set("look", "provenance");
    else if (tune.soft !== softOf(placeById(tileset)?.flags?.look ?? null)) q.set("look", tune.soft ? "soft" : "flat");
    const url = `${location.pathname}${q.size ? `?${q}` : ""}${location.hash}`;
    history.replaceState(null, "", url);
    return url;
  };
  const repaint = (): void => { applyTune(layer); map.triggerRepaint(); syncUrl(); };
  const sliderSpecs = [
    { key: "vivid", label: "vivid", min: 0, max: 3, step: 0.05, title: "Brighten and saturate the stored colors (0: as stored)" },
    { key: "jitter", label: "jitter", min: 0, max: 1.5, step: 0.05, title: "Deterministic per-splat shift and growth; breaks the regular lattice (0: as stored)" },
    { key: "shade", label: "shade", min: 0, max: 1, step: 0.05, title: "Strength of the shading (0: the colors as stored)" },
    { key: "extent", label: "splat size", min: 0.5, max: 2.5, step: 0.05, title: "Factor on every splat's semi-axes; covers gaps between neighbours" },
    { key: "softcore", label: "soft core", min: 0.2, max: 1.5, step: 0.05, title: "Soft look: scale of the opaque core that carries the depth" },
    { key: "softscale", label: "soft size", min: 1, max: 4, step: 0.05, title: "Soft look: scale of the feathered splat" },
    { key: "softfalloff", label: "soft edge", min: 1, max: 12, step: 0.25, title: "Soft look: Gaussian falloff exponent (larger: a tighter center)" },
    { key: "clearance", label: "camera m", min: 0, max: 60, step: 1, title: "Minimum height of the camera above the ground (terrain on; 0: off)" },
  ] as const;
  const setSlider = buildSliders(
    document.getElementById("tune-body") as HTMLElement,
    sliderSpecs.map((x) => ({ ...x, value: tune[x.key] })),
    (key, value) => { tune[key as TuneKey] = value; repaint(); },
  );
  softEl.addEventListener("change", () => { tune.soft = softEl.checked; repaint(); });
  basemapEl.addEventListener("change", () => {
    const q = new URLSearchParams(location.search);
    q.set("basemap", basemapEl.value);
    location.search = q.toString(); // a style swap would drop the custom layer: reload
  });
  (document.getElementById("tune-reset") as HTMLButtonElement).addEventListener("click", () => {
    Object.assign(tune, tuneDefaults, { soft: softOf(placeById(tileset)?.flags?.look ?? null) });
    softEl.checked = tune.soft;
    for (const k of Object.keys(tuneDefaults)) setSlider(k, tune[k as TuneKey]);
    repaint();
  });
  (document.getElementById("tune-link") as HTMLAnchorElement).addEventListener("click", (e) => {
    e.preventDefault();
    const url = location.origin + syncUrl();
    void navigator.clipboard?.writeText(url).catch(() => undefined);
    (e.currentTarget as HTMLAnchorElement).textContent = "link (copied)";
  });
  // A class feature was switched: tiles loaded without classes (no plane, and the guess not made because no feature was on) are loaded again.
  const onClassFeature = (): void => {
    layer.setHideClasses(hideCodes());
    layer.setClassColor(colorEl.value === "class");
    layer.setTiltColor(tiltMode());
    if (classesNeeded() && loaded.some((t) => !t.classPlane && !t.guessed && t.count > 0)) { layer.dropRetained(); streamer.reset(); refresh(); } else void ensureClasses();
  };
  hideVegEl.addEventListener("change", onClassFeature);
  colorEl.addEventListener("change", onClassFeature);

  // Only the tiles of the selected zoom that are in view are fetched, decoded and uploaded; the set is swapped
  // as a whole when it is complete (documents/demo.md).
  // E034: with terrain, the tile selection measures each tile at the terrain's height there (`?ground=centre` keeps the view's centre height
  // for every tile, as before, to compare).
  // D32: the one ground (ground.ts). With terrain on, the tile selection measures each tile at it (E034) and follows the bottom rays
  // down to it (E039); `?ground=centre` measures at the view's centre height instead (E034's comparison). `?canopy=<metres>` sets the
  // height above the ground the near-ground march allows for (default CANOPY_M, E042).
  const canopy = Number(flag("canopy", tileset));
  const groundOfView: Pick<View, "groundAt" | "canopy"> = terrain > 0 && flag("ground", tileset) !== "centre" ? { groundAt: ground, ...(canopy > 0 ? { canopy } : {}) } : {};
  // The view as the camera model of camera.ts takes it (for `?mixed=1`); the ground height under the view centre comes from the terrain.
  const currentView = (): View => {
    const c = map.getCenter();
    const canvas = map.getCanvas();
    return { lng: c.lng, lat: c.lat, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch(), width: canvas.clientWidth, height: canvas.clientHeight, centreZ: map.queryTerrainElevation(c) ?? 0, ...groundOfView };
  };
  let loaded: LoadedTile[] = [];
  /** E066b (`?cover=<zoom>`, with `?mixed=1`; off by default): the zoom of the cover kept under the view, and whether it is drawn now. */
  const coverZoom = Number(flag("cover", tileset));
  const coverOn = mixed && !RENDER && Number.isFinite(coverZoom) && coverZoom > 0;
  let coverShown = true;
  // Class codes: the hide checkbox hides vegetation (plus `?hide=3,4,...` codes), the select colors by class. The class planes of the
  // tiles are inflated only when one of them is used (a tile without a plane has the guess of vegetation.ts instead).
  const updateLegend = (): void => {
    const tilt = tiltMode();
    if (tilt) {
      const sw = (c: string): string => `<span style="display:inline-block;width:10px;height:10px;background:${c};border:1px solid #888"></span>`;
      legendEl.innerHTML = tilt === "slope"
        ? `slope of the splat's normal: ${sw("hsl(223,85%,55%)")} flat ${sw("hsl(112,85%,50%)")} 45° ${sw("hsl(0,85%,50%)")} vertical; ${sw("#aaa")} round`
        : `facing (axial; flat is white): ${sw("hsl(0,85%,50%)")} N–S ${sw("hsl(90,85%,50%)")} NE–SW ${sw("hsl(180,85%,45%)")} E–W ${sw("hsl(270,85%,60%)")} SE–NW`;
      return;
    }
    if (colorEl.value !== "class" && !hideVegEl.checked) { legendEl.textContent = ""; return; }
    const counts = new Map<number, number>();
    let total = 0;
    for (const t of loaded) for (const c of t.classCodes ?? []) { counts.set(c, (counts.get(c) ?? 0) + 1); total++; }
    if (total === 0) { legendEl.textContent = loaded.some((t) => t.classPlane) ? "classes loading…" : "no class plane in these tiles (a guess is used)"; return; }
    legendEl.innerHTML = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([code, n]) => {
      const st = classStyle(code);
      return `<span style="display:inline-block;width:10px;height:10px;background:rgb(${st.rgb.join(",")});border:1px solid #888"></span> ${st.name} ${(100 * n / total).toFixed(1)} %`;
    }).join("<br />");
  };
  async function ensureClasses(): Promise<void> {
    if (!classesNeeded()) { updateLegend(); return; }
    const t0 = performance.now();
    for (const t of loaded) {
      if (!t.classPlane || t.classesRequested) continue;
      t.classesRequested = true;
      try {
        t.classCodes = await decodeClassPlane(t.classPlane, gunzip);
        timings.classSplats += t.classCodes.byteLength;
        layer.setTileClasses(t.tile, t.classCodes);
      } catch (e) { console.warn(`class plane of ${t.tile.z}/${t.tile.x}/${t.tile.y}:`, e); }
    }
    timings.classMs += performance.now() - t0;
    updateLegend();
  }
  // Whether the layer holds the whole set the present view wants (E039: the frame renderer waits for it).
  let progress = { wanted: 0, done: 0 }, settled = false;
  // `?render=...&hold=1`: the tile set held over a clip (frame-render.ts), and the selections it is made of.
  let heldTiles: TileAddress[] | undefined;
  const seenSelections: TileAddress[][] = [];
  const inflightFlag = flag("inflight", tileset);
  const inflightCap = RENDER ? 0 : inflightFlag !== null && Number.isFinite(Number(inflightFlag)) ? Math.max(0, Math.floor(Number(inflightFlag))) : mixed ? 6 : 0;
  const streamer = new TileStreamer<LoadedTile>({
    candidates: tiles,
    ...(mixed ? { select: (_z: number, b: LngLatBoundsArray, maxZoom?: number) => heldTiles ?? (mixedMode === "2"
      ? selectMixedTiles(tiles, b, currentView(), { limit: 24, ...(maxZoom !== undefined ? { maxZoom } : {}) })
      : selectBudgetedTiles(tiles, b, currentView(), { maxBytes: curBytes(), maxSplats: curSplats(), knownBytes, priorBytes: guessTileBytes, ...(maxZoom !== undefined ? { maxZoom } : {}) })) } : {}),
    staged: flag("staged", tileset) !== "0", // show the next coarser zoom while the first set loads (`?staged=0` switches it off)
    // With `?mixed=1`: show tiles as they arrive (a moving camera otherwise waits for complete sets that keep being replaced)
    // and keep the last 64 tiles, for a camera coming back and for the tour's prefetch. Without it (nine tiles of one zoom a view)
    // the last 32, for a camera coming back (E055).
    ...(mixed ? { ...(RENDER ? {} : { progressive: 250 }), cache: RENDER ? 400 : 64 } : { cache: 32 }),
    load: loadTile,
    // E050: at most `?inflight=` loads at once (default 6 with `?mixed=1`, 0: no limit), the view's set first, and started loads nobody
    // wants any more aborted while the view's tiles wait (`?cancel=0` keeps them). Not for the frame renderer (`?render=`), unchanged.
    ...(inflightCap > 0 ? { maxInflight: inflightCap, cancelStale: flag("cancel", tileset) !== "0", coarseFirst: flag("order", tileset) === "coarse" } : {}),
    ...(mixed && !RENDER && (flag("live", tileset) === "1" || coverOn) ? { liveDelivery: true } : {}),
    // E066b (`?cover=<zoom>`): the tiles of that zoom over everything wanted, asked for first and kept under the view.
    ...(coverOn ? { coverOf: (wanted: readonly TileAddress[]): TileAddress[] => {
      const seen = new Map<string, TileAddress>();
      for (const t of wanted) if (t.z > coverZoom) { const a = { z: coverZoom, x: t.x >> (t.z - coverZoom), y: t.y >> (t.z - coverZoom) }; if (tiles.has(a)) seen.set(sizeKey(a), a); }
      return [...seen.values()];
    } } : {}),
    onInflight: (n) => tileControl.tiles({ waiting: n }),
    onProgress: ({ wanted, done }) => {
      progress = { wanted, done };
      if (done < wanted) settled = false;
    },
    onReady: (set, zoom) => {
      settled = progress.done >= progress.wanted; // the whole set, not a progressive part of it or the coarser first stage
      deliveries.push({ ms: Math.round(performance.now()), zoom, tiles: set.length, bytes: set.reduce((n, x) => n + x.data.byteLength, 0) });
      lastSet = set;
      present();
    },
  });
  /** E066b: the delivered set, drawn again when the cover comes or goes. */
  let lastSet: Array<StreamedTile<LoadedTile>> = [];
  function present(): void {
    const set = lastSet;
    {
      const cover = coverOn && coverShown ? streamer.coverTiles() : [];
      loaded = [...set.map((x) => x.data), ...cover.map((x) => x.data)];
      for (const t of loaded) e050.shown.add(sizeKey(t.tile));
      if (churn) {
        const view = viewBounds(currentView());
        churn.set(performance.now(), loaded.map((t) => ({ tile: t.tile, bytes: t.byteLength, splats: t.count })), chosenFor.camera, chosenFor.cause,
          (t) => tileIntersects(t, view, tiles.point));
      }
      // A finer tile over a cover tile that is drawn replaces it (E065): the layer keeps the pairs for the looks to come.
      layer.setTiles(loaded.map((t) => ({ tile: t.tile, packed: t.packed, ...((t.classCodes ?? t.classes) ? { classes: (t.classCodes ?? t.classes)! } : {}), ...(t.inferred ? { inferred: t.inferred } : {}), levels: t.levels,
        ...(coverOn && coverShown && t.tile.z > coverZoom ? { replaces: [{ z: coverZoom, x: t.tile.x >> (t.tile.z - coverZoom), y: t.tile.y >> (t.tile.z - coverZoom) }] } : {}) })));
      // The tiles keep their data: the cache may hand one over again after the layer has freed its buffers (E055).
      void ensureClasses();
    }
  }
  if (coverOn) {
    // The cover is drawn while the camera moves and until the tiles wanted have been drawn; then it goes (a settled view shows no
    // doubled splats). `onFirstDraw` says when a tile has been drawn: the cover goes only when every tile of the set has been.
    const drawn = new Set<string>();
    // A layer made after a lost WebGL context is wired the same way, and starts with nothing drawn (review B, F10).
    rewireCover = () => { drawn.clear(); layer.onFirstDraw = (t) => { drawn.add(sizeKey(t)); }; };
    rewireCover();
    let lastMove = -Infinity;
    map.on("move", () => { lastMove = performance.now(); });
    setInterval(() => {
      const moving = performance.now() - lastMove < 400;
      const settledNow = !moving && streamer.inflightCount === 0 && progress.done >= progress.wanted && lastSet.every((x) => drawn.has(sizeKey(x.tile)));
      layer.setLoadState({ moving, settled: settledNow });
      const show = !settledNow;
      if (show !== coverShown) { coverShown = show; present(); }
    }, 250);
  }
  if (flag("measure", tileset) === "1") setInterval(() => {
    e050.samples.push({ ms: Math.round(performance.now()), inflight: streamer.inflightCount, active: streamer.activeCount, oldestMs: Math.round(streamer.oldestInflightMs()), wanted: progress.wanted, done: progress.done });
    e050.cancelled = { ...streamer.cancelled };
    startedNow = streamer.activeCount;
  }, 100);
  /** E056: the camera and the cause of the last selection that changed the set. */
  let chosenFor = { camera: "", cause: "start" };
  let awaitingSizes = sizesLoading !== undefined; // E061: no selection on guesses while the table is on its way
  const refresh = (cause = "other"): void => {
    if (awaitingSizes) return;
    const b = map.getBounds();
    const c = map.getCenter(); // nearness is measured from where the map looks, not from the middle of the bounds (tilted views)
    let bounds: LngLatBoundsArray = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    // E039: with the ground known, also the near ground the screen's bottom shows over high ground (visibleBounds).
    if (groundOfView.groundAt) {
      const v = viewBounds(currentView());
      bounds = [Math.min(bounds[0], v[0]), Math.min(bounds[1], v[1]), Math.max(bounds[2], v[2]), Math.max(bounds[3], v[3])];
    }
    if (streamer.update(lod > 0 ? lod : map.getZoom(), bounds, [c.lng, c.lat])) {
      chosenFor = { camera: [c.lng, c.lat, map.getZoom(), map.getBearing(), map.getPitch()].map((x) => x.toFixed(5)).join(" "), cause };
      churn?.selected(performance.now(), streamer.selection(), chosenFor.camera, cause);
    }
  };
  map.on("moveend", () => refresh("move"));
  if (churn) setInterval(() => churn.residents(performance.now(), streamer.residents().map((r) => ({ tile: r.tile, bytes: r.data.byteLength }))), 250);
  // E039: the near ground the bounds reach (visibleBounds) needs the terrain under the camera; right after a move it may not have
  // arrived, so choose again once terrain tiles arrive (at most every 100 ms). Without it the frame kept a hole over a hill.
  if (groundOfView.groundAt) {
    let pending: ReturnType<typeof setTimeout> | undefined;
    map.on("sourcedata", (e: { sourceId?: string; tile?: unknown }) => {
      if (e.sourceId !== "dem" || !e.tile || pending) return;
      pending = setTimeout(() => { pending = undefined; refresh("dem"); }, 100);
    });
  }
  if (terrain > 0) map.on("zoom", () => layer.setZOffset(dz + zoomLift()));
  if (sizesLoading) void sizesLoading.then(() => { awaitingSizes = false; refresh("start"); });
  else refresh("start");
  // E028: every 250 ms, the tiles the view wants (the same budgeted selection) against the tiles the layer holds. Each wanted tile
  // weighs its ground area (4^(17 - z)); cTarget: the share held itself; cAny: also counting a held ancestor (whole) or held descendants
  // (their share), i.e. something is drawn there. missingBytes: the known or guessed bytes of the wanted tiles not held.
  if (mixed && flag("measure", tileset) === "1") {
    const parse = (k: string): TileAddress => { const [z, x, y] = k.split("/").map(Number); return { z: z!, x: x!, y: y! }; };
    setInterval(() => {
      const view = currentView();
      const want = selectBudgetedTiles(tiles, viewBounds(view), view, { maxBytes: curBytes(), maxSplats: curSplats(), knownBytes, priorBytes: guessTileBytes });
      const held = new Set(loaded.map((t) => sizeKey(t.tile)));
      const heldTiles = [...held].map(parse);
      let all = 0, target = 0, any = 0, missingBytes = 0;
      for (const t of want) {
        const area = 4 ** (17 - t.z);
        all += area;
        if (held.has(sizeKey(t))) { target += area; any += area; continue; }
        missingBytes += knownBytes(t) ?? guessTileBytes(t.z);
        let a = 0;
        for (const h of heldTiles) {
          if (h.z < t.z && t.x >> (t.z - h.z) === h.x && t.y >> (t.z - h.z) === h.y) { a = area; break; }
          if (h.z > t.z && h.x >> (h.z - t.z) === t.x && h.y >> (h.z - t.z) === t.y) a += 4 ** (17 - h.z);
        }
        any += Math.min(a, area);
      }
      e028.samples.push({ ms: Math.round(performance.now()), tourS: e028.tour.s, shot: e028.tour.shot, zoom: +view.zoom.toFixed(2), desired: want.length,
        cTarget: all > 0 ? +(target / all).toFixed(3) : 1, cAny: all > 0 ? +(any / all).toFixed(3) : 1, missingBytes: Math.round(missingBytes) });
    }, 250);
  }
  // `?shots=<name or path>`: play a shot script (shot-player.ts, documents/demo.md step 1) once the first
  // tiles are drawn. A bare name is `shots/<name>.json` next to this page. Any pointer, wheel, touch or key input stops
  // it and leaves the camera with the user. Progress goes to the console, one line per shot.
  // Without `?shots=`, a place that has a tour (places.ts) gets the control with a Play button and does not start by itself.
  const shotsParam = new URLSearchParams(location.search).get("shots") ?? placeById(tileset)?.tour;
  const autoplay = new URLSearchParams(location.search).has("shots");
  // The tiles the view would choose at these camera views, fetched ahead (a tour's 1.5 and 3 s ahead; the renderer's next frames).
  let rails: TrackLayer | undefined;
  const prefetchViews = (views: readonly MapView[], max: number): void => {
    const canvas = map.getCanvas();
    for (const v of views) {
      const view: View = { lng: v.center[0], lat: v.center[1], zoom: v.zoom, bearing: v.bearing, pitch: v.pitch, width: canvas.clientWidth, height: canvas.clientHeight, centreZ: v.elevation ?? map.getCenterElevation(), ...groundOfView };
      streamer.prefetch(selectBudgetedTiles(tiles, viewBounds(view), view, { maxBytes: curBytes(), maxSplats: curSplats(), knownBytes, priorBytes: guessTileBytes }), max);
    }
  };
  if (RENDER && shotsParam) {
    // E039: render the plan's frames to the receiver (`?post=`, default http://127.0.0.1:8010/frame/) instead of playing.
    const url = /^[\w-]+$/.test(shotsParam) ? `shots/${shotsParam}.json` : shotsParam;
    const post = new URLSearchParams(location.search).get("post") ?? "http://127.0.0.1:8010/frame/";
    map.once("idle", () => {
      void Promise.all([fetch(url).then((r) => r.json()), fetch(RENDER).then((r) => r.json())]).then(async ([s, plan]) => {
        const status = (text: string): void => { document.title = text; (window as { renderStatus?: string }).renderStatus = text; };
        // For checking a frame afterwards: the tiles the layer holds and the view the selection saw.
        Object.assign(window, { renderDebug: () => ({ held: loaded.map((t) => `${t.tile.z}/${t.tile.x}/${t.tile.y}`), view: currentView(), bounds: map.getBounds().toArray(), vb: viewBounds(currentView()), hasGround: !!groundOfView.groundAt, progress, settled, tilesLoaded: map.areTilesLoaded() }) });
        const result = await renderFrames(map, parseShotScript(s), plan as RenderPlan, { ...(terrain > 0 ? { groundAt: ground } : {}), settled: () => settled, post, onStatus: status, hide: (h: boolean) => { if (map.getLayer("surfels")) map.setLayoutProperty("surfels", "visibility", h ? "none" : "visible"); }, ...(mixed ? { ahead: (views: readonly MapView[]) => prefetchViews(views, 12) } : {}), ...(mixed && flag("hold", tileset) === "1" ? { hold: {
          release: () => { heldTiles = undefined; seenSelections.length = 0; refresh("hold"); },
          record: () => { seenSelections.push([...streamer.selection()]); },
          apply: () => { heldTiles = finestCut(tiles, seenSelections); console.info(`render: holding ${heldTiles.length} tiles over the clip`); refresh("hold"); },
        } } : {}) });
        status(`render: done, ${result.frames} frames, ${result.late} incomplete`);
      }).catch((e: unknown) => { (window as { renderStatus?: string }).renderStatus = `render: failed: ${e instanceof Error ? e.message : String(e)}`; console.error(e); });
    });
  } else if (shotsParam) {
    const url = /^[\w-]+$/.test(shotsParam) ? `shots/${shotsParam}.json` : shotsParam;
    // A small control shows the state (playing / finished / stopped by input) and offers Stop or Replay (shot-control.ts).
    const control = new ShotControl();
    if (layoutC) layoutC.mountTour(control.parts()); else map.addControl(control, "top-right");
    map.once("idle", () => {
      void fetch(url).then(async (r) => {
        if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
        const script = parseShotScript(await r.json());
        for (const w of script.warnings) console.warn(`shots: ${w}`);
        let stop: TourHandle | undefined;
        let index = 0, time = 0, duration = 0;
        // E029 (default with `?mixed=1`; `?route=0` keeps only the 1.5 and 3 s look-ahead): plan the tour's tiles, fetch them in deadline
        // order, wait before playing until the measured rate can deliver them in time (at most 30 s), keep them while the tour plays.
        const routeAware = mixed && flag("route", tileset) !== "0";
        let scheduler: ReturnType<typeof setInterval> | undefined;
        let stopReplanning: (() => void) | undefined;
        const endRoute = (): void => { stopReplanning?.(); if (scheduler) clearInterval(scheduler); scheduler = undefined; streamer.protect([]); };
        const play = (): void => {
          if (!routeAware) { start(); return; }
          const c = map.getCenter(), canvas = map.getCanvas();
          const startState = cameraOfMapView({ lng: c.lng, lat: c.lat, zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), ...(terrain > 0 ? { elevation: map.getCenterElevation() } : {}) }, canvas.clientHeight);
          // The ground of the route may not have loaded when it is planned (D32: unknown, the plan takes the script's own height): when
          // terrain arrives, plan again, all of it while waiting and the next 30 s while playing.
          const counted = terrain > 0 ? countingGround(ground) : undefined;
          const plan = (from?: number, to?: number): ReturnType<typeof planTour> => planTour(script.shots, startState, {
            ...(from !== undefined ? { from, to: to! } : {}), candidates: tiles, width: canvas.clientWidth, height: canvas.clientHeight, maxBytes: budgetMB * 1e6, maxSplats: budgetSplats,
            knownBytes, priorBytes: guessTileBytes, ...(counted ? { groundAt: counted.ground } : {}), ...(groundOfView.canopy ? { canopy: groundOfView.canopy } : {}),
            ...(coverOn ? { coverZoom } : {}), // E066c: the cover of the whole route is asked for first and kept
          });
          let needs = plan();
          let unknownBefore = counted?.unknown() ?? 0;
          let terrainArrived = false, plannedAt = performance.now();
          const onTerrain = (e: { sourceId?: string; tile?: unknown }): void => { if (e.sourceId === "dem" && e.tile) terrainArrived = true; };
          if (unknownBefore > 0) map.on("sourcedata", onTerrain);
          const replan = (tourTime: number | undefined): void => {
            if (!terrainArrived || performance.now() - plannedAt < (tourTime === undefined ? 1000 : 5000)) return;
            terrainArrived = false;
            plannedAt = performance.now();
            const seen = counted!.unknown();
            if (tourTime === undefined) needs = plan();
            else needs = mergeNeeds(needs, plan(tourTime, tourTime + 30));
            unknownBefore = counted!.unknown() - seen;
            if (tourTime === undefined && unknownBefore === 0) map.off("sourcedata", onTerrain);
          };
          stopReplanning = () => map.off("sourcedata", onTerrain);
          e028.plan = { tiles: needs.length, bytes: needs.reduce((n, x) => n + x.bytes, 0) };
          streamer.protect(keptTiles(needs, 0, 120e6));
          const t0 = performance.now();
          let tourStart: number | undefined;
          let arrived = 0;
          const bytesBefore = e028.fetches.reduce((n, f) => n + f.bytes, 0);
          scheduler = setInterval(() => {
            const now = performance.now();
            // The tour's own clock (the player's media time: it follows the rate, pauses and seeks).
            const tourTime = tourStart === undefined ? 0 : stop?.time() ?? time;
            replan(tourStart === undefined ? undefined : tourTime);
            streamer.request(nextRequests(needs, tourTime, (k) => streamer.state(k), Math.max(0, 6 - streamer.inflightCount), 120e6).map((n) => n.tile));
            streamer.protect(keptTiles(needs, tourTime, 120e6)); // only the tiles around the camera (a long tour's whole plan fills the streamer)
            if (tourStart !== undefined) return;
            // Waiting: the rate so far (bytes arrived since planning over the time since), and whether it delivers the rest in time.
            arrived = e028.fetches.reduce((n, f) => n + f.bytes, 0) - bytesBefore;
            const elapsed = (now - t0) / 1000;
            // Sizes as known now: a tile that arrived has its size, the others the mean of their zoom so far (the plan's guesses came
            // before any tile of this archive had arrived, and a new recipe's tiles are smaller than the default guess).
            const sized = needs.map((n) => ({ ...n, bytes: knownBytes(n.tile) ?? guessTileBytes(n.tile.z) }));
            const wait = waitBeforePlaying(sized, (k) => streamer.state(k) === "have", elapsed > 1 ? arrived / elapsed : 0);
            control.show(bufferingState(elapsed, wait));
            if (wait <= 0 || elapsed >= 30) {
              tourStart = now;
              e028.plan!.waitS = +elapsed.toFixed(1);
              start();
            }
          }, 100);
        };
        const start = (): void => {
          tourPlaying = true;
          console.info(`shots: playing ${script.shots.length} shot(s) from ${url}`);
          eyeTourPlaying = script.shots.some((s) => s.type === "eye");
          // `?path=1`: the tour's path as the rails of a roller coaster under the camera's own track, bright ahead and dim behind (michiyuki 0.2).
          if (flag("path", tileset) === "1") {
            const { timeline, restore } = timelineOnMap(map, script, terrain > 0 ? ground : undefined);
            restore();
            rails ??= new TrackLayer();
            rails.setTrack(tourTrack(timeline));
            rails.setTime(0);
            if (!map.getLayer(rails.id)) map.addLayer(rails);
          }
          const caption = tourCaption(map.getContainer());
          stop = playShots(map, script, {
            ...(terrain > 0 ? { groundAt: ground } : {}), // D32: the one ground
            // Load the tiles the camera will need 1.5 and 3 s from now (with `?mixed=1`, as the view would choose them there).
            ...(mixed ? { onAhead: (views) => prefetchViews(views, 6) } : {}),
            ignoreInput: isShotControlEvent,
            rate: control.rate,
            onShot: (i, shot) => { index = i; caption.set(shot.caption); e028.tour.shot = i; console.info(`shots: ${i + 1}/${script.shots.length} ${shot.type} (${shot.duration_s} s)`); },
            onFrame: (t, d) => {
              time = t; duration = d;
              e028.tour.s = t;
              rails?.setTime(t);
              control.show({ kind: "playing", index, count: script.shots.length, type: script.shots[index]!.type, time: t, duration: d, rate: stop?.rate() ?? control.rate });
            },
            onEnd: (reason) => {
              caption.set(undefined);
              tourPlaying = false;
              stop = undefined;
              eyeTourPlaying = false;
              endRoute();
              console.info(`shots: ${reason === "done" ? "finished" : reason === "user" ? "stopped by user input" : "stopped"}`);
              control.show(reason === "done" ? { kind: "done", duration } : { kind: reason, time, duration });
            },
          });
        };
        control.onSeek = (f) => stop?.seek(f * stop.duration);
        control.onRate = (r) => stop?.setRate(r);
        control.onButton = () => {
          if (stop) stop();
          else if (scheduler) { endRoute(); control.show({ kind: "ready", count: script.shots.length, duration: scriptDuration(script) }); } // Stop while waiting
          else play();
        };
        if (autoplay) play();
        else control.show({ kind: "ready", count: script.shots.length, duration: scriptDuration(script) });
      }).catch((e: unknown) => {
        const message = e instanceof Error ? e.message : String(e);
        console.error(`shots: ${message}`);
        control.show({ kind: "error", message });
      });
    });
  }
  // A lost WebGL context (the browser reclaims the GPU's memory) is restored by MapLibre for its own layers but not for
  // this custom layer, and the tiles' GPU buffers are gone with the context: add a new layer and fetch the tiles again.
  map.on("webglcontextrestored", () => {
    const rebuild = (tries: number): void => {
      if (!map.isStyleLoaded() && tries > 0) { setTimeout(() => rebuild(tries - 1), 250); return; }
      if (map.getLayer("surfels")) map.removeLayer("surfels");
      layer = makeLayer();
      rewireCover?.();
      placeLabels(true); // the new layer went on top of the labels
      streamer.reset();
      refresh();
    };
    rebuild(40);
  });
  /**
   * Frame timing: force `frames` repaints in a row and report the median
   * interval between rendered frames and the median CPU time of the
   * surfel layer's render(). GPU time is not measured.
   */
  const measureFrames = (frames = 120): Promise<Record<string, number | string | undefined>> =>
    new Promise((resolve) => {
      const stamps: number[] = [];
      const cpu: number[] = [];
      const onRender = () => {
        stamps.push(performance.now());
        if (layer.lastRenderMs !== undefined) cpu.push(layer.lastRenderMs);
        if (stamps.length > frames) {
          map.off("render", onRender);
          const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? NaN;
          const intervals = stamps.slice(1).map((t, i) => t - stamps[i]!);
          resolve({
            frames, medianFrameMs: median(intervals), medianLayerCpuMs: median(cpu),
            drawnSurfels: layer.lastDraw?.surfels, gpu: layer.gpu, userAgent: navigator.userAgent,
          });
        } else map.triggerRepaint();
      };
      map.on("render", onRender);
      map.triggerRepaint();
    });
  /**
   * Share of near-white (background) pixels in a screen rectangle given as
   * fractions of the canvas, read back inside a render event. Used by E006
   * to compare how many gaps different `?extent=` values leave on a road.
   */
  const holeFraction = (rect: [number, number, number, number] = [0.35, 0.55, 0.65, 0.9]): Promise<number> =>
    new Promise((resolve) => {
      const onRender = () => {
        map.off("render", onRender);
        const gl = map.getCanvas().getContext("webgl2") as WebGL2RenderingContext;
        const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
        const x0 = Math.floor(rect[0] * w), x1 = Math.floor(rect[2] * w);
        const y0 = Math.floor((1 - rect[3]) * h), y1 = Math.floor((1 - rect[1]) * h);
        const px = new Uint8Array((x1 - x0) * (y1 - y0) * 4);
        gl.readPixels(x0, y0, x1 - x0, y1 - y0, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let white = 0;
        for (let i = 0; i < px.length; i += 4) if (px[i]! > 235 && px[i + 1]! > 235 && px[i + 2]! > 235) white++;
        resolve(white / (px.length / 4));
      };
      map.on("render", onRender);
      map.triggerRepaint();
    });
  const report = () => ({
    tileset, tiles: loaded.length, surfels: loaded.reduce((n, t) => n + t.count, 0),
    encodedBytes: loaded.reduce((n, t) => n + t.byteLength, 0),
    fetchMs: timings.fetchMs, decodeMs: timings.decodeMs, uploadMs: layer.uploadMs, gpu: layer.gpu,
  });
  if (record) {
    const mb = (n: number): number => +(n / 1e6).toFixed(2);
    attachRecorder(record, {
      map,
      splatMarks,
      group: () => `${tourPlaying ? "tour" : "hand"}-${map.getTerrain() ? "terrain" : "flat"}`,
      sample: () => {
        const c = map.getCenter(), canvas = map.getCanvas();
        const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory;
        const splats = loaded.reduce((n, t) => n + t.count, 0);
        return {
          camera: [+c.lng.toFixed(5), +c.lat.toFixed(5), +map.getZoom().toFixed(2), +map.getBearing().toFixed(1), +map.getPitch().toFixed(1)],
          tour: tourPlaying, terrain: Boolean(map.getTerrain()), visible: document.visibilityState === "visible",
          cssSize: [canvas.clientWidth, canvas.clientHeight], pixels: [canvas.width, canvas.height], devicePixelRatio,
          drawnTiles: loaded.length, drawnMB: mb(loaded.reduce((n, t) => n + t.byteLength, 0)), drawnSplats: splats,
          // The splat layer's buffer data (13 bytes a splat) drawn and retained; not what the driver or the basemap take.
          splatBufferMB: mb(splats * 13), retainedBufferMB: mb(layer.retainedSize.bytes),
          heldTileMB: mb(streamer.residents().reduce((n, r) => n + r.data.byteLength, 0)),
          ...(heap ? { jsHeapMB: mb(heap.usedJSHeapSize) } : {}),
          inflight: streamer.inflightCount, active: streamer.activeCount, layerCpuMs: layer.lastRenderMs === undefined ? null : +layer.lastRenderMs.toFixed(2),
        };
      },
      info: () => ({
        address: location.href, tileset, budgetMB, budgetSplats, gpuCacheMB, gpu: layer.gpu, userAgent: navigator.userAgent,
        screen: [screen.width, screen.height], devicePixelRatio, cpuThreads: navigator.hardwareConcurrency,
        deviceMemoryGB: (navigator as { deviceMemory?: number }).deviceMemory ?? null,
      }),
      extra: () => ({ churn: churn!.summary(0) }),
    });
  }
  (window as unknown as { dorayaki: unknown }).dorayaki = {
    deliveries, e028, e050, churn,
    get frameBudget() { return frameBudget ? { splats: frameBudget.splats, nsPerSplat: frameBudget.nsPerSplat ?? null, active: adaptiveNow() } : null; },
    map, get layer() { return layer; }, get loaded() { return loaded; }, timings, report, measureFrames, holeFraction, refresh,
  };
});
