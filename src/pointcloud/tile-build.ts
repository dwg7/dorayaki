/**
 * The tile-local build (E022 step 2, documents/build.md): the points of one z17 tile in, the splats of that tile at z17 and
 * the pieces it contributes to z16 and z15 out.
 *
 * Points are given in the tile's own frame: metres east and south of its north-west corner (what `TileFramer.locate` returns), height up.
 * The voxel grid is the tile's: cells of tile width / 512 from the corner, so the cells of z16 and z15 are exactly 2 and 4 times larger
 * and nest, and with up to three merge levels (groups of 8) no merge group crosses the tile's edge. Everything a tile needs is in its own
 * points: no halo, no neighbour. The merge rule is the one of the former build:tileset (every zoom merged by the same rule; the sparse threshold
 * multiplied for each zoom below z17).
 *
 * No file, stream or DOM access: the caller feeds the points, and the splats come back as plain objects, so the same function can run in a
 * worker. Splats are positioned in the tile of their zoom (x, y in [0, 1) tile units; a z16 piece lies in one quarter of its tile).
 */
import { splatOfGaussian, type Gaussian, type PlacedSplat } from "../gaussian/to-surfels.js";
import { tileWidthMetres, type TileAddress } from "../tile-geometry.js";
import { adaptiveGaussians, type AdaptiveOptions } from "./adaptive.js";
import { keepLargest } from "./pyramid.js";
import { VoxelAccumulator } from "./voxel-accumulator.js";

/** Cells along a tile's edge at every zoom (BASE_CELLS of demo/src/tile-selection.ts). */
const CELLS = 512;
const TILE_ZOOM = 17;
/** Merge steps tried in order when a piece must fit a target (thickness x s, color tolerance x sqrt(s)). */
const MERGE_STEPS = [1, 2, 4, 8, 16, 32, 64] as const;

export interface TileBuildConfig {
  /** Zooms to build, each at most 17 (default 17, 16, 15). */
  zooms?: readonly number[];
  /** The merge rule; `sparseSupport` is the threshold at z17, multiplied by `sparseScale` for each zoom below. */
  adaptive: Omit<AdaptiveOptions, "sparseSupport"> & { sparseSupport?: number; sparseScale?: number };
  /**
   * Coarser zooms (E023; every default is 1, which builds as before): `cellScale` multiplies the voxel edge of every zoom below z17 (2: cells of 2 m at z16
   * and 4 m at z15 instead of 1 and 2 m; a power of two that leaves whole merge groups in the tile), `thicknessScale` and `colorScale` multiply the merge
   * thickness and color tolerance of every zoom below z17 by the same factor (not compounding per zoom: x4 per zoom left z15 with 2 % of its tile bytes, E024).
   */
  cellScale?: number;
  /** E025: multiplies the voxel edge at z17 itself (a power of two; default 1). Lower zooms keep their own `cellScale` on the z17 cell of scale 1. */
  finestCellScale?: number;
  thicknessScale?: number;
  colorScale?: number;
  /**
   * Size as the criterion (E024): splats a whole tile of a zoom below z17 may hold, by zoom (the same number for every zoom: `targetSplats: 50000`, or `{ 16: 45000, 15: 50000 }`).
   * The z17 tile's piece of a zoom may hold its area's share (the target divided by 4 for each zoom step down from z17, so the pieces of a tile add up to at most the target); a piece that
   * is over its share is merged harder, in steps (merge thickness x s, color tolerance x sqrt(s), s = 1, 2, 4, ... 64: the first that fits), so dense places are merged more than sparse
   * ones. The step taken is reported in `mergeScale`. Without it the fixed `thicknessScale` / `colorScale` apply.
   * z17 itself takes a target only from the per-zoom form (`{ 17: 150000 }`, E025); a single number applies below z17 only, as before.
   */
  targetSplats?: number | Readonly<Record<number, number>>;
  /**
   * E026: the largest merge step a target may take (one of 1, 2, 4, ... 64; default 64, as before). A piece that does not fit its share at this
   * step keeps the splats of this step and goes over its share (`overTarget`): the merge error stays within thickness x maxMergeScale.
   * E035: by zoom (`{ 17: 2 }`; a zoom not listed keeps 64), so forest canopy at z17 is not merged into blobs while the lower zooms keep their size.
   */
  maxMergeScale?: number | Readonly<Record<number, number>>;
  /**
   * E027: by zoom, drop the splats whose long axis (the 2-sigma diameter along the largest scale, 4 x its standard deviation) spans fewer than this
   * many pixels when the tile is shown at its own zoom (a pixel: the tile width / 512). `{ 16: 2, 15: 2, 14: 2, 13: 2 }` drops what is smaller
   * than one voxel at the lower zooms; a zoom not listed keeps every splat.
   */
  minLongAxisPx?: Readonly<Record<number, number>>;
  /**
   * D31, E040: by zoom, the most splats a z17 tile may hold whatever the merge: over it, the smallest splats (by area) go. For the z17 tile
   * only (a lower zoom's piece is a share of a tile made by many jobs). `{ 17: 166000 }` is about 2.0 MB.
   */
  maxTileSplats?: Readonly<Record<number, number>>;
  /** Class slots per voxel (0 = the points carry no class); the class is carried by `adaptive.opacityOf`. */
  classSlots?: number;
}

