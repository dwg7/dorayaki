/**
 * The inferred splats of a tile: a second Surfel Block in its own frame (tag 0xD3) with its provenance plane (tag 0xD2). They are
 * kept out of the observed block (tag 0xD0) so that a reader that does not know these frames skips them and never draws an
 * inferred splat as an observed one. A tile without them holds observed splats only. See documents/format.md.
 */
import { extractInferredBlocks, extractProvenancePlanes, wrapInferredBlock, wrapProvenancePlane } from "./mlt-frame.js";
import { encodeProvenancePlane, readProvenancePlane, PROVENANCE_OBSERVED, type ProvenancePlane } from "./provenance-plane.js";
import { encodeSurfelBlock, packedSurfelBlock, type Splat } from "./surfel-block.js";

export interface InferredPart {
  /** The inferred splats' Surfel Block, as stored. */
  block: Uint8Array;
  /** Their method codes, possibly still compressed; its count is the block's. */
  plane: ProvenancePlane;
}

/** The inferred part of a tile, or undefined when it has none. A block without its plane, or a plane of another count, throws. */
export function readInferredPart(tile: Uint8Array): InferredPart | undefined {
  const blocks = extractInferredBlocks(tile);
  const planes = extractProvenancePlanes(tile);
  if (blocks.length === 0 && planes.length === 0) return undefined;
  if (blocks.length !== 1 || planes.length !== 1) throw new Error(`expected one inferred block and one provenance plane, found ${blocks.length} and ${planes.length}`);
  const plane = readProvenancePlane(planes[0]!);
  const count = packedSurfelBlock(blocks[0]!).count;
  if (plane.count !== count) throw new Error(`provenance plane of ${plane.count} splats for a block of ${count}`);
  return { block: blocks[0]!, plane };
}

/** The two frames of a tile's inferred splats (none for no splats). `codes[i]` is splat i's method, never 0 (observed). */
export function inferredFrames(splats: readonly Splat[], codes: Uint8Array, gzip?: (bytes: Uint8Array) => Uint8Array): Uint8Array[] {
  if (splats.length !== codes.byteLength) throw new RangeError(`${codes.byteLength} method codes for ${splats.length} splats`);
  if (codes.includes(PROVENANCE_OBSERVED)) throw new RangeError("an inferred splat cannot carry the code of an observed one");
  if (splats.length === 0) return [];
  return [wrapInferredBlock(encodeSurfelBlock(splats)), wrapProvenancePlane(encodeProvenancePlane(codes, gzip))];
}
