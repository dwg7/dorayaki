/**
 * E054: the ledger of places, the one list of the tilesets the demo knows. The viewer (main.ts) takes its tileset switch, defaults,
 * start views, tours and the text of its "this view" panel from here, and the site build (scripts/build-site.ts) its entry page and
 * which tilesets the site lists. A place is on the site only when `published` is true, which needs a confirmed public address and its
 * credit; the others are for the dev page. Pure data (no DOM), so the build and the tests read it too.
 */
export type PlaceGroup = "japan" | "world";

export interface Place {
  /** `?fixture=`: shared addresses depend on it, so an id never changes once published. */
  id: string;
  title: string;
  group: PlaceGroup;
  /** Listed on the site (entry card and the viewer's switch). */
  published: boolean;
  /** The published address: a TileJSON, or a PMTiles archive (E052). New archive under the same name: a new `?v=`. */
  url?: string;
  /** The dev page's address where it differs (a local build under demo/tiles/). */
  dev?: string;
  /** One line for the card and the viewer's panel: what one is looking at. */
  summary: string;
  /** The credit, as HTML written here (shown on the card and in the panel, and on the map where the source carries none). */
  attribution: string;
  /** Something a viewer must know about the picture (for example colors that are not photographed). */
  note?: string;
  /** Where it opens when the address has no camera (`#map=`); else the tileset's center, close in. */
  startView?: { center: [number, number]; zoom: number; bearing: number; pitch: number };
  /** A camera tour offered with a Play button: a bare name is demo/shots/<name>.json; a full URL is a version-pinned script hosted elsewhere (michiyuki-tours). */
  tour?: string;
  /** The words of the entry card's link to the tour (default "Play the camera tour"). */
  tourLabel?: string;
  /** The tour's length in seconds, rounded; the card adds it to the label. A script in demo/shots is checked against it (test/places.test.ts). */
  tourSeconds?: number;
  /** Further tours of the place: more links on its card. The viewer's Play button stays with \`tour\`. */
  moreTours?: ReadonlyArray<{ tour: string; label: string; seconds: number }>;
  /** The entry page shows this one as a link on that place's card instead of a card of its own (`variantLabel`: the link's words). */
  variantOf?: string;
  variantLabel?: string;
  /** An early sample: listed with the synthetic data, not with the places. */
  early?: boolean;
  /** The card's short credit; the full `attribution` is in the page's list of data sources. */
  source?: string;
  /** Defaults of the viewer's query flags; the address overrides them. */
  flags?: Readonly<Record<string, string>>;
}

/** Terrain, the splat scale that closes gaps (documents/build.md), and tiles of several zooms by distance under a budget (E015, E024). */
const AREA = { terrain: "1", extent: "1.3", mixed: "1" } as const;

const SHIZUOKA = "Point cloud: Shizuoka Prefecture, VIRTUAL SHIZUOKA (CC BY), processed into Gaussian splat tiles by Dorayaki";
const OPEN_NAGASAKI = "Point cloud: Nagasaki Prefecture, Open Nagasaki (CC BY 4.0), processed into Gaussian splat tiles by Dorayaki";
const link = (href: string, text: string): string => `<a href="${href}">${text}</a>`;
/** scripts/world/tokyo/build.sh writes the same credit into the archive. The license is CC BY (the dataset page, checked by hand on 2026-12-06). */
const TOKYO = `Point cloud: Tokyo Metropolitan Government, 東京都デジタルツイン実現プロジェクト 区部点群データ (2024, ${link("https://www.geospatial.jp/ckan/dataset/tokyopc-23ku-2024", "G空間情報センター")}, ` +
  `${link("http://www.opendefinition.org/licenses/cc-by/", "CC BY")}), processed into Gaussian splat tiles by ${link("https://github.com/dwg7/dorayaki", "Dorayaki")}`;
