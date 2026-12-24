/**
 * MapLibre custom-layer lifecycle for decoded surfels of one or more tiles.
 *
 * Only wires MapLibre's onAdd / render / onRemove to the GPU module, the
 * placement matrix, and tile selection (tile-selection.ts). Each tile keeps
 * its own buffers, model matrix and tile width; one shader program is
 * shared. Every frame it draws the tiles of one zoom, and a prefix of
 * progressive tiles, chosen from the current map zoom. Mercator projection only: it
 * uses defaultProjectionData.mainMatrix and does not support globe or
 * terrain.
 */
import type { CustomLayerInterface, CustomRenderMethodInput, Map as MapLibreMap } from "maplibre-gl";

import type { PackedBlock } from "../../src/surfel-block.js";
import { GpuFrameTimer } from "./gpu-timer.js";
import { tileWidthMetres, type TileAddress } from "../../src/tile-geometry.js";
import {
  type DrawOptions,
  createSurfelProgram,
  deleteSurfelBuffers,
  deleteSurfelProgram,
  drawSurfels,
  hideMaskOf,
  setBufferClasses,
  surfelBufferBytes,
  uploadPacked,
  type SurfelBuffers,
  type SurfelProgram,
} from "./gpu-surfels.js";
import { metricToMercatorMatrix, multiplyMat4, type Mat4 } from "./tile-matrix.js";
import { drawPlan, selectZoom, type TileDraw } from "./tile-selection.js";
import { inheritPendingData } from "./pending-tiles.js";
import { Retained } from "./retained.js";
import { SurfaceTargets } from "./surface-splat.js";

/**
 * E055: GPU memory kept for tiles that have left the drawn set, besides the set itself: their buffers, least recently left first
 * out. `bytes` counts the buffers' data (13 bytes a splat: surfelBufferBytes), not what the driver adds.
 */
export interface RetainOptions {
  bytes: number;
  tiles: number;
}
export const RETAIN: RetainOptions = { bytes: 32e6, tiles: 128 };

export interface LayerTile {
  tile: TileAddress;
  /**
   * The block's 12-byte records, uploaded as they are and decoded in the vertex shader. Absent for a tile the layer already
   * holds (it keeps its buffers) or one handed over again without its data (pending-tiles.ts).
   */
  packed?: Pick<PackedBlock, "count" | "records" | "zOrigin" | "zStep" | "scaleLog2Min">;
  /** Per-splat class codes for packed tiles (src/class-plane.ts), uploaded as one byte per splat; more can arrive later with setTileClasses (E021). */
  classes?: Uint8Array;
  /** E082: the tile's inferred splats (src/inferred.ts) and their method codes, kept apart from the observed records. */
  inferred?: { packed: Pick<PackedBlock, "count" | "records" | "zOrigin" | "zStep" | "scaleLog2Min">; codes: Uint8Array };
  /** Level table; omitted means one level holding every surfel. */
  levels?: readonly number[];
  /**
   * E065: held coarser tiles that this tile covers (the cover under the view, E066). The layer keeps the list; nothing is drawn
   * differently yet. A later look draws the tile in front of them and lets them go once this one has been drawn (`onFirstDraw`).
   */
  replaces?: readonly TileAddress[];
}

/**
 * E065: what the viewer tells the layer about loading. `moving`: the camera is changing now; `settled`: it has not changed for a
 * moment and nothing is loading. The viewer computes both (a tour moves the camera every frame, so `map.isMoving()` is not enough).
 * No look reads it yet.
 */
export interface LoadState {
  moving: boolean;
  settled: boolean;
}

/** The layer's looks: see `SurfelLayer.look`. */
export type Look = "flat" | "soft" | "surface" | "stochastic";

/** What the last frame drew. */
export interface DrawSummary {
  zoom: number;
  tiles: number;
  surfels: number;
  levelsDrawn: number;
  minRadius: number;
}

/** E070: a tile's metric frame: its nominal width, the matrix from metres to Web Mercator, and the block's x, y to metres. */
export interface TilePlacement {
  widthMetres: number;
  model: Mat4;
  xy?: readonly [number, number, number, number];
  /** D37: the correction added to `xy` (frame.ts `frameWarp`, metres). */
  warp?: readonly number[];
}

