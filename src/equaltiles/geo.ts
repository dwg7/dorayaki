/**
 * E079 (experiment): the latitude HEALPix is drawn on. EqualTiles' healpix.ts takes the geodetic latitude as the latitude of a sphere, so a tile is
 * equal in area only on that sphere (the bands of the ellipsoid are off by 0.06 % at 30 to 35 degrees north and -0.28 % at 45 to 50, WGS84).
 * With `authalic` the tile boundaries are drawn on the authalic latitude, the one in which areas of the ellipsoid are in proportion to sin(latitude):
 * every tile then has the same area on the ellipsoid. Inside a tile nothing changes: positions are still geodetic longitude and latitude (the
 * frame in frame.ts reads them from xyfToLonLat, which converts back), and a Surfel Block keeps its metres. The mode is the tileset's property: it
 * is written to the catalog (`lat`, `ellipsoid`) and the archive metadata, and a viewer sets it before it computes a tile address. EqualTiles SPEC.md defines the authalic latitude since 2026-12-20
 * and the builder uses it unless told otherwise; a catalog without the field is `geodetic`, what the earlier trials (Sasebo, NYC Midtown) were built with. healpix.ts stays as it was upstream; every use in this repository goes through here.
 */
import { lonLatToXYF as sphereLonLatToXYF, xyfToLonLat as sphereXyfToLonLat, type HpxXYF } from "./healpix.js";

export type LatitudeMode = "geodetic" | "authalic";

const D2R = Math.PI / 180, R2D = 180 / Math.PI;
/** GRS80, the ellipsoid of JGD2011, Dorayaki's choice of the two SPEC.md allows (D36). A catalog naming WGS84 reads the same: the two authalic latitudes are 0.07 mm apart. */
const F = 1 / 298.257222101, E2 = F * (2 - F), E = Math.sqrt(E2);
/** q(sin latitude): the area of the ellipsoid from the equator to the latitude is a² π q (a: the equatorial radius). */
const q = (s: number): number => (1 - E2) * (s / (1 - E2 * s * s) - Math.log((1 - E * s) / (1 + E * s)) / (2 * E));
const QP = q(1);

let mode: LatitudeMode = "geodetic";
export const latitudeMode = (): LatitudeMode => mode;
/** Set the mode of the tileset in hand; anything but `authalic` is `geodetic` (a catalog without the field). */
export function setLatitudeMode(m: string | undefined): void { mode = m === "authalic" ? "authalic" : "geodetic"; }

/** Geodetic latitude (degrees) -> authalic latitude (degrees). */
export function authalicLatitude(lat: number): number {
  const p = Math.max(-90, Math.min(90, lat));
  if (Math.abs(p) === 90) return p; // asin is ill-conditioned at the pole: within about 1e-6 degrees (10 cm) of it the value is rounded
  return Math.asin(Math.max(-1, Math.min(1, q(Math.sin(p * D2R)) / QP))) * R2D;
}

/** Authalic latitude (degrees) -> geodetic latitude (degrees): the series for a first value, then Newton's steps on q (exact to rounding). */
export function geodeticLatitude(beta: number): number {
  if (beta >= 90) return 90;
  if (beta <= -90) return -90;
  const b = beta * D2R, e4 = E2 * E2, e6 = e4 * E2, target = QP * Math.sin(b);
  let p = b + (E2 / 3 + (31 * e4) / 180 + (517 * e6) / 5040) * Math.sin(2 * b) + ((23 * e4) / 360 + (251 * e6) / 3780) * Math.sin(4 * b) + ((761 * e6) / 45360) * Math.sin(6 * b);
  for (let i = 0; i < 4; i++) {
    const s = Math.sin(p), c = Math.cos(p);
    if (c < 1e-9) break;
    p -= (q(s) - target) / ((2 * (1 - E2) * c) / ((1 - E2 * s * s) ** 2));
  }
  return p * R2D;
}

/** Longitude and geodetic latitude (degrees) -> a face and its coordinates, on the latitude of the current mode. */
export function lonLatToXYF(lon: number, lat: number, out?: HpxXYF): HpxXYF {
  return sphereLonLatToXYF(lon, mode === "authalic" ? authalicLatitude(lat) : lat, out);
}

/** A face and its coordinates -> [longitude, geodetic latitude] (degrees). */
export function xyfToLonLat(face: number, x: number, y: number, out: { [i: number]: number } = [0, 0]): { [i: number]: number } {
  sphereXyfToLonLat(face, x, y, out);
  if (mode === "authalic") out[1] = geodeticLatitude(out[1]!);
  return out;
}
