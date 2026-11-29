/**
 * How far to raise the splats, in metres, at a map zoom and latitude, so that MapLibre's terrain does not cover them.
 *
 * MapLibre builds the terrain at map zoom Z from DEM tiles of zoom floor(Z) - 1 (512 px tiles; the terrain's deltaZoom
 * of 1), so at low zoom the terrain is a smoothed version of the ground and lies above it in places, hiding the splats
 * there (white holes in the data). E042 measured, over Nagasaki (5,831 land samples in 300 z17 tiles) and Kawazu (1,800
 * in 30), how far the terrain of each zoom band lies above the data's ground (the lowest splat of a 2 m cell). In metres
 * the need roughly doubles each zoom down; in pixels of the band's lowest zoom it is nearly constant: the 99.9th
 * percentile is 0.25 to 0.61 px in every band from zoom 8 to 13 in both regions (EXPERIMENTS.md E042). One rule in
 * pixels serves both regions: `LIFT_PX` pixels of the current zoom, which is 0.6 px of the band's lowest zoom at its
 * top (where the need is largest relative to the current pixel) and is continuous in the zoom (no step at integer
 * zooms, no cap, no cut-off at zoom 15). The splats hover over the basemap by `LIFT_PX` pixels at the view's centre.
 *
 * Replaces the first guess of NOTES.md 2026-11-16 (9 m per zoom below 15, capped at 40 m; 22.5 m, about 2 px, at 12.5).
 * Known limit: with pitch, MapLibre draws the far terrain from coarser DEM tiles than the centre's, and this lift is one
 * value for the whole view (EXPERIMENTS.md E042, open).
 */
export const LIFT_PX = 1.2;

const EARTH_CIRCUMFERENCE = 40075016.686;
const TILE_SIZE = 512;

/** Metres per pixel of a 512 px tile pyramid at `zoom` and latitude `lat` (degrees). */
export function metresPerPixel(zoom: number, lat: number): number {
  return (EARTH_CIRCUMFERENCE * Math.cos((lat * Math.PI) / 180)) / (TILE_SIZE * 2 ** zoom);
}

export function terrainLift(zoom: number, lat: number, px: number = LIFT_PX): number {
  if (!Number.isFinite(zoom) || !Number.isFinite(lat) || !(px > 0)) return 0;
  return px * metresPerPixel(zoom, lat);
}