/** Feed the points: call `add` once per point. Color channels in 0..1; `slot` is the class slot (-1 or omitted for none). */
export type TilePointFeed = (add: (east: number, south: number, up: number, r: number, g: number, b: number, slot?: number) => void) => void;

export interface TilePiece {
  /** The tile the splats belong to (the z17 tile itself, or its ancestor at a lower zoom). */
  tile: TileAddress;
  /** Splats in tile units of `tile` (x east, y south, both in [0, 1)). */
  splats: PlacedSplat[];
  /** Merge level counts, as adaptiveGaussians reports them. */
  perLevel: number[];
  /** Points fed. */
  points: number;
  /** Voxels occupied before merging. */
  voxels: number;
  /** With `targetSplats`: the merge step (s) that was needed; 1 when none was, absent without a target. */
  mergeScale?: number;
  /** With `targetSplats` and `maxMergeScale`: true when the piece is over its share at the largest step allowed. */
  overTarget?: boolean;
  /** With `minLongAxisPx` for this zoom: the splats dropped as too small. */
  pruned?: number;
}

/** The splats of one z17 tile and its contributions to lower zooms, one piece per zoom, in the order of `config.zooms`. */
export function buildTilePieces(feed: TilePointFeed, tile: TileAddress, config: TileBuildConfig): TilePiece[] {
  if (tile.z !== TILE_ZOOM) throw new RangeError(`the tile build works on z${TILE_ZOOM} tiles, got z${tile.z}`);
  const zooms = config.zooms ?? [17, 16, 15];
  for (const z of zooms) if (!Number.isInteger(z) || z > TILE_ZOOM || z < 0) throw new RangeError(`zoom ${z} must be an integer from 0 to ${TILE_ZOOM}`);
  const { maxLevel } = config.adaptive;
  if (!Number.isInteger(maxLevel) || maxLevel < 0 || maxLevel > 3) {
    // 512 cells divided into groups of 2^maxLevel: the tile-edge guarantee holds for the finest zoom up to 2^9 cells, but the rule of the plan is 3.
    throw new RangeError("maxLevel must be an integer from 0 to 3");
  }
  const width = tileWidthMetres(tile);
  const cell = width / CELLS;
  const slots = config.classSlots ?? 0;
  // The tile's frame is east-north-up with north counted from the corner (y <= 0): the Gaussians come out east-north-up, as placement expects.
  const cellScale = config.cellScale ?? 1;
  if (!Number.isInteger(Math.log2(cellScale)) || cellScale < 1) throw new RangeError("cellScale must be a power of two (1, 2, 4, ...)");
  const finestCellScale = config.finestCellScale ?? 1;
  if (!Number.isInteger(Math.log2(finestCellScale)) || finestCellScale < 1) throw new RangeError("finestCellScale must be a power of two (1, 2, 4, ...)");
  const zoomCellScale = (z: number): number => (z < TILE_ZOOM ? cellScale : finestCellScale);
  for (const z of zooms) {
    // Voxels along a z17 tile's edge at this zoom: whole groups of 2^maxLevel, or a merge group would cross the tile's edge.
    const across = CELLS / (2 ** (TILE_ZOOM - z) * zoomCellScale(z));
    if (!Number.isInteger(across) || across % 2 ** maxLevel !== 0) throw new RangeError(`z${z}: ${across} voxels along a tile edge do not divide into groups of ${2 ** maxLevel}`);
  }
  const largest = MERGE_STEPS[MERGE_STEPS.length - 1]!;
  const ceilingOf = (z: number): number => (typeof config.maxMergeScale === "number" ? config.maxMergeScale : config.maxMergeScale?.[z] ?? largest);
  for (const z of zooms) if (!(MERGE_STEPS as readonly number[]).includes(ceilingOf(z))) throw new RangeError(`maxMergeScale must be one of ${MERGE_STEPS.join(", ")}`);
  const stepsOf = (z: number): number[] => MERGE_STEPS.filter((s) => s <= ceilingOf(z));
  const edgeOf = (z: number): number => cell * 2 ** (TILE_ZOOM - z) * zoomCellScale(z);
  const accs = zooms.map((z) => new VoxelAccumulator(edgeOf(z), 16, slots));
  feed((east, south, up, r, g, b, slot = -1) => { for (const a of accs) a.add(east, -south, up, r, g, b, slot); });

  return zooms.map((z, i) => {
    const acc = accs[i]!;
    const d = TILE_ZOOM - z;
    const sparse = (config.adaptive.sparseSupport ?? 0) * (config.adaptive.sparseScale ?? 1) ** d;
    const options = (extra: Partial<AdaptiveOptions> = {}): AdaptiveOptions => ({
      ...config.adaptive, sparseSupport: sparse,
      ...(config.thicknessScale !== undefined ? { thickness: config.adaptive.thickness * (d > 0 ? config.thicknessScale : 1) } : {}),
      ...(config.colorScale !== undefined ? { colorTolerance: config.adaptive.colorTolerance * (d > 0 ? config.colorScale : 1) } : {}),
      ...extra,
    });
    let mergeScale: number | undefined;
    let overTarget = false;
    let result: { gaussians: Gaussian[]; perLevel: number[] } = { gaussians: [], perLevel: new Array<number>(maxLevel + 1).fill(0) };
    if (acc.voxels > 0) {
      const tileTarget = typeof config.targetSplats === "number" ? config.targetSplats : config.targetSplats?.[z];
      if (tileTarget !== undefined && (d > 0 || typeof config.targetSplats !== "number")) {
        const share = Math.max(1, Math.floor(tileTarget / 4 ** d));
        const base = options();
        for (const s of stepsOf(z)) {
          mergeScale = s;
          result = adaptiveGaussians(acc, { ...base, thickness: base.thickness * s, colorTolerance: Math.min(1, base.colorTolerance * Math.sqrt(s)) });
          if (result.gaussians.length <= share) break;
        }
        overTarget = result.gaussians.length > share;
      } else {
        result = adaptiveGaussians(acc, options());
      }
    }
    const target: TileAddress = { z, x: tile.x >> d, y: tile.y >> d };
    const ox = tile.x - (target.x << d), oy = tile.y - (target.y << d);
    const scale = 2 ** d;
    const minPx = config.minLongAxisPx?.[z];
    // A pixel at this zoom: the zoom's tile width (the z17 width x 2^d) over 512.
    const minLong = minPx !== undefined ? (minPx * width * scale) / 512 : 0;
    const sized = minLong > 0 ? result.gaussians.filter((g) => 4 * Math.max(...g.scales) >= minLong) : result.gaussians;
    const cap = d === 0 ? config.maxTileSplats?.[z] : undefined;
    const kept = cap !== undefined && sized.length > cap ? keepLargestGaussians(sized, cap) : sized;
    const splats = kept.map((g) => splatOfGaussian(g, (ox + g.position[0] / width) / scale, (oy - g.position[1] / width) / scale));
    return { tile: target, splats, perLevel: result.perLevel, points: acc.points, voxels: acc.voxels, ...(mergeScale !== undefined ? { mergeScale } : {}), ...(overTarget ? { overTarget } : {}), ...(minPx !== undefined || cap !== undefined ? { pruned: result.gaussians.length - kept.length } : {}) };
  });
}

/** D31: the `max` largest Gaussians by area (the product of the two largest scales), in their order. */
function keepLargestGaussians(gs: readonly Gaussian[], max: number): Gaussian[] {
  return keepLargest(gs.map((g) => ({ sx: g.scales[0], sy: g.scales[1], sz: g.scales[2], g })), max).map((x) => x.g);
}