const mercatorPlacement = (tile: TileAddress): TilePlacement => {
  const widthMetres = tileWidthMetres(tile);
  return { widthMetres, model: metricToMercatorMatrix(tile, widthMetres) };
};

interface TileState {
  xy: TilePlacement["xy"];
  warp: TilePlacement["warp"];
  tile: TileAddress;
  levels: readonly number[];
  widthMetres: number;
  model: Mat4;
  buffers: SurfelBuffers | undefined;
  /** E065: the held coarser tiles this one covers, as the viewer last said. */
  replaces: readonly TileAddress[];
  /** E065: the layer has drawn this tile since it entered the set (`onFirstDraw` has been told). */
  drawn: boolean;
}

export class SurfelLayer implements CustomLayerInterface {
  readonly id: string;
  readonly type = "custom" as const;
  readonly renderingMode = "3d" as const;

  depthTest = true;
  /** E070: where each tile lies; set before the first tiles. Web Mercator squares by default. */
  placement: (tile: TileAddress) => TilePlacement = mercatorPlacement;
  /**
   * Debug aid: choose tiles and levels as if the map were at this zoom
   * (`?lod=` in the demo). Tile selection uses the map zoom by default, which
   * does not follow the camera's distance to the data (NOTES.md).
   */
  zoomOverride: number | undefined;
  /**
   * Draw every tile handed over, whatever its zoom (`?mixed=1`: the streamer already chose the tiles by distance,
   * mixed-selection.ts). Off: draw the tiles of the one zoom picked from the map zoom.
   */
  drawAllTiles = false;
  /**
   * `"soft"` (`?look=soft`, E018): every splat is drawn twice, an opaque core that carries the depth, then a larger
   * Gaussian-feathered blended splat on top, so neighbours melt into each other. `"flat"`: opaque ellipses. `"surface"`
   * (`?look=surface`, E067): surface splatting, a visibility pass, a weighted accumulation of the splats within a tolerance of the
   * nearest surface and a normalization (surface-splat.ts); a browser that cannot render into half floats, or a layer without depth
   * test, draws it flat.
   * `"stochastic"` (`?look=stochastic`, E068): the soft look's opacity as the chance of keeping each fragment, in one pass with
   * depth writes: no order, grain instead of a blend.
   */
  get look(): Look { return this.lookValue; }
  set look(value: Look) {
    this.lookValue = value;
    if (value === "surface") this.prerender = (gl, options) => { this.frameTimer?.begin(); this.surfacePrerender(gl, options); this.frameTimer?.end(); };
    else delete this.prerender; // the map runs an offscreen pass only for a layer that has one
  }
  private lookValue: Look = "flat";
  /**
   * E085: called with the GPU time of a frame of this layer (milliseconds) and the splats drawn in it, a few frames after it, where the
   * browser has a timer query. Set it before the layer is added; the budget that follows the frame time (frame-budget.ts) is its reader.
   */
  onGpuFrame: ((gpuMs: number, splats: number) => void) | undefined;
  private frameTimer: GpuFrameTimer | undefined;
  private frameSplats = 0;
  /** The offscreen pass of the surface look; present only while that look is on. */
  prerender?: (gl: WebGL2RenderingContext, options: CustomRenderMethodInput) => void;
  /** Surface look: the depth tolerance in splat radii and the exponent of the Gaussian weight (`?surfeps=`, `?surfw=`). */
  surfaceEps = 0.04;
  /** E091 (`?lowpass=<px>`): the smallest half-extent of a splat on the screen, in pixels; its weight falls by the area gained. 0: off. */
  lowPass = 0;
  /** E091 (`?edl=<strength>`, the surface look only): eye-dome lighting on the visibility depth in the normalization pass. 0: off. */
  edl = 0;
  surfaceFalloff = 4;
  private targets: SurfaceTargets | undefined;
  /** What the offscreen pass drew in this frame, for `render` to composite and report; undefined when it drew nothing. */
  private surfaceFrame: { zoom: number; tiles: number; surfels: number; plan: TileDraw; first: TileState[]; ms: number } | undefined;
  /** Soft look: the core's scale and the feathered splat's scale, as factors on the semi-axes. */
  coreScale = 1;
  softScale = 1.8;
  /** Soft look: exponent of the Gaussian falloff over the feathered quad (6.5 = a Gaussian over 3.6 sigma across). */
  softFalloff = 6.5;
  /** Strength of the shading, 0..1 (`?shade=`; 0 draws the colors as stored, like a 3D Gaussian splat). */
  shade = 1;
  /** Strength of the color grade of the stored colors (`?vivid=`, gpu-surfels.ts GRADE_GLSL): 0 as stored, 1 brighter and more saturated. */
  vivid = 0;
  /** Deterministic per-splat irregularity of position and size (`?jitter=`, gpu-surfels.ts JITTER_GLSL): 0 as stored. */
  jitter = 0;
  /** The class codes whose splats are not drawn, as a 128-bit mask (set with setHideClasses; the demo's checkbox, `?hide=`; E021). */
  private hideMask: Uint32Array<ArrayBuffer> = new Uint32Array(4);
  /** Color by class (`?color=class`): the palette of class-palette.ts instead of the stored colors. */
  classColor = false;
  /** E082, `?look=provenance`: draw the inferred splats in the color of their method. */
  provenanceColor = false;
  /** Color by the tilt of the normal (`?color=slope` or `?color=aspect`), or undefined for the stored (or class) color. */
  tiltColor: "slope" | "aspect" | undefined = undefined;
  private pendingClasses = new Map<string, { tile: TileAddress; codes: Uint8Array }>();
  /** Factor on every splat's semi-axes (`?extent=` in the demo); 1 draws the 2-sigma ellipse. */
  extent = 1;

