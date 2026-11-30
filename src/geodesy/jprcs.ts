/**
 * Japan Plane Rectangular Coordinate System (JGD2011, GRS80) to latitude and longitude: the Transverse Mercator inverse of
 * `transverse-mercator.ts` at a zone's origin with scale factor 0.9999 and no false origin.
 *
 * Coordinates follow the survey convention: `x` is northing and `y` is easting, in metres from the zone origin. (LAS files usually
 * store X = easting, Y = northing; swap when reading.)
 */
import { JPRCS_ORIGINS, zoneToLatLng } from "./transverse-mercator.js";

export { JPRCS_ORIGINS };

/** Plane rectangular (northing x, easting y, metres) in a zone -> { lat, lng } in degrees. */
export function jprcsToLatLng(zone: number, x: number, y: number): { lat: number; lng: number } {
  if (!JPRCS_ORIGINS[zone]) throw new RangeError(`unknown plane rectangular zone ${zone}`);
  return zoneToLatLng(zone, x, y);
}
