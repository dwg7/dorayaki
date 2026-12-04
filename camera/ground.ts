/**
 * D32: the ground of the demo, one function for every consumer.
 *
 * The ground at a point is the height of MapLibre's terrain there when the map has terrain (`queryTerrainElevation`,
 * the DEM of the zoom shown, lowered by the demo's fixed 2 m). Where the map has no terrain it is 0 m: MapLibre draws
 * the basemap on that plane. Where the map has terrain but its tile under the point has not arrived, it is unknown
 * (null), and each consumer says what it does then: the tile selection measures at the view's centre height, the
 * camera clearance does not constrain, the shot player keeps the height it had.
 *
 * Consumers: the tile selection (E034, `View.groundAt`; its near-ground march, E039), the tour's fetch plan (E029), the
 * shot player and the frame renderer (look-at heights), the camera clearance. No consumer has a substitute of its own.
 * The splats are drawn `terrainLift` above it (terrain-lift.ts, E042); that offset is the renderer's, not the ground's.
 */
export type KnownGround = (lng: number, lat: number) => number | null;

/** The part of a MapLibre map the ground needs. */
export interface GroundMap {
  getTerrain(): unknown;
  queryTerrainElevation(lngLat: { lng: number; lat: number }): number | null | undefined;
}

/** The ground of `map`, read at each call (terrain added or removed later is followed). */
export function groundOf(map: GroundMap): KnownGround {
  return (lng, lat) => {
    if (!map.getTerrain()) return 0;
    const h = map.queryTerrainElevation({ lng, lat });
    return typeof h === "number" && Number.isFinite(h) ? h : null;
  };
}