  /**
   * E065: told once for each tile of the set, after the first frame that submitted its draw calls, with `performance.now()` at the end
   * of that `render()`: CPU time of the submission, not of the GPU finishing. A tile that leaves the set and comes back is told again.
   * The viewer may let go of a tile this one replaces once it has been told (so a swap leaves no hole). A callback that throws is
   * logged and does not stop the frame.
   */
  onFirstDraw: ((tile: TileAddress, ms: number) => void) | undefined;
  private loadState: LoadState = { moving: false, settled: false };

  private tiles: TileState[] = [];
  /** E055: buffers of tiles that have left the set. */
  private readonly retained: Retained<SurfelBuffers>;
  /** Tiles that came back and were drawn from retained buffers, without an upload. */
  retainedHits = 0;
  /** Set by dropRetained, carried out at the next frame (deleting needs the GL context). */
  private dropPending = false;
  /** Tiles handed over by setTiles, applied at the start of the next render (uploads need the GL context). */
  private pending: readonly LayerTile[] | undefined;
  private zOffset = 0;
  private map: MapLibreMap | undefined;
  private program: SurfelProgram | undefined;
  /** Summary of the most recent frame (for status display). */
  lastDraw: DrawSummary | undefined;
  /** Milliseconds spent creating the program and uploading tiles' buffers, summed over every upload. */
  uploadMs: number | undefined;
  /** CPU milliseconds of the most recent render() call (draw submission, not GPU time). */
  lastRenderMs: number | undefined;
  /** WebGL renderer string, when the browser exposes it. */
  gpu: string | undefined;

  constructor(id: string, tiles: readonly LayerTile[] = [], retain: RetainOptions = RETAIN) {
    this.id = id;
    this.pending = tiles;
    this.retained = new Retained(retain.bytes, retain.tiles);
  }

  /** What the retained buffers hold now (E055). */
  get retainedSize(): { tiles: number; bytes: number } {
    return { tiles: this.retained.count, bytes: this.retained.bytes };
  }

  /** Free the retained buffers at the next frame: their tiles' data is to be loaded and uploaded anew. */
  dropRetained(): void {
    this.dropPending = true;
    this.map?.triggerRepaint();
  }

  /**
   * Replace the drawn tiles. Tiles already present (same address) keep their
   * GPU buffers, and those no longer listed are retained within a budget
   * (E055), so that one that comes back is not uploaded again; others are
   * uploaded. The change happens at the start of the next frame.
   */
  setTiles(tiles: readonly LayerTile[]): void {
    // A set that replaces one the next frame has not applied yet: the caller hands the data over and drops its copy,
    // so a tile in both sets arrives here without data the second time; take it from the first.
    this.pending = this.pending ? inheritPendingData(this.pending, tiles) : tiles;
    this.map?.triggerRepaint();
  }