/** documents/world.md, "Attribution to display" (2026-12-04), the same text as in the upload copy's metadata. */
const ROTTERDAM = `Sources: ${link("https://www.ahn.nl/", "AHN5")}, Het Waterschapshuis · colors from ${link("https://www.beeldmateriaal.nl/", "Beeldmateriaal Nederland")} aerial photos · ` +
  `colored point cloud by ${link("https://geotiles.citg.tudelft.nl/", "GeoTiles")} (${link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")}) · cropped, reprojected and converted to Gaussian splat tiles by ` +
  `${link("https://github.com/dwg7/dorayaki", "Dorayaki")}, an experiment, whose own contribution is ${link("https://creativecommons.org/publicdomain/zero/1.0/", "CC0 1.0")}`;

/** documents/world.md, "Publishing Hong Kong" (2026-12-04), the same text as in the upload copies' metadata. */
const HONG_KONG = `Source: 2020 airborne LiDAR data (points) and its digital terrain model (terrain), <a href="https://sdportal.cedd.gov.hk/">CEDD Spatial Data Portal</a>, Civil Engineering and Development Department, Government of the Hong Kong Special Administrative Region. The Government owns the intellectual property rights in the data and in all copies (<a href="https://sdportal.cedd.gov.hk/templates/terms-and-conditions-of-use/tcu_en.html">terms</a>) · reprojected, colored by class and converted to Gaussian splat and terrain tiles by <a href="https://github.com/dwg7/dorayaki">Dorayaki</a>, an experiment, whose own contribution is <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>; that does not extend to the Government's rights. The Government's data may not be re-sold (<a href="https://data.gov.hk/en/faq">DATA.GOV.HK FAQ</a>, Q4)`;

/** documents/world.md, "Publishing Bern" (2026-12-06), the same text as in the upload copies' metadata. */
const BERN = 'Source: <a href="https://www.swisstopo.admin.ch/">©swisstopo</a> (swissSURFACE3D 2023 lidar, SWISSIMAGE 2024 orthophoto; <a href="https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices">terms</a>) · colored from the orthophoto, reprojected and converted to Gaussian splat and terrain tiles by <a href="https://github.com/dwg7/dorayaki">Dorayaki</a>, an experiment, whose own contribution is <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>';

/** documents/world.md, "Publishing New York" (2026-12-15), the same sources as in the upload copies' metadata. */
const NEW_YORK = `Points: 2017 NYC Topobathymetric LiDAR, City of New York (${link("https://opendata.cityofnewyork.us/", "NYC Open Data")}) · colors: ${link("https://gis.ny.gov/orthoimagery", "New York State Orthoimagery Program")}, spring 2018 (NYS ITS Geospatial Services); ` +
  `aerial imagery of the City of New York, ${link("https://creativecommons.org/licenses/by/4.0/", "CC BY 4.0")} per ${link("https://github.com/CityOfNewYork/nyc-geo-metadata/blob/main/Metadata/Metadata_AerialImagery.md", "its metadata")} · ` +
  `colored, reprojected and converted to Gaussian splat and terrain tiles by ${link("https://github.com/dwg7/dorayaki", "Dorayaki")}, an experiment, whose own contribution is ${link("https://creativecommons.org/publicdomain/zero/1.0/", "CC0 1.0")}`;

