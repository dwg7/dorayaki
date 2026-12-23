/**
 * The catalog (`index.json`) and archive metadata of an EqualTiles bundle, as EqualTiles SPEC.md (v0.1 draft, sections 6 and 7) describes
 * them, https://github.com/kenjiyoshidahome2026-bit/equaltiles. What it adds: `kind: "surfels"` (the spec names `kind` for elevation and
 * raster bundles; this value is Dorayaki's experiment, not part of the spec), and `bounds` and `center` (what a viewer needs to pick tiles
 * without a catalog of tiles). `layers` and `extent` describe vector tiles and are left out: a Surfel Block has neither.
 */

/** Archive file of a face: `face{f}.pmtiles` (SPEC.md section 6). */
export function faceFileName(face: number): string {
  return `face${face}.pmtiles`;
}

export const SURFEL_ENCODING = "surfel-block-v6";

export interface CatalogFace { face: number; file: string; tiles: number; bytes: number }

export interface Catalog {
  made: string;
  attribution: string;
  source: string;
  format: "mlt";
  kind: "surfels";
  /** The payload version, so that a reader knows it before it fetches a tile. */
  encoding: typeof SURFEL_ENCODING;
  /** x, y of every tile are the face coordinates of SPEC.md section 3 (D37). Absent: below order 13 they are bent for the flat frame. */
  xy: "face";
  /** The latitude the tile boundaries are drawn on (SPEC.md section 7); absent means `geodetic` (see geo.ts). */
  lat: "authalic" | "geodetic";
  /** The ellipsoid of the authalic latitude (SPEC.md section 2); absent means WGS84. */
  ellipsoid: "WGS84" | "GRS80";
  /** The name Dorayaki used before the spec had `lat`; still written for viewers that read only this. */
  latitude?: "authalic";
  minOrder: number;
  maxOrder: number;
  bounds: [number, number, number, number];
  center: [number, number];
  faces: CatalogFace[];
  tiles: number;
  bytes: number;
}

export function makeCatalog(o: {
  made: Date; attribution: string; minOrder: number; maxOrder: number; latitude?: "geodetic" | "authalic";
  bounds: [number, number, number, number]; faces: CatalogFace[];
}): Catalog {
  return {
    made: o.made.toISOString(),
    source: o.attribution,
    attribution: o.attribution,
    format: "mlt",
    kind: "surfels",
    encoding: SURFEL_ENCODING,
    xy: "face",
    lat: o.latitude === "authalic" ? "authalic" : "geodetic",
    ellipsoid: "GRS80",
    ...(o.latitude === "authalic" ? { latitude: "authalic" as const } : {}),
    minOrder: o.minOrder,
    maxOrder: o.maxOrder,
    bounds: o.bounds,
    center: [(o.bounds[0] + o.bounds[2]) / 2, (o.bounds[1] + o.bounds[3]) / 2],
    faces: o.faces,
    tiles: o.faces.reduce((s, f) => s + f.tiles, 0),
    bytes: o.faces.reduce((s, f) => s + f.bytes, 0),
  };
}

/** The `healpix` section of an archive's metadata (SPEC.md section 6). In-tile y is face y, up, as for vector tiles. */
export function healpixMetadata(face: number, latitude: "geodetic" | "authalic" = "geodetic") {
  return { scheme: "healpix-face", face, z: "Norder", x: "ix", y: "iy", tileY: "up", xy: "face", ...(latitude === "authalic" ? { lat: latitude } : {}) };
}

/** The file a one-file bundle is written as (equat.ts). */
export const EQUAT_FILE = "bundle.equat";

/**
 * The metadata of an `.equat` bundle: the catalog's keys at the top level (EqualTiles Package SPEC.md section 5), without `faces` and
 * `bytes` (the faces are in the header's face mask and in the TileIDs) and without the old `latitude`, plus the `equaltiles` section.
 * `extent` is required there; 8192 is the grid of a Surfel Block's x and y.
 */
export function equatMetadata(name: string, catalog: Catalog) {
  const { faces: _faces, bytes: _bytes, latitude: _latitude, ...rest } = catalog;
  return { name, ...rest, equaltiles: { spec: "0.1", extent: 8192, tileY: "up" } };
}

/** What a viewer needs from a catalog: the archives by face, and the order range and bounds. Throws on anything else. */
export function readCatalog(json: unknown, where = "catalog"): {
  faces: Map<number, string>; minOrder: number; maxOrder: number;
  bounds: [number, number, number, number]; center?: [number, number] | undefined; attribution?: string | undefined; latitude?: string | undefined; faceCoordinates: boolean;
} {
  const m = json as Partial<Catalog> & { faces?: unknown };
  if (!m || typeof m !== "object" || !Array.isArray(m.faces) || typeof m.minOrder !== "number" || typeof m.maxOrder !== "number") {
    throw new Error(`${where}: not an EqualTiles catalog (faces as a list, minOrder, maxOrder)`);
  }
  if (!Array.isArray(m.bounds) || m.bounds.length !== 4) {
    throw new Error(`${where}: this viewer needs "bounds" in the catalog (an addition to SPEC.md: [west, south, east, north])`);
  }
  // `lat` is the spec's field; `latitude` is what Dorayaki's earlier catalogs have. Either ellipsoid reads the same (0.07 mm apart).
  const latitude: unknown = m.lat ?? m.latitude;
  if (latitude !== undefined && latitude !== "authalic" && latitude !== "geodetic") throw new Error(`${where}: unknown lat ${JSON.stringify(latitude)}`);
  if (m.encoding !== undefined && m.encoding !== SURFEL_ENCODING) throw new Error(`${where}: unknown encoding ${JSON.stringify(m.encoding)}`);
  if (m.xy !== undefined && m.xy !== "face") throw new Error(`${where}: unknown xy ${JSON.stringify(m.xy)}`);
  const faces = new Map<number, string>();
  for (const f of m.faces as CatalogFace[]) {
    if (typeof f?.face !== "number" || typeof f.file !== "string") throw new Error(`${where}: a face entry needs face and file`);
    faces.set(f.face, f.file);
  }
  return { faces, minOrder: m.minOrder, maxOrder: m.maxOrder, bounds: m.bounds, center: m.center, attribution: m.attribution, latitude, faceCoordinates: m.xy === "face" };
}