  private applyPending(gl: WebGL2RenderingContext): void {
    if (this.dropPending) {
      this.dropPending = false;
      for (const b of this.retained.drain()) deleteSurfelBuffers(gl, b);
    }
    const next = this.pending;
    if (!next) return;
    this.pending = undefined;
    const t0 = performance.now();
    const address = (t: TileAddress): string => `${t.z}/${t.x}/${t.y}`;
    const have = new Map(this.tiles.map((t) => [address(t.tile), t]));
    // First what is held: tiles that stay keep their state, tiles that come back take their retained buffers.
    const found = next.map(({ tile, classes }) => {
      const k = address(tile);
      const kept = have.get(k);
      if (kept) {
        have.delete(k);
        // Classes that arrive for a tile already drawn (a class feature switched on, a tileset without a class plane, whose guess is made
        // only then) go to its buffers; they were dropped here before (review B, F2).
        if (classes && kept.buffers && !kept.buffers.hasClasses) setBufferClasses(gl, kept.buffers, classes);
        return { kept };
      }
      const buffers = this.retained.take(k);
      if (buffers) {
        this.retainedHits++;
        if (classes && !buffers.hasClasses) setBufferClasses(gl, buffers, classes);
      }
      return { buffers };
    });
    // Then what leaves, and what no longer fits is freed before anything new is uploaded.
    for (const [k, gone] of have) {
      if (gone.buffers) for (const b of this.retained.put(k, gone.buffers, surfelBufferBytes(gone.buffers))) deleteSurfelBuffers(gl, b);
    }
    this.tiles = next.map(({ tile, packed, classes, inferred, levels, replaces }, i): TileState => {
      const { kept, buffers: back } = found[i]!;
      if (kept) { kept.replaces = replaces ?? []; return kept; }
      const { widthMetres, model, xy, warp } = this.placement(tile);
      if (this.zOffset) model[14] = this.zOffset * model[10]!;
      const buffers = back ?? (packed ? uploadPacked(gl, packed.records, packed.count, packed.zOrigin, packed.zStep, packed.scaleLog2Min, classes) : undefined);
      if (buffers && !back && inferred) {
        const p = inferred.packed;
        buffers.inferred = uploadPacked(gl, p.records, p.count, p.zOrigin, p.zStep, p.scaleLog2Min, inferred.codes);
      }
      const count = buffers ? buffers.count : 0;
      return { tile, levels: levels ?? [count], widthMetres, model, xy, warp, buffers, replaces: replaces ?? [], drawn: false };
    });
    gl.finish(); // include the driver's copy in the measurement
    this.uploadMs = (this.uploadMs ?? 0) + (performance.now() - t0);
  }

  private applyPendingClasses(gl: WebGL2RenderingContext): void {
    if (this.pendingClasses.size === 0) return;
    const wanted = this.pendingClasses;
    this.pendingClasses = new Map();
    for (const t of this.tiles) {
      const k = `${t.tile.z}/${t.tile.x}/${t.tile.y}`;
      const hit = wanted.get(k);
      if (hit && t.buffers) setBufferClasses(gl, t.buffers, hit.codes);
      wanted.delete(k);
    }
    // A tile that left between the request and this frame: its retained buffers take the codes (it is not asked for again).
    for (const [k, { codes }] of wanted) {
      const buffers = this.retained.get(k);
      if (buffers) setBufferClasses(gl, buffers, codes);
    }
  }

