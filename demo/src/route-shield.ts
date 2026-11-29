/**
 * hfu (2026-11-30): the national route number in its sign's colors. bvmap's dark style draws it on a grey inverted triangle (its sprite
 * is the GSI sprite turned grey and inverted), which over the splats reads as just another grey shape. This fills the triangle with the
 * road-sign blue, in the demo only (the style is bvmap's). The number on it is already white with a dark halo (the demo's labels).
 */

/** The sprite image of the national route shield in bvmap's styles. */
export const ROUTE_SHIELD = "国道番号-20";
/** `rgba` (straight alpha) with every pixel's color set to `hex` and its alpha kept: the shape and its soft edge stay. */
export function fillKeepingAlpha(rgba: Uint8Array | Uint8ClampedArray, hex: string): Uint8Array {
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = rgba[i + 3]!;
  }
  return out;
}

/** The part of a MapLibre map this needs. */
export interface ShieldMap {
  getImage(id: string): { data: { width: number; height: number; data: Uint8Array | Uint8ClampedArray } } | undefined | null;
  updateImage(id: string, image: { width: number; height: number; data: Uint8Array }): unknown;
}

/** Fill the shield with `hex`; false when the style has no such image. */
export function recolorRouteShield(map: ShieldMap, hex: string): boolean {
  const image = map.getImage(ROUTE_SHIELD);
  if (!image?.data) return false;
  const { width, height, data } = image.data;
  map.updateImage(ROUTE_SHIELD, { width, height, data: fillKeepingAlpha(data, hex) });
  return true;
}