export const PLACES: readonly Place[] = [
  {
    id: "nagasaki", title: "Nagasaki", group: "japan", published: true,
    source: "Nagasaki Prefecture (CC BY 4.0)",
    url: "https://stars.optgeo.org/dorayaki-nagasaki?v=20261217a",
    summary: "The whole of Nagasaki Prefecture: harbours, islands, towns and volcanoes, colors matched across surveys.",
    attribution: OPEN_NAGASAKI,
    startView: { center: [129.722, 33.152], zoom: 14.25, bearing: 20, pitch: 60 }, // Sasebo harbour from the south, the town and its names behind
    // The thirteen-shipyards tour (michiyuki's examples/nagasaki-shipyards, 977 s): Fukahori to Sasebo.
    // The script itself is a release of dwg7/michiyuki-tours, shared with michiyuki's demo: the same URL plays in both.
    // The older hand-written Sasebo and Oshima tour (E036, E037) still plays with `?shots=shipyards`.
    tour: "https://dwg7.unopengis.org/michiyuki-tours/tours/nagasaki-shipyards/2026-12-12.1/shots.json", tourLabel: "Play the tour: Nagasaki shipyards, Fukahori to Sasebo", tourSeconds: 977,
    // A second tour (michiyuki's examples/unzen): from the Ariake Sea along the Mizunashi river to Heisei-shinzan and Unzen Onsen.
    // A release of dwg7/michiyuki-tours; demo/plans/unzen.json is the plan it was compiled from (`?shots=unzen`).
    // A third (demo/plans/nagasaki-all.json, `?shots=nagasaki-all`): the whole prefecture, eleven places with a caption each, from far above; it needs the full tileset (?v=20261217a).
    moreTours: [
      { tour: "https://dwg7.unopengis.org/michiyuki-tours/tours/unzen/2026-12-17.1/shots.json", label: "Play the tour: Unzen, from the sea to Heisei-shinzan", seconds: 368 },
      { tour: "https://dwg7.unopengis.org/michiyuki-tours/tours/nagasaki-all/2026-12-19.1/shots.json", label: "Play the tour: All of Nagasaki, eleven places from far above", seconds: 1087 },
    ],
    flags: AREA,
  },
  {
    id: "sasebo", title: "Sasebo", group: "japan", published: true,
    tourLabel: "Play the tour: Sasebo harbour",
    variantOf: "nagasaki", variantLabel: "Sasebo only",
    url: "https://stars.optgeo.org/dorayaki-sasebo?v=20261128a", dev: "tiles/sasebo-32q/tilejson.json",
    summary: "Central Sasebo: harbour, shipyard and the town up the hills.",
    attribution: OPEN_NAGASAKI, tour: "sasebo", flags: AREA,
  },
  {
    id: "kawazu", title: "Kawazu loop bridge", group: "japan", published: true,
    source: "Shizuoka Prefecture (CC BY)",
    url: "https://stars.optgeo.org/dorayaki-kawazu?v=20261122a",
    summary: "A spiral road bridge and the valley below it, in Shizuoka.",
    attribution: SHIZUOKA, flags: { terrain: "1", extent: "1.3" },
    startView: { center: [138.939205, 34.791724], zoom: 16.53, bearing: 130, pitch: 65 }, // the bridge from the northwest, as the tour opens
    // The road-level tour (michiyuki's examples/kawazu-loop, 389 s): down Route 414's double loop at a driver's height.
    // The script itself is a release of dwg7/michiyuki-tours, shared with michiyuki's demo: the same URL plays in both.
    tour: "https://dwg7.unopengis.org/michiyuki-tours/tours/kawazu-loop/2026-12-09.1/shots.json", tourLabel: "Play the tour: Kawazu loop bridge at road level", tourSeconds: 389,
  },
  {
    id: "numazu", title: "Numazu", group: "japan", published: true,
    early: true,
    url: "https://stars.optgeo.org/dorayaki-numazu?v=20261127a", dev: "tiles/numazu/tilejson.json",
    summary: "A small first sample of a real point cloud, a few dozen meters across.",
    attribution: SHIZUOKA,
    startView: { center: [138.81596, 35.1343], zoom: 19.3, bearing: 0, pitch: 55 }, // the whole sample in view
  },
  {
    id: "ahn-37hn1", title: "Rotterdam", group: "world", published: true,
    source: "AHN5, Beeldmateriaal Nederland, GeoTiles (CC BY 4.0)",
    // Source Cooperative, read straight from the archive with range requests (E052); the dev page keeps the local build.
    url: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-ahn-37hn1.pmtiles", dev: "tiles/ahn-37hn1/tilejson.json",
    summary: "One AHN5 map sheet of Rotterdam, colored from aerial photos.",
    attribution: ROTTERDAM, flags: AREA,
  },
  {
    id: "hk-central", title: "Hong Kong Central", group: "world", published: true,
    source: "CEDD, Government of the Hong Kong SAR",
    // Source Cooperative, read straight from the archives (E052); the dev page keeps the local build.
    url: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-hk-central.pmtiles", dev: "tiles/hk-central/tilejson.json",
    // The summary and the note are documents/world.md's note to publish with it.
    summary: "One map sheet of Central, colored by point class.",
    attribution: HONG_KONG, // to be shown on every copy (documents/world.md)
    startView: { center: [114.1562, 22.2873], zoom: 16, bearing: -30, pitch: 60 }, // the whole sheet with Two IFC standing
    note: "The colors are placeholders by point class (ground, vegetation, buildings and unclassified), not photographs. Outside this sheet there is no data: " +
      "the terrain is drawn flat at 0 m, so the hills and city around it are missing; under buildings the ground is interpolated. Heights are shifted to " +
      "approximately mean sea level. Not for surveying, planning or navigation.",
    // E048: stars' DEM has nothing deeper than z7 here; the terrain is CEDD's 2020 DTM of the sheet (its own archive, the same credit).
    // On the dev page `?dem=tiles/hk-central-dem/{z}/{x}/{y}.png` takes the ground model made from the LiDAR's ground class.
    flags: { ...AREA, dem: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-hk-central-dtm.pmtiles" },
  },
  {
    id: "bern", title: "Bern", group: "world", published: true,
    source: "©swisstopo",
    // Source Cooperative, read straight from the archives (E052); the dev page keeps the local build (E062).
    url: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-bern-2600-1199.pmtiles", dev: "tiles/bern-photo/tilejson.json",
    // The summary and the note are documents/world.md's note to publish with it.
    summary: "One square kilometer of Bern, colored from an aerial photograph.",
    attribution: BERN,
    startView: { center: [7.4474, 46.9452], zoom: 16.2, bearing: 30, pitch: 60 }, // the Kirchenfeld bridge over the Aare
    note: "The colors come from an aerial photograph taken a year after the laser scan; what lies under bridges, tree crowns and eaves carries the " +
      "color of what is above it; walls are thinly sampled and speckled; the river is mostly without data. Outside this sheet there is no data: " +
      "the ground is drawn flat at 530 m. Not for surveying or navigation.",
    flags: { ...AREA, dem: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-bern-2600-1199-dtm.pmtiles" },
  },
  {
    id: "nyc-midtown", title: "New York Midtown", group: "world", published: true,
    source: "City of New York, New York State (CC BY 4.0)",
    // Source Cooperative, read straight from the archives (E052); the dev page keeps the local build.
    url: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-nyc-midtown.pmtiles", dev: "tiles/nyc-midtown-un/tilejson.json",
    summary: "Midtown East, Manhattan, out to the United Nations headquarters.",
    attribution: NEW_YORK,
    startView: { center: [-73.9755, 40.749], zoom: 15.6, bearing: 29, pitch: 62 },
    // The road-level tour (michiyuki's examples/nyc-1st-avenue, 221 s): north up 1st Avenue at 3 m over the road, past the United Nations.
    // The script is a release of dwg7/michiyuki-tours: the same URL plays in michiyuki's demo.
    tour: "https://dwg7.unopengis.org/michiyuki-tours/tours/nyc-1st-avenue/2026-12-15.1/shots.json", tourLabel: "Play the tour: 1st Avenue at a driver's height", tourSeconds: 221,
    note: "The colors come from aerial photographs taken a year after the laser scan; walls are thinly sampled and speckled. " +
      "Outside these nine tiles there is no data. Not for surveying or navigation.",
    flags: { ...AREA, fixtures: "0", dem: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-nyc-midtown-dtm.pmtiles" },
  },
  // Published from a host of the author's own (documents/datasets.md); the dev page keeps the local build.
  {
    id: "ueno-akiba", title: "Ueno to Akihabara", group: "japan", published: true,
    source: "Tokyo Metropolitan Government (CC BY)",
    url: "https://z.yuiseki.net/static/dorayaki/dorayaki-ueno-akiba.pmtiles?v=20261206c", dev: "tiles/ueno-akiba/tilejson.json",
    summary: "From the trees of Ueno park to the towers of Akihabara, along the JR lines.",
    attribution: TOKYO,
    startView: { center: [139.7755, 35.7020], zoom: 15.9, bearing: 10, pitch: 65 }, // from south of Akihabara, looking north up the tracks to Ueno
    // The radio department tour (michiyuki's examples/radio-department, 95 s): the card's link opens the viewer and plays it. `?shots=yamanote-akiba` is the other.
    tour: "radio-department", tourLabel: "Play the movie: Radio Department", tourSeconds: 95,
    flags: AREA,
  },
  // Local builds and test addresses (the dev page only).
  ...([
    ["sasebo-stars", "https://stars.optgeo.org/dorayaki-sasebo?v=20261128a"],
    ["sasebo-168", "tiles/sasebo-168/tilejson.json"],
    ["sasebo2", "tiles/sasebo2/tilejson.json"],
    ["sasebo2-hpx", "tiles/sasebo2-hpx/index.json"],
    ["eq8-geodetic-hpx", "tiles/eq8-geodetic-hpx/index.json"], // E079: eight Sasebo sheets, EqualTiles with the geodetic latitude (as the earlier trials)
    ["eq8-authalic-hpx", "tiles/eq8-authalic-hpx/index.json"], // E079: the same, tile boundaries on the authalic latitude
    ["eq8-equat", "tiles/eq8-equat/bundle.equat"], // E088: eight Sasebo sheets in one .equat file
    ["nagasaki-local", "tiles/nagasaki-local/tilejson.json"], // a local build of the prefecture tileset (D30 test: z6 to z17)
    ["ahn-rotterdam", "tiles/ahn-rotterdam/tilejson.json"], // E047: one AHN5 sub-tile (GeoTiles 37HN1_09)
    ["ahn-37hn1-pmtiles", "tiles/dorayaki-ahn-37hn1.pmtiles"], // E052: the local builds read straight from their archives
    ["nagasaki-source-coop", "https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-nagasaki-full.pmtiles"], // 2026-12-18: the same archive as the stars one, read by range requests (documents/datasets.md, the whole prefecture)
    ["pmtiles-local", "http://127.0.0.1:8090/archive.pmtiles"], // `npm run serve:throttled`: whatever archive it serves
  ] as const).map(([id, dev]): Place => ({ id, title: id, group: dev.includes("ahn") ? "world" : "japan", published: false, dev, summary: "A local or test build.", attribution: "", flags: AREA, ...(id.startsWith("sasebo") && !id.startsWith("sasebo2") ? { tour: "sasebo" } : {}) })),
  {
    id: "hk-central-pmtiles", title: "hk-central-pmtiles", group: "world", published: false, dev: "tiles/dorayaki-hk-central.pmtiles",
    summary: "A local or test build.", attribution: "", note: "Colors are placeholders by point class, not photographed.",
    flags: { ...AREA, dem: "tiles/dorayaki-hk-central-dtm.pmtiles" },
  },
  {
    id: "nyc-midtown-equaltiles", title: "New York Midtown (EqualTiles)", group: "world", published: true,
    variantOf: "nyc-midtown", variantLabel: "the same tiles on EqualTiles",
    // E070, E089: the same nine tiles on EqualTiles (equal-area HEALPix tiles) with the boundaries on the authalic latitude, in one .equat file read with range requests.
    url: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/nyc-midtown-equat-2026-12-23/nyc-midtown.equat", dev: "tiles/nyc-midtown-un-hpx/index.json",
    summary: "The same nine Midtown tiles as above, carried on EqualTiles (equal-area HEALPix tiles, orders 9 to 15) instead of Web Mercator tiles: an experiment.",
    attribution: NEW_YORK,
    startView: { center: [-73.9755, 40.749], zoom: 15.6, bearing: 29, pitch: 62 },
    // The same tour as New York Midtown (the script is a release of dwg7/michiyuki-tours), for comparing the two tilings.
    tour: "https://dwg7.unopengis.org/michiyuki-tours/tours/nyc-1st-avenue/2026-12-15.1/shots.json", tourLabel: "Play the tour: 1st Avenue at a driver's height", tourSeconds: 221,
    note: "Same data and colors as New York Midtown; below about zoom 11 nothing is added. Not for surveying or navigation.",
    flags: { ...AREA, fixtures: "0", dem: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-nyc-midtown-dtm.pmtiles" },
  },
  {
    id: "sasebo-equaltiles", title: "Sasebo (EqualTiles)", group: "japan", published: true,
    variantOf: "nagasaki", variantLabel: "Sasebo on EqualTiles",
    // E088, E089: eight sheets on EqualTiles with the boundaries on the authalic latitude, in one .equat file read with range requests.
    url: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/sasebo8-equat-2026-12-23/sasebo8.equat", dev: "tiles/eq8-equat/bundle.equat",
    summary: "Eight survey sheets of central Sasebo on EqualTiles (equal-area HEALPix tiles), in a single file: an experiment.",
    attribution: OPEN_NAGASAKI,
    startView: { center: [129.7359, 33.179], zoom: 14.6, bearing: 0, pitch: 55 }, // the middle of the eight sheets
    note: "EqualTiles is a draft: a viewer that reads the tiles on the geodetic latitude places them up to about 14 km off. Not for surveying or navigation.",
    flags: AREA,
  },
  {
    id: "nagasaki-equaltiles-a", title: "Nagasaki, whole prefecture (EqualTiles)", group: "japan", published: true,
    variantOf: "nagasaki", variantLabel: "the prefecture on EqualTiles",
    // E081, E092: the same 7,997 sheets as Nagasaki above, on EqualTiles with the tile boundaries on the authalic latitude (A), orders 5 to 15, in one .equat file (108 GB) read with range requests; returns under -30 m left out (D34).
    url: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/nagasaki-equat-2026-12-24/nagasaki.equat", dev: "https://data.source.coop/smartmaps/foil4gr1/dorayaki/nagasaki-equat-2026-12-24/nagasaki.equat",
    summary: "The whole prefecture of Nagasaki, the same survey and colors as Nagasaki, on EqualTiles (equal-area HEALPix tiles, orders 5 to 15) with the boundaries on the authalic latitude, as EqualTiles SPEC.md (v0.1 draft) defines them, in a single file.",
    attribution: OPEN_NAGASAKI,
    startView: { center: [129.8699, 32.7440], zoom: 16.2, bearing: -30, pitch: 60 },
    note: "EqualTiles is a draft: a viewer that reads the tiles on the geodetic latitude places them up to about 14 km off. Not for surveying or navigation.",
    flags: AREA,
  },
  {
    id: "nyc-midtown-base", title: "nyc-midtown-base", group: "world", published: false, dev: "tiles/nyc-midtown/tilejson.json",
    summary: "A local or test build (one Midtown tile, the standard recipe).", attribution: "",
    startView: { center: [-73.9838, 40.7535], zoom: 17.4, bearing: 29, pitch: 55 },
    flags: { ...AREA, dem: "tiles/nyc-midtown-dtm/{z}/{x}/{y}.png", demmaxzoom: "16" },
  },
  {
    id: "nyc-midtown-fine", title: "nyc-midtown-fine", group: "world", published: false, dev: "tiles/nyc-midtown-fine2/tilejson.json",
    summary: "A local or test build (one Midtown tile, finer z17).", attribution: "",
    startView: { center: [-73.9838, 40.7535], zoom: 17.4, bearing: 29, pitch: 55 },
    flags: { ...AREA, dem: "tiles/nyc-midtown-dtm/{z}/{x}/{y}.png", demmaxzoom: "16" },
  },
  {
    id: "bern-class", title: "bern-class", group: "world", published: false, dev: "tiles/bern-class/tilejson.json",
    summary: "A local or test build (E062: one swissSURFACE3D sheet of Bern, colored by point class).", attribution: "",
    flags: { ...AREA, dem: "tiles/bern-dem/{z}/{x}/{y}.png", demmaxzoom: "16" },
  },
];

export const placeById = (id: string, places: readonly Place[] = PLACES): Place | undefined => places.find((p) => p.id === id);

/** The places the site lists. */
export const publishedPlaces = (places: readonly Place[] = PLACES): Place[] => places.filter((p) => p.published);

/** The addresses a page knows, by id: the site's published ones, or every place's on the dev page. */
export function tilesetUrls(site: boolean, places: readonly Place[] = PLACES): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of places) {
    const url = site ? (p.published ? p.url : undefined) : (p.dev ?? p.url);
    if (url) out[p.id] = url;
  }
  return out;
}
