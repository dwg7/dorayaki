/**
 * Provenance plane (experimental, version 1): one byte per splat of a Surfel Block, saying whether the splat was observed (0) or
 * inferred, and by which method (1 and up). Same header as the class plane (src/class-plane.ts), magic "DPRV". See
 * documents/format.md.
 *
 *     offset 0   4   magic "DPRV"
 *     offset 4   1   version (1)
 *     offset 5   1   compression: 0 none, 1 gzip
 *     offset 6   2   reserved, zero
 *     offset 8   4   count: number of splats (must equal the count of the block it describes)
 *     offset 12  ... payload: `count` method codes, one byte each, in the block's stored order; with compression 1, the gzip of them
 *
 * Whether a splat was inferred is independent of its class, so this is not a class code. No Node or DOM dependency: compression is
 * passed in.
 */

export const PROVENANCE_PLANE_MAGIC = Uint8Array.of(0x44, 0x50, 0x52, 0x56); // "DPRV"
export const PROVENANCE_PLANE_VERSION = 1;
export const PROVENANCE_PLANE_HEADER_BYTES = 12;
export const PROVENANCE_COMPRESSION_NONE = 0;
export const PROVENANCE_COMPRESSION_GZIP = 1;
/** Method codes are below this; the rest are reserved and rejected. */
export const PROVENANCE_CODE_LIMIT = 128;

export const PROVENANCE_OBSERVED = 0;
/** A wall built from the roof outline, in a placeholder color (E083). */
export const PROVENANCE_WALL_FLAT = 1;
/** A wall built from the roof outline, colored from the observed points nearby (E084). */
export const PROVENANCE_WALL_NEAR_COLOR = 2;

export type ProvenancePlaneErrorCode =
  | "TRUNCATED_HEADER"
  | "BAD_MAGIC"
  | "UNSUPPORTED_VERSION"
  | "BAD_COMPRESSION"
  | "INVALID_CODE"
  | "LENGTH_MISMATCH";

export class ProvenancePlaneError extends Error {
  readonly code: ProvenancePlaneErrorCode;

  constructor(code: ProvenancePlaneErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = "ProvenancePlaneError";
    this.code = code;
  }
}

export interface ProvenancePlane {
  count: number;
  compression: number;
  payload: Uint8Array;
}

function checkCodes(codes: Uint8Array): void {
  for (let i = 0; i < codes.length; i++) {
    if (codes[i]! >= PROVENANCE_CODE_LIMIT) throw new ProvenancePlaneError("INVALID_CODE", `method code ${codes[i]} at index ${i} is not below ${PROVENANCE_CODE_LIMIT}`);
  }
}

export function encodeProvenancePlane(codes: Uint8Array, gzip?: (bytes: Uint8Array) => Uint8Array): Uint8Array {
  checkCodes(codes);
  const payload = gzip ? gzip(codes) : codes;
  const out = new Uint8Array(PROVENANCE_PLANE_HEADER_BYTES + payload.byteLength);
  const view = new DataView(out.buffer);
  out.set(PROVENANCE_PLANE_MAGIC, 0);
  view.setUint8(4, PROVENANCE_PLANE_VERSION);
  view.setUint8(5, gzip ? PROVENANCE_COMPRESSION_GZIP : PROVENANCE_COMPRESSION_NONE);
  view.setUint32(8, codes.byteLength, true);
  out.set(payload, PROVENANCE_PLANE_HEADER_BYTES);
  return out;
}

/** Validate the header; for an uncompressed plane also the payload length. Never reads outside `body`. */
export function readProvenancePlane(body: Uint8Array): ProvenancePlane {
  if (body.byteLength < PROVENANCE_PLANE_HEADER_BYTES) {
    throw new ProvenancePlaneError("TRUNCATED_HEADER", `need ${PROVENANCE_PLANE_HEADER_BYTES} header bytes, got ${body.byteLength}`);
  }
  for (let i = 0; i < PROVENANCE_PLANE_MAGIC.length; i++) {
    if (body[i] !== PROVENANCE_PLANE_MAGIC[i]) throw new ProvenancePlaneError("BAD_MAGIC", "magic is not \"DPRV\"");
  }
  const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const version = view.getUint8(4);
  if (version !== PROVENANCE_PLANE_VERSION) throw new ProvenancePlaneError("UNSUPPORTED_VERSION", `version ${version}, expected ${PROVENANCE_PLANE_VERSION}`);
  const compression = view.getUint8(5);
  if (compression !== PROVENANCE_COMPRESSION_NONE && compression !== PROVENANCE_COMPRESSION_GZIP) {
    throw new ProvenancePlaneError("BAD_COMPRESSION", `compression ${compression} is neither 0 nor 1`);
  }
  const count = view.getUint32(8, true);
  const payload = body.subarray(PROVENANCE_PLANE_HEADER_BYTES);
  if (compression === PROVENANCE_COMPRESSION_NONE && payload.byteLength !== count) {
    throw new ProvenancePlaneError("LENGTH_MISMATCH", `count ${count} needs ${count} payload bytes, got ${payload.byteLength}`);
  }
  return { count, compression, payload };
}

/** The method codes of a plane. `inflate` must not produce more than `maxLength` bytes; it is not called for an uncompressed plane. */
export async function decodeProvenancePlane(
  plane: ProvenancePlane, inflate?: (payload: Uint8Array, maxLength: number) => Uint8Array | Promise<Uint8Array>,
): Promise<Uint8Array> {
  let codes: Uint8Array;
  if (plane.compression === PROVENANCE_COMPRESSION_GZIP) {
    if (!inflate) throw new ProvenancePlaneError("BAD_COMPRESSION", "the plane is compressed and no inflate function was given");
    codes = await inflate(plane.payload, plane.count);
  } else {
    codes = plane.payload;
  }
  if (codes.byteLength !== plane.count) throw new ProvenancePlaneError("LENGTH_MISMATCH", `count ${plane.count}, decompressed ${codes.byteLength} bytes`);
  checkCodes(codes);
  return codes;
}
