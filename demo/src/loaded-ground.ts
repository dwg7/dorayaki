/**
 * MapLibre's `queryTerrainElevation` gives 0 where the DEM under a point has not loaded yet, not null, so a tour that opens far from
 * what it shows was planned on a ground of 0 m. This reads the terrain's state too (MapLibre 6's `getElevationAndDEMStateForLngLat`,
 * not part of its documented API; without it the map's own answer stands) and gives null while the DEM is on its way, the "unknown"
 * of D32. Where no DEM will come (outside the source, a failed tile) MapLibre draws 0 m, and so does this.
 */
import type { GroundMap } from "michiyuki";

interface TerrainState {
  getElevationAndDEMStateForLngLat?(lnglat: { lng: number; lat: number; wrap(): unknown }, tileZoom: number): { elevation: number; demState: string };
}
export interface TerrainMap extends GroundMap {
  terrain?: TerrainState | null;
  _camera?: { transform: { tileZoom: number } };
}

export function loadedGround(map: TerrainMap, lngLat: (lng: number, lat: number) => { lng: number; lat: number; wrap(): unknown }): GroundMap {
  return {
    getTerrain: () => map.getTerrain(),
    queryTerrainElevation: (p) => {
      const terrain = map.terrain, zoom = map._camera?.transform.tileZoom;
      if (!terrain?.getElevationAndDEMStateForLngLat || zoom === undefined) return map.queryTerrainElevation(p);
      const r = terrain.getElevationAndDEMStateForLngLat(lngLat(p.lng, p.lat), zoom);
      return r.demState === "loading" ? null : r.elevation;
    },
  };
}

/** A ground function that counts the reads that found no ground. */
export function countingGround(ground: (lng: number, lat: number) => number | null | undefined): { ground: (lng: number, lat: number) => number | null | undefined; unknown: () => number } {
  let n = 0;
  return {
    ground: (lng, lat) => {
      const g = ground(lng, lat);
      if (g === null || g === undefined) n++;
      return g;
    },
    unknown: () => n,
  };
}