  onAdd(map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.map = map;
    const t0 = performance.now();
    this.program = createSurfelProgram(gl);
    this.uploadMs = performance.now() - t0;
    this.applyPending(gl);
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    this.gpu = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER));
  }

  /** One pass over the tiles of the drawn zoom; the tiles it drew, the splats and the last plan (and which tiles are drawn for the first time, if `collect`). */
  private drawTiles(
    gl: WebGL2RenderingContext, options: CustomRenderMethodInput, displayZoom: number, zoom: number,
    pass: "flat" | "core" | "soft" | "visibility" | "attribute" | "stochastic", scale: number, collect: boolean,
  ): { tiles: number; surfels: number; plan: TileDraw; first: TileState[] } {
    let tiles = 0, surfels = 0;
    const first: TileState[] = [];
    let plan: TileDraw = { count: 0, levelsDrawn: 1, minRadius: 0 };
    const program = this.program;
    if (!program) return { tiles, surfels, plan, first };
    for (const t of this.tiles) {
      if (!t.buffers || (!this.drawAllTiles && t.tile.z !== zoom)) continue;
      plan = drawPlan(t, displayZoom);
      const inferredPart = t.buffers.inferred;
      const matrix = Float32Array.from(multiplyMat4(options.defaultProjectionData.mainMatrix, t.model));
      const drawOptions: DrawOptions = {
        matrix,
        tileWidthMetres: t.widthMetres,
        ...(t.xy ? { xy: t.xy } : {}),
        ...(t.warp ? { warp: t.warp } : {}),
        count: plan.count,
        minRadius: plan.minRadius,
        extent: this.extent * scale,
        depthTest: this.depthTest,
        pass,
        falloff: this.softFalloff,
        core: this.coreScale / this.softScale,
        surfaceEps: this.surfaceEps,
        surfaceFalloff: this.surfaceFalloff,
        lowPass: this.lowPass,
        viewport: [gl.drawingBufferWidth, gl.drawingBufferHeight],
        shade: this.shade,
        vivid: this.vivid,
        jitter: this.jitter,
        hideMask: this.hideMask,
        classColor: this.classColor,
        ...(this.tiltColor ? { tiltColor: this.tiltColor } : {}),
      };
      drawSurfels(gl, program, t.buffers, drawOptions);
      if (inferredPart) {
        const { count: _count, ...rest } = drawOptions;
        drawSurfels(gl, program, inferredPart, { ...rest, provenance: this.provenanceColor });
      }
      if (collect) { tiles++; surfels += plan.count + (inferredPart?.count ?? 0); if (!t.drawn) first.push(t); }
    }
    return { tiles, surfels, plan, first };
  }

  /** E065: tell the viewer which tiles this frame drew for the first time. */
  private reportFirstDraw(first: readonly TileState[], now: number): void {
    for (const t of first) {
      t.drawn = true;
      try { this.onFirstDraw?.(t.tile, now); } catch (e) { console.error("onFirstDraw:", e); }
    }
  }

  /**
   * E067, the offscreen pass of the surface look: the visibility pass (nearest depth of every splat) and the attribute pass (weighted
   * color and weight of the splats within a tolerance of it) into the layer's own target. `render` normalizes the result into the
   * map's framebuffer, where the terrain's depth is, so nothing is composited here.
   */
  private surfacePrerender(gl: WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    this.surfaceFrame = undefined;
    if (!this.program || !this.map || !this.depthTest) return;
    this.applyPending(gl);
    this.applyPendingClasses(gl);
    if (this.tiles.length === 0) return;
    const targets = this.targets ??= new SurfaceTargets(gl);
    if (!targets.ensure(gl.drawingBufferWidth, gl.drawingBufferHeight)) return;
    const t0 = performance.now();
    const displayZoom = this.zoomOverride ?? this.map.getZoom();
    const zoom = selectZoom(this.tiles.map((t) => t.tile.z), displayZoom);
    targets.begin();
    const seen = this.drawTiles(gl, options, displayZoom, zoom, "visibility", 1, true);
    this.drawTiles(gl, options, displayZoom, zoom, "attribute", 1, false);
    targets.end();
    this.surfaceFrame = { zoom, ...seen, ms: performance.now() - t0 };
  }

  render(gl: WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    if (this.onGpuFrame && !this.frameTimer) this.frameTimer = new GpuFrameTimer(gl, (ms, n) => this.onGpuFrame?.(ms, n));
    this.frameTimer?.begin();
    this.frameSplats = 0;
    this.renderFrame(gl, options);
    this.frameTimer?.end();
    this.frameTimer?.commit(this.frameSplats);
  }

  private renderFrame(gl: WebGL2RenderingContext, options: CustomRenderMethodInput): void {
    if (!this.program || !this.map) return;
    this.applyPending(gl);
    this.applyPendingClasses(gl);
    const t0 = performance.now();
    const frame = this.surfaceFrame;
    this.surfaceFrame = undefined;
    if (frame && this.targets?.supported) {
      this.targets.composite(this.edl > 0 ? { strength: this.edl, main: options.defaultProjectionData.mainMatrix } : undefined);
      this.frameSplats = frame.surfels;
      this.lastDraw = { zoom: frame.zoom, tiles: frame.tiles, surfels: frame.surfels, levelsDrawn: frame.plan.levelsDrawn, minRadius: frame.plan.minRadius };
      const now = performance.now();
      this.lastRenderMs = frame.ms + (now - t0);
      this.reportFirstDraw(frame.first, now);
      return;
    }
    const displayZoom = this.zoomOverride ?? this.map.getZoom();
    if (this.tiles.length === 0) return;
    const zoom = selectZoom(this.tiles.map((t) => t.tile.z), displayZoom);
    const passes: Array<{ pass: "flat" | "core" | "soft" | "stochastic"; scale: number }> = this.look === "soft"
      ? [{ pass: "core", scale: this.coreScale }, { pass: "soft", scale: this.softScale }]
      : this.look === "stochastic" ? [{ pass: "stochastic", scale: this.softScale }]
      : [{ pass: "flat", scale: 1 }];
    let seen: ReturnType<SurfelLayer["drawTiles"]> | undefined;
    for (const [pi, { pass, scale }] of passes.entries()) {
      const r = this.drawTiles(gl, options, displayZoom, zoom, pass, scale, pi === 0);
      if (pi === 0) seen = r;
    }
    const plan = seen?.plan ?? { count: 0, levelsDrawn: 1, minRadius: 0 };
    this.frameSplats = seen?.surfels ?? 0;
    this.lastDraw = { zoom, tiles: seen?.tiles ?? 0, surfels: seen?.surfels ?? 0, levelsDrawn: plan.levelsDrawn, minRadius: plan.minRadius };
    const now = performance.now();
    this.lastRenderMs = now - t0;
    this.reportFirstDraw(seen?.first ?? [], now);
  }

  onRemove(_map: MapLibreMap, gl: WebGL2RenderingContext): void {
    this.frameTimer?.dispose();
    this.frameTimer = undefined;
    for (const t of this.tiles) {
      if (t.buffers) deleteSurfelBuffers(gl, t.buffers);
      t.buffers = undefined;
    }
    for (const b of this.retained.drain()) deleteSurfelBuffers(gl, b);
    this.targets?.dispose();
    this.targets = undefined;
    if (this.program) deleteSurfelProgram(gl, this.program);
    this.program = undefined;
    this.map = undefined;
  }

  /** Debug aid (`?dz=`): raise every tile by `metres`, to test data at high elevation. */
  setZOffset(metres: number): void {
    this.zOffset = metres;
    for (const t of this.tiles) {
      t.model = this.placement(t.tile).model;
      t.model[14] = metres * t.model[10]!; // z translation in Mercator units: s metres
    }
    this.map?.triggerRepaint();
  }

  /** Give a tile that is already in the layer its class codes (one byte per splat); the upload happens in the next frame. */
  setTileClasses(tile: TileAddress, codes: Uint8Array): void {
    this.pendingClasses.set(`${tile.z}/${tile.x}/${tile.y}`, { tile, codes });
    this.map?.triggerRepaint();
  }

  setHideClasses(codes: readonly number[]): void {
    this.hideMask = hideMaskOf(codes);
    this.map?.triggerRepaint();
  }

  setTiltColor(mode: "slope" | "aspect" | undefined): void {
    this.tiltColor = mode;
    this.map?.triggerRepaint();
  }

  setClassColor(on: boolean): void {
    this.classColor = on;
    this.map?.triggerRepaint();
  }

  /** E065: the viewer's word on the camera and loading (LoadState); stored, no look reads it yet. */
  setLoadState(state: LoadState): void {
    this.loadState = { moving: state.moving, settled: state.settled };
  }

  getLoadState(): LoadState {
    return { ...this.loadState };
  }

  /** E065: the held tiles the given tile covers, as last handed over; empty for a tile not in the set. */
  replacesOf(tile: TileAddress): readonly TileAddress[] {
    const t = this.tiles.find((x) => x.tile.z === tile.z && x.tile.x === tile.x && x.tile.y === tile.y);
    return t ? t.replaces : [];
  }

  setDepthTest(enabled: boolean): void {
    this.depthTest = enabled;
    this.map?.triggerRepaint();
  }
}
