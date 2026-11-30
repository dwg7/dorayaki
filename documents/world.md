# World: open point clouds beyond Japan, and what Dorayaki needs to take them

Status: a research note (2026-11-30; hfu asked for a world-expansion survey). **Implemented since**: UTM zones in `build:tiled` (E047). **Demonstrated**: one AHN
tile of Rotterdam (E047) and one Hong Kong sheet colored by class (E048), built and viewed. Everything else here is research. It separates three kinds of statement:

- **checked**: read in the data itself (a file header, a sample file, a catalogue API) on 2026-11-30, with the command or URL;
- **page**: stated on the publisher's own page, read on 2026-11-30, but not tested in data;
- **claimed**: from a secondary source (a paper, a forum, a search summary) or not confirmed. Treat as a lead.

Dorayaki is an experiment, not a standard. Every tileset so far comes from Japanese LAS (Shizuoka, Open Nagasaki), read by `src/pointcloud/las.ts`
(uncompressed LAS, point formats 0 to 3) and framed by `src/geodesy/tile-frame.ts` from JGD2011 plane rectangular coordinates only.

## Short answer

1. **Color is the main divide.** Few national lidar products carry real RGB. Checked: AHN5 as re-published by GeoTiles (TU Delft) has RGB and NIR
   (point format 8), painted from aerial photos. swissSURFACE3D (point format 1) has no color. Of 41 sampled USGS 3DEP EPT resources, 2 declare RGB, and the
   one read had **one constant color for every point**. Coloring from orthophotos therefore has to be part of the pipeline. PDAL does it in one step:
   colorizing a 1 km² Swiss tile from its 10 cm SWISSIMAGE COG took 3 s (checked).
2. **Reading is solved outside Dorayaki.** PDAL 2.10.2 (already on aalto) reads LAZ, COPC, EPT and E57. It also reprojects and writes LAS 1.2 point format 3,
   which Dorayaki's reader accepts (checked on a 3DEP EPT box). Reading LAZ inside Node can wait until the PDAL step is shown to be the bottleneck.
3. **The CRS is the one real code change**, now made for UTM (E047). `build:tiled` took only a JPRCS zone number. Most other national systems are Transverse Mercator (UTM, TM35FIN,
   NZTM, MGA, PL-1992), so they share the Gauss–Krüger series that `jprcs.ts` already uses, with other parameters. The others (RD, LV95, Lambert-93, BNG with its
   datum shift) can be reprojected to UTM by PDAL first. EPT is already in Web Mercator.
4. **Shortlist** (reasons below): (1) and (2) are done (E047: one AHN tile, UTM zones); Hong Kong was added and done (E048). Next: orthophoto
   colorization (Swiss land tile, then Hong Kong), and a terrain per region outside Japan.

## What the experiments found (E047, E048, 2026-11-30 to 12-01)

Two foreign sources went through the unchanged builder, the only code change being the zone: Rotterdam (AHN5 via GeoTiles, colored) and
Central, Hong Kong (CEDD 2020 LiDAR, no color). Details and every number are in EXPERIMENTS.md; this section is the summary and the procedure.

| | Rotterdam (E047) | Central, Hong Kong (E048) |
| --- | --- | --- |
| source | GeoTiles AHN5 `37HN1_09`, LAZ 1.4 point format 8 (RGB + NIR), RD New + NAP | CEDD 2020 `11-SW-8B`, LAS 1.4 point format 6 (no RGB), no CRS record, HK 1980 Grid + HKPD |
| how it was fetched | HTTP, 176 MB, by script | ordered on the CEDD portal by hfu (CAPTCHA), 126 MB zip, in Brave |
| points, area | 22.2 M over 1.34 km² (16.6 /m²) | 9.9 M over 0.44 km² of land (about 22 /m²) |
| PDAL step | to UTM 31N; RGB x 256 | to UTM 50N; heights -1.23 m; a color per class |
| PDAL, build | 33 s, 27 s | 13 s, 11 s |
| z17 splats (points a splat) | 1.88 M (11.8) | 0.33 M (30: uniform class colors merge more) |
| archive | 32.6 MB | 5.6 MB |
| z17 tile, fully covered | 0.57 MB mean, 1.17 MB max (cap 2.0) | 0.99 MB max |
| look | bridge deck, pylon, cables, towers in place; colors pale and cyan; facades are rows of discs with gaps | Two IFC with its floors, podiums, walkways, trees in place |
| terrain | stars' DEM fine (flat land) | stars' DEM hid the ground; fixed with the sheet's own ground model |

### The procedure for a new foreign source (as done twice)

1. **One sample first**, one file, its size stated, under `data/world/<source>/` (the external volume). No bulk downloads without hfu.
2. **Read it with `pdal info --metadata` and `--stats`**: point format, whether RGB exists and its range (min, max, mean), the classes and
   their counts, the scale, and whether a CRS record exists. Do not trust the schema or a product page: GeoTiles' RGB is 0 to 255 in 16-bit
   fields, 3DEP declared RGB that was one constant color, swisstopo's page says COPC for files that are LAS 1.2, CEDD's LAS has no CRS record.
3. **One PDAL pipeline to LAS 1.2 point format 3 in UTM** (`readers.las` with `override_srs` when the file has no CRS, `filters.reprojection`
   to the UTM zone, `filters.assign` for a height datum offset and for color: scale 8-bit RGB by 256, or a color per class when there is none,
   `writers.las` with `minor_version` 2, `dataformat_id` 3, 1 mm scale). Check one corner with `cs2cs` (mind the axis order of EPSG:2326 and
   EPSG:4326: northing first).
4. **`npm run build:tiled -- <name> utm<N><n|s> <file.las> --workers 4`** with the production recipe of `produce:opennagasaki` and a
   `DORAYAKI_ATTRIBUTION` naming the source as its terms require.
5. **The terrain.** Stars' DEM (`mapterhorn-japan-bridge`) has **nothing deeper than z7 outside Japan**, so MapLibre stretches a 600 m pixel
   over the view. On flat land that is harmless; in hilly or dense places it hides the ground. Measure the DEM against the data's ground
   (class 2) before trusting it. Upstream Mapterhorn (the standard, `tiles.mapterhorn.com`) reaches z14 in the Netherlands (matches AHN's
   ground to 0.1 m) but only z12 in Hong Kong (30 m, a surface model with buildings, 6.7 m above the ground at the median). Where it falls
   short, make the area's own ground model: a DTM of the same survey (CEDD's 0.5 m GeoTIFF agrees with the LiDAR's ground class to 0.00 m at
   the median) or the ground class rasterized and filled, then `scripts/ground-dem.py` into Terrarium tiles and the demo's `?dem=`.
6. **View locally**: an entry in `EXTERNAL_TILESETS` and `TILESET_DEFAULTS` of `demo/src/main.ts` (as `ahn-rotterdam`, `hk-central`), the
   demo served on another port than other sessions use (`.claude/launch.json`, port 8047 here).
7. **Record** the experiment (EXPERIMENTS.md, NOTES.md) and the source's facts here.

### Practical findings

- **Downloads through a portal**: the Claude app's browser pane did not save downloaded files (two CEDD orders produced nothing). hfu
  downloads in Brave into `~/Downloads`; the session moves the file. CEDD's download link is single-use (410 Gone afterwards), so it cannot
  be fetched again by a script.
- **CAPTCHA and terms are hfu's**: the session opens the page, explains the screens and the terms, selects the sheet and the products; hfu
  solves the CAPTCHA and accepts the terms.
- **CEDD sheets** follow the 1:1000 series (`11-SW-8B`); per sheet the portal offers LAS (all, or by class), ASCII, dBase and rasters
  (vegetation, DTM, DSM, intensity) as ERS, GeoTIFF or PIX. For Central: LAS 282.79 MB, DTM GeoTIFF 7.50 MB.
- **CEDD's terms** allow redistribution with attribution to the HKSAR Government and acknowledgement of its intellectual property, with an
  indemnity clause; the 2020 survey has voids (Western Kowloon and The Peak not resurveyed).
- **Height datums**: NAP is within about 0.1 m of mean sea level; HKPD is about 1.23 m below it (claimed, from the Lands Department's
  explanatory notes; applied as a constant).

### Open

- **Color**: AHN's photo colors look pale and cyan (like unmatched Nagayo, E045); Hong Kong has none. Orthophoto colorization (shortlist 3)
  and its terms (the Lands Department's imagery) are next; matching to a reference (E033) or a look per tileset is undecided.
- **Facades** are sampled thinly by a nadir scan: rows of discs with gaps. Not addressed.
- **Terrain per region**: which DEM a tileset outside Japan uses is now per tileset (`?dem=`), local only. A rule (Mapterhorn where it has a
  ground model, the survey's own DTM elsewhere) and hosting for such DEM tiles are not decided; a Hong Kong-wide DTM from CEDD sheets would be
  a few GB (arithmetic) but ordered sheet by sheet behind a CAPTCHA, which is the case ghk exists for.
- **Hosting**: nothing outside Japan is hosted. CEDD's terms and GeoTiles' CC BY are recorded; hosting waits for ghk's design and hfu.

## Sources

Columns: what Dorayaki needs. "pts/m²" is the source's density, all returns unless noted. The **evidence** column says how each row was established.

| source | coverage | density | RGB | classes | format | CRS (horizontal + height) | licence | download | evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Netherlands, AHN5 via GeoTiles** (TU Delft re-publication) | Netherlands (AHN5 flown 2023 to 2025) | 19.8 (tile `44CZ1_05`) | **yes, RGB + NIR**, from the aerial photo nearest in date ("may be years off") | ASPRS 1, 2, 6, 9, 26 in that tile | LAZ 1.4, point format 8, with `.lax`; sub-tiles 1 x 1.25 km with 25 m overlap | EPSG:7415 = RD New (28992) + NAP (5709) | points public domain, photo CC BY 4.0, the colored product is "remixed by GeoTiles, CC-BY" | per tile over HTTP, e.g. `https://geotiles.citg.tudelft.nl/AHN5_T/44CZ1_05.LAZ` (157,184,053 B) | **checked**: lasinfo report `…/AHN5_T/44CZ1_05.txt`, HEAD; licence **page** (tile page 25AZ1) |
| Netherlands, AHN official (PDOK, ahn.nl) | Netherlands | not found | not found | not found | LAZ; COPC claimed | RD New + NAP | CC0 for the rasters (**page**); point clouds not confirmed | PDOK | **claimed** |
| **Switzerland, swissSURFACE3D** | Switzerland and Liechtenstein "since 2024"; renewal 2024 to 2029 | page: min 15, mean 25 to 40 (2024+), min 5 (older); the one tile read: 1.8 M points/km², 68 % water class | **no** (point format 1) | 1, 2, 3, 6, 9, 17 in that tile | page: COPC LAZ 1.4 (2024+), LAS 1.2 older; **the 2024 tile read is a zipped LAS 1.2, point format 1, no CRS record** | LV95 (EPSG:2056) + LN02 | STAC says `proprietary`; terms of use not read; the sample zip is "test purposes only" | STAC API per 1 km tile: `https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swisssurface3d/items` | **checked** (tile `2615-1176`, 20,999,938 B zip, 50,797,435 B LAS); density and licence **page** |
| Switzerland, SWISSIMAGE 10 cm (to color the above) | Switzerland | n/a | orthophoto | n/a | COG per 1 km tile, 0.1 m and 2 m | LV95 | as above | STAC, e.g. `…/swissimage-dop10_2024_2615-1176_0.1_2056.tif` (13,917,097 B) | **checked** |
| **USA, USGS 3DEP** (`usgs-lidar-public`, EPT) | USA, 2,297 EPT resources (projects) | QL2 ≥ 2, QL1 ≥ 8 (**page**); about 3.6 measured in a 300 m box of NC Edgecombe 2014 (Web Mercator area corrected by cos² of latitude) | **mostly no**: 2 of 41 sampled resources declare RGB; Edgecombe's RGB is (0, 1280, 52736) on every point | ASPRS | EPT (LAZ nodes, octree); COPC on Planetary Computer (**page**) | EPT: EPSG:3857, heights not stated in `srs`; original LAZ: per project, typically UTM + NAVD88 (**claimed**) | US public domain (**claimed**; not read) | anonymous HTTP range reads: `https://s3-us-west-2.amazonaws.com/usgs-lidar-public/<name>/ept.json` | **checked** (bucket listing, 41 `ept.json`, PDAL read of one box) |
| **France, IGN LiDAR HD** | metropolitan France and overseas except Guyane, "by 2026" (**page**, data.gouv.fr) | ≥ 10 pulses/m² (≥ 5 above 3,200 m) | not confirmed (a third-party viewer shows none) | 11 classes: 8 ASPRS + 3 custom | COPC LAZ 1.4, 1 x 1 km tiles, "500 MB to 2 GB" a tile | Lambert-93 + IGN69 (**claimed**, from file names `…_LAMB93_IGN69`) | Etalab 2.0 (**claimed**) | cartes.gouv.fr (a JavaScript app); the old OVH storage URL now answers 401 | **page** (data.gouv.fr API) and **claimed** |
| Denmark, DHM Punktsky | Denmark | 4 to 6 (2023 update) | yes (**claimed**, one working paper) | yes (**claimed**) | LAZ, 1 km tiles in 10 km packages | ETRS89 UTM32 (EPSG:25832) + DVR90 (**claimed**) | open (**claimed**) | Dataforsyningen (pages not reached: 404) | **claimed** |
| England, Environment Agency National LIDAR Programme | England | not found | not found | not found | LAZ in 5 km zips, OS grid | British National Grid (OSGB36) + ODN (**claimed**) | Open Government Licence (**claimed**) | Defra Data Services Platform | **claimed** |
| Spain, PNOA-LiDAR (CNIG) | Spain; 2nd coverage 2015 to 2021, 3rd 2022 to 2026 | 0.5 (1st), > 1 (2nd), 1.5 (Andalusia 2020 to 2021) | yes, **claimed**: "RGB from PNOA orthophotos of 25 or 50 cm" | yes | LAZ, 2 x 2 km | ETRS89 UTM + orthometric (**claimed**) | CC BY 3.0 ES on a 2019 slide; current licence not read | CNIG download centre (form) | **claimed** |
| Poland, GUGiK | Poland | 4 to 20 (12 in cities) | "can also be assigned RGB" (**page**, geoportal.gov.pl) | yes | LAS / LAZ per sheet | PL-1992 or PL-2000, not confirmed | free "for any purpose" (**page**) | per sheet from the geoportal | **page** |
| Germany, NRW 3D-Messdaten | North Rhine-Westphalia | 4 to 10, more in forest (**page**, metadata) | not stated (point format 1 suggests none) | yes | LAZ, LAS 1.2 point format 1 | ETRS89 UTM32 + DHHN2016 (**claimed**) | dl-de/zero-2.0 (**claimed**) | opengeodata.nrw.de | **page** (CKAN metadata) |
| Finland, NLS laser scanning 5 p | Finland | ≥ 5 | not stated | ASPRS 2, 3, 4, 5, 7, 12, 15, 16, 17 | LAZ 1.2 (2020 to 2023), 1.4 (2024+), 1 km blocks | ETRS-TM35FIN (EPSG:3067) + N2000 | **not open**: a fee per km² and terms to accept | MapSite file service | **page** |
| Finland, NLS 0.5 p | parts of Finland | 0.5 (thinned from 5 p) | not stated | as 5 p | LAZ | as 5 p | CC BY 4.0, with processing fees per sheet (**page**) | MapSite file service | **page** |
| Estonia, Maa- ja Ruumiamet | Estonia, about a quarter re-scanned each year | not found | not found | not found | raw lidar per map sheet; format not stated | L-EST97 + EH2000 (**claimed**) | free; open-data terms (**page**, terms not read) | geoportaal.maaruum.ee, by map-sheet number | **page** |
| New Zealand, LINZ | most of New Zealand by region | not found | not found | yes | point clouds on OpenTopography; the AWS bucket `nz-elevation` has **no point clouds** ("not included in the initial release") | NZTM2000 (EPSG:2193) + NZVD2016 (**claimed**) | CC BY 4.0 (**page**, for the DEMs) | OpenTopography per dataset | **page** |
| Australia, ELVIS (Geoscience Australia; states) | patchy, by project (e.g. all of the ACT, NSW) | NSW spec: ≥ 4 | not found | yes | LAZ 1.4 (NSW), LAS 1.4 (ACT) | GDA2020 MGA zones + AHD (ACT also ellipsoidal and AVWS) | CC BY 4.0 for the ACT; CC BY 3.0 AU and 4.0 conflict for NSW marine | elevation.fsdf.org.au (a JavaScript app) | **claimed** |
| **Japan, GSI 点群データ** (国土地理院) | about 15,000 km² as of 2025-11-28 (Hokkaido Oshima and Hiyama, the Iwate and Miyagi coast, Noto, Chuetsu, …); more planned for spring 2026 | not stated | **yes**: "color information" and simple classes (ground, water, other) | ground, water, other | not stated; 3rd-order mesh (about 1 km) units | not stated (JGD2011 assumed, **claimed**) | **sold**: 13,900 yen a 2nd-order mesh (about 10 km), USB, from the Japan Map Center; redistribution terms not read | `https://net.jmc.or.jp/mapdata/3d/tengun.html` | **page** (gsi.go.jp press release of 2025-11-27) |
| Japan, Tokyo (東京都デジタルツイン) | the 23 wards (published 2024-10-31), Tama and the islands | not found | not found | not found | not found (LAS and PLY for a 2021 subway-station trial) | JGD2011 zone IX (**claimed**) | open data, any secondary use (**claimed**, press release) | G空間情報センター (refused automated reads: 403) | **claimed** |
| Japan, Hyogo (全県土) | whole prefecture | 1 m grids, 0.5 m in mountains | not stated | n/a | **gridded DSM/DEM as text**, not a point cloud | not stated | any secondary use (**page**) | G空間情報センター | **page**; not a point source for Dorayaki |
| Japan, PLATEAU | 306 cities | n/a | n/a | n/a | CityGML; **no point clouds** | | | | **page** |
| Japan, Noto earthquake (2024) | Noto | not stated | not stated | ground filtering only | not stated | | provided to authorities, not published (**page**, GSI 2024-07-03) | | **page** |
| **Hong Kong, CEDD LiDAR 2020** (and 2010) | the whole territory: HK Island, Kowloon, New Territories, Lantau; flown by helicopter 19 Dec 2019 to 1 Feb 2020 (2010: fixed wing, Dec 2010 to Jan 2011) | not found for 2020 | not shown: the portal's point viewer lists class, elevation, flags, intensity and return, no color (**page**, portal script) | **yes**: Building, Transmission Tower, Ground, Vegetation, Water (the portal offers the LAS split by these classes; **page**) | **LAS 1.4** (2020 metadata) | **EPSG:2326** HK 1980 Grid (TM on International 1924) + Hong Kong Principal Datum | GEO Data Portal terms: download, distribute, reproduce, commercial or not, free, with attribution to the Government and the portal (**page**); the ordering portal shows its own terms (not read in full) | **by order** on the CEDD Spatial Data Portal `https://sdportal.cedd.gov.hk`, by 1:1000 map sheet (`11-SW-8B`: 282.79 MB), behind a CAPTCHA; a single-use zip link per order | **page**: CSDI metadata API, CEDD's 2020 ISO 19139 XML, the portal's script |

Not covered at all: Norway (Høydedata), Sweden (Lantmäteriet; laser data on its download service), Flanders (DHMV II), Belgium's Wallonia, Austria, the other German states,
Canada, Mexico, South Korea and Taiwan. They are listed so that nobody reads this table as complete.

### Notes on what was checked

- **3DEP colors**: the schema is not the data. NC Edgecombe 2014 declares `Red`, `Green` and `Blue`, but 210,594 points in a 300 m box all have
  (0, 1280, 52736). Dorayaki's builder takes the top 8 bits, so every splat would come out the same blue. Check value statistics before trusting a color channel.
  The other resource that declares RGB (OR Harney Silver 2020) returned no points in the box tried; it was not checked further.
- **swissSURFACE3D format**: the product page says the 2024 data comes as COPC, but the STAC item `swisssurface3d_2024_2615-1176` is `…_2056_5728.las.zip`: LAS 1.2,
  point format 1, 0.01 m scale, no CRS VLR. The tile is mostly lake (1,226,300 of 1,814,186 points are class 9), so its density says nothing about land.
- **AHN5 GeoTiles**: the lasinfo report says the colored tile was made by GeoTiles with PDAL 2.7.2. Only the report and the HEAD response were read; the 157 MB LAZ was
  not downloaded.

## What the current pipeline assumes

| step | today | file |
| --- | --- | --- |
| read | uncompressed LAS 1.0 to 1.4 headers, point formats 0 to 3; `build:tiled` stops if a file has no RGB (`expected RGB points`) | `src/pointcloud/las.ts`, `scripts/build-tiled.ts` |
| frame | `<zone>` is a JPRCS zone (I to XIX); points go through the exact inverse Gauss–Krüger series, then an affine map per z17 tile | `src/geodesy/jprcs.ts`, `src/geodesy/tile-frame.ts` |
| height | `z` is orthometric (above the geoid) and goes in unchanged | `documents/format.md` |
| color | 16-bit RGB, top 8 bits kept; E033 brings each survey project's colors to a reference project by height class | `scripts/build-tiled.ts`, `src/pointcloud/color-match.ts` |
| cells | tile width / 512 at every zoom (about 0.6 m at z17 near 33° N, 0.37 m near 52° N); D21 coarsens z17 to about 1 m and caps a z17 tile at 100,000 splats; D31 caps it at 2.0 MB | `src/pointcloud/tile-build.ts`, documents/decisions.md |

## Approaches, and what they cost

### 1. Reading LAZ, COPC, EPT and E57

| approach | what it is | cost | state |
| --- | --- | --- | --- |
| **PDAL as a converter** before `build:tiled` | `readers.las` / `readers.copc` / `readers.ept` / `readers.e57`, optionally `filters.reprojection` and `filters.colorization`, then `writers.las` with `minor_version 2`, `dataformat_id 3` | a native dependency outside Node (Homebrew `pdal` 2.10.2 is on aalto); disk: LAS is about 2.4x the Swiss zip (51 MB from 21 MB) and point format 3 adds 6 bytes a point (62 MB colored); one more pass over the data | **demonstrated**: a 300 m EPT box (210,594 points) read over HTTP in 6.6 s and accepted by `parseLasHeader` / `readLas` (format 3, RGB present); the Swiss LAS 1.2 format 1 file is accepted too (no RGB) |
| LAS 1.4 point formats 6 to 8 in `las.ts` | the record layout of formats 6 to 10 (classification at byte 16, RGB at byte 30 in 7 and 8) | small: a table entry per format and the 1.4 classification byte; tests | proposed; only needed for uncompressed 1.4 files, and PDAL can write format 3 instead |
| LAZ inside Node (laz-perf, WebAssembly; copc.js for COPC ranges) | decompress chunks in the scatter workers, no converted copy on disk | a dependency and a reader rewrite around chunks; COPC range reads would let `build:tiled` read only the tiles it builds | not tried. Worth it only if the PDAL pass or its disk space becomes the limit |

### 2. Coordinate systems

`build:tiled` needs one function: a source point (easting, northing) to latitude and longitude, exact and deterministic. `TileFramer` already fits a per-tile affine
map to whatever exact conversion it is given, so the change is about where that function comes from, not about the framing.

| source CRS family | sources | approach | cost |
| --- | --- | --- | --- |
| Transverse Mercator (UTM, TM35FIN, NZTM2000, MGA, PL-1992, ETRS-TM) | Denmark, Finland, Spain, NRW, New Zealand, Australia, Poland, original 3DEP LAZ (mostly UTM) | the Gauss–Krüger series of `jprcs.ts` with its constants as parameters: origin latitude and longitude, scale (0.9996 for UTM, 0.9999 for JPRCS), false easting and northing, ellipsoid (all GRS80 here) | **small**: one parameterised function, JPRCS becoming one preset; tests against PROJ outputs; a `--crs` option (`jprcs:2`, `utm:32n`, `tm:…`) |
| Web Mercator (EPSG:3857) | 3DEP EPT | no projection: Mercator metres are tile units scaled; but ground metres are Mercator metres x cos(latitude), and the per-tile frame must use ground metres | small; the affine fit handles it if the exact function is Mercator inverse |
| oblique stereographic (RD New), oblique Mercator (LV95), Lambert conformal conic (Lambert-93) | Netherlands, Switzerland, France | reproject to UTM in the PDAL step (`filters.reprojection`), then the TM framer | no Dorayaki code; PDAL/PROJ must have the grids for the best accuracy (RDNAPTRANS for RD) |
| BNG (OSGB36, Airy 1830) | England | reproject to ETRS89 UTM 30/31 in PDAL; OSGB36 to ETRS89 needs the OSTN15 grid for sub-metre accuracy | no Dorayaki code; a grid file to install |

**Heights.** All the European national products listed give orthometric heights in their national datum (NAP, LN02, IGN69, DVR90, N2000, EH2000, DHHN2016), which
is what Dorayaki stores. NAVD88 (3DEP), NZVD2016 and AHD are orthometric too. Not checked: the vertical datum of 3DEP's EPT (its `srs` names only EPSG:3857), and the
ACT's "ellipsoidal" variant must not be taken. The demo's ground (D32) is MapLibre's terrain; datums differing from it by decimetres are inside its 2 m lowering.

### 3. Color for clouds without RGB

| approach | what it is | cost and risk | state |
| --- | --- | --- | --- |
| **Orthophoto colorization** | `filters.colorization` samples a raster under each point (bands 1 to 3, scaled to 16 bits) | an orthophoto per tile (13.9 MB for the Swiss 1 km² at 10 cm); the photo and the scan differ in date (GeoTiles warns "may be years off"); **a nadir orthophoto paints walls, overhangs and bridge undersides with the color of what is above them**, which is exactly the geometry Dorayaki exists to keep; tree crowns and building tops lean in a non-true ortho | **demonstrated**: the Swiss tile colored in 3.1 s (PDAL), 1,814,186 points, mean RGB (66, 102, 112) of 255; not built into tiles; the wall and underside effect not yet looked at |
| delivered RGB | AHN via GeoTiles (from aerial photos), Denmark, PNOA, Poland, GSI (all **claimed** except AHN) | the same photo artefacts, made by someone else; may differ by project, so E033 applies | AHN **checked** in a header only |
| false color by class, height or normal | hfu's false-color-by-class idea; color by tilt is already prototyped in the demo | no imagery, no licence question; not a photo look | demo prototype only |
| intensity as grey | lidar return intensity, normalized per project | varies by sensor and flight; a fallback | not tried |

E033 (color matching between survey projects) was built for Open Nagasaki's projects, whose photos differ in haze. A national orthophoto mosaic, such as SWISSIMAGE,
the Dutch Beeldmateriaal or the PNOA ortho, is already balanced across a country, so per-project matching may matter less when colors come from it. Borders between
countries, and between orthophoto years, would be the new seams. Not measured.

### 4. Density

The source densities above run from 0.5 (PNOA first coverage, Finland 0.5 p) to 20 to 40 points/m² (swissSURFACE3D after 2024, AHN5). datasets.md shows why this
matters: at about 4 points/m² or less, a 0.5 m cell holds about one point, so z17 has about as many splats as points and the advantage over a point tileset is gone.
At 440 points/m² (Kawazu) Dorayaki was 45 to 85 times smaller than `.pnts`. The production recipe (D21: about 1 m cells at z17) was tuned on Open Nagasaki at about
10 points/m². Sources at 1 to 2 points/m² (PNOA, 3DEP QL2) need coarser z17 cells or will look like scattered points. Sources at 20 or more should merge well. Neither
case has been measured.

### 5. Hosting size

Arithmetic, not measurement. The D31 cap (2.0 MB a z17 tile) bounds bytes per km² by latitude, because a z17 tile is 305.7 m x cos(latitude) on a side:

| latitude | z17 tile side | z17 tile area | z17 ceiling at 2.0 MB a tile |
| ---: | ---: | ---: | ---: |
| 33° (Nagasaki) | 256 m | 0.066 km² | 30 MB/km² |
| 40° (Spain, central USA) | 234 m | 0.055 km² | 36 MB/km² |
| 47° (Switzerland) | 208 m | 0.043 km² | 46 MB/km² |
| 52° (Netherlands) | 188 m | 0.035 km² | 57 MB/km² |
| 60° (Finland) | 153 m | 0.023 km² | 86 MB/km² |

**Measured on a Dutch city (E047)**: Rotterdam's AHN5 sub-tile 37HN1_09 (16.6 points/m², towers, a bridge and a river) built to z17 tiles of
0.57 MB on average where fully covered (largest 1.17 MB), 16.8 MB/km² at z17 and 24.3 MB/km² for all zooms: well under the 57 MB/km² ceiling at 52°.
At that rate the Netherlands' land would be about 0.6 to 0.8 TB, but one central city sub-tile with a river says little about farmland, dunes and forest.

Measured before: Sasebo on the production recipe, 359 MB for 32 sheets (about 17 km², half sea), and 01JE with the forest at z17, where z17 averaged 1.6 MB a tile
(15.93 GB / 9,899 tiles; the whole archive 18.14 GB, 1.14 times z17). If a country's land averaged 1.6 MB a z17 tile and 1.14 times that for all zooms, that is
about 1.8 TB for the Netherlands (about 34,000 km² of land at 52°: 52 MB/km²) and about 22 TB for metropolitan France (about 550,000 km² at 46°: 40 MB/km²). These figures assume Sasebo's terrain and recipe and are meant
only as a scale. The stars host and its single-file upload (the 18 GB archive took 26 to 73 minutes) are built for prefecture-sized archives, so a country would need one
archive per region or another host. The 3D Tiles comparison in datasets.md holds per point and is not repeated here.

### 6. Licences

CC0, public domain, CC BY 4.0, OGL, Etalab 2.0 and dl-de/zero all allow re-publishing derived tiles with attribution (`DORAYAKI_ATTRIBUTION`). Points to settle
before hosting anything from them:

- **GeoTiles' colored AHN** is a CC-BY remix: credit AHN, Beeldmateriaal and GeoTiles.
- **swisstopo**: the STAC licence field says `proprietary`. The free-geodata terms of use were not read, and the sample zip says "not allowed to include them in a
  product". Read the terms before hosting.
- **Finland 5 p** and **GSI's 点群データ** are sold (a fee per km² or per mesh). Redistribution of tiles derived from them is not established.
- **PNOA**: CC BY 3.0 ES on a 2019 slide; check the current licence.

## Hong Kong: CEDD's airborne LiDAR (added 2026-11-30)

hfu asked for Hong Kong to be measured against the same yardstick as AHN, as the point-cloud arm of ghk. ghk itself (a harvester, a catalogue and basemap PMTiles
for Hong Kong's open data) is a separate track. **Nothing is re-published here.**

What was read (2026-11-30):

- **CSDI metadata** `GET https://portal.csdi.gov.hk/geoportal/rest/metadata/item/cedd_rcd_1629267205233_87895` (no authentication, 76,916 B): "LiDAR Data",
  Civil Engineering and Development Department (CEDD), commissioned by its Geotechnical Engineering Office (GEO), covering all of Hong Kong; two sets, 2010–2011 by
  fixed wing and 2019–2020 by helicopter; CRS `2326`; format `GeoTIFF` (the CSDI entry serves derived rasters and a FeatureServer); download link
  `https://sdportal.cedd.gov.hk`; the only stated constraint: "The definition of the ground under trees may be less accurate."; revised 2026-09-28.
- **CEDD's 2020 metadata** (`https://www.ginfo.cedd.gov.hk/GEOOpenData/Data/LiDAR/2020%20LiDAR.xml`, ISO 19139): "point cloud data in LAS format", distribution
  format LAS 1.4, "conducted on Hong Kong 1980 Grid and Hong Kong Principal Datum", survey 19 Dec 2019 to 1 Feb 2020, extent 799,180 to 869,800 E,
  799,800 to 847,600 N (HK 1980 Grid), update "asNeeded". No density, point format or color is stated.
- **The ordering portal** (`sdportal.cedd.gov.hk`, a JavaScript app): its own script shows that LiDAR is ordered by map sheet (`SHEETNO`) or by an area drawn
  on a map, after choosing a user type (government consultant, government department, academic, "Other Non-Government/ Private Party") and solving a CAPTCHA (the script also
  has an approval-and-email path, which the walkthrough below did not meet for a private party). Its point viewer's attributes are class, elevation, flags, intensity and return. **No direct file URLs exist**, so no sample was
  read, and none can be fetched by a script: the CAPTCHA is for a person to solve. Sheet size, file size and point format are therefore not known. (A labelled
  research subset on Zenodo, record 13311916, CC BY 4.0, has 16 tiles over 7.2 km² of Sha Tin, which suggests sheets of 0.45 km², i.e. the 1:1000 sheet of
  750 x 600 m: **claimed**, inferred, not checked.)
- **Terms.** The GEO Data Portal terms (`https://www.ginfo.cedd.gov.hk/GEOOpenData/eng/TnC.aspx`, the site that lists the LiDAR) allow users to "browse, download,
  distribute, reproduce, hyperlink to and print the Data for both commercial and non-commercial purposes on a free-of-charge basis", on condition that the
  Government and the portal are identified as the source and the Government's intellectual property is acknowledged (**page**). CSDI's terms
  (`https://portal.csdi.gov.hk/csdi-webpage/doc/TNC`) say the same for CSDI data, with attribution to the CSDI Portal (hfu checked them on 2026-11-30). The
  ordering portal shows a further "Terms and Conditions" at order time, written mainly for digital maps and drone products; its wording for LiDAR ordered by a
  private party was not read. **Open item**: confirm which terms bind the LAS from the ordering portal, and their attribution text, before any re-publication.

**The ordering portal, walked through by hand (2026-11-30, hfu solving the CAPTCHA).** The LiDAR page lists, per year (2020, 2010), LAS, ASCII,
dBase IV and rasters (vegetation, DTM, DSM, intensity). The LAS of a sheet comes as "All Data" or split by class: **Building, Transmission Tower, Ground,
Vegetation, Water**, so the 2020 LAS is classified (**page**). Sheets are named like the 1:1000 series (`11-SW-8B`, Central with the IFC towers):
"All Data" for that sheet is **282.79 MB** (Building 136.49, Ground 70.98, Vegetation 20.19, Water 8.99 MB). Download asks to accept the portal's own
Terms and Conditions of Use, then `POST /webapi/submit` returns an order id and the page fetches `/webapi/download/download-<order id>.zip`; no
approval step and no email for this user type. That link answered **410 Gone** when fetched again a minute later, so it is single-use or short-lived;
the app's built-in browser pane consumed it without saving a file. A normal browser is needed.

The portal's terms (read in its dialog, 2026-11-30): clause 4 allows users to "browse, download, distribute, reproduce, hyperlink to and print the
Data for both commercial and non-commercial purposes on a free-of-charge basis", on conditions: comply with the terms; identify the Government as the
source and acknowledge its intellectual property in the data and all copies, including copies on other websites; and **indemnify the Government**
against claims arising from the use, reproduction or distribution. The terms may change without notice; Hong Kong law. A note lists **data voids in
the 2020 helicopter survey**: Tai O, Yi O, Discovery Bay, Lamma Island, **Western Kowloon**, Ma On Kong, **The Peak** and Sha Tin; all but Western
Kowloon and The Peak were resurveyed by drone lidar between 28 Dec 2020 and 4 Feb 2021.

### Coordinate systems, against the UTM support added in E047

| | AHN (E047) | Hong Kong |
| --- | --- | --- |
| horizontal | RD New (oblique stereographic, Bessel) | HK 1980 Grid, EPSG:2326: Transverse Mercator, origin 22°18′43.68″N 114°10′42.80″E, scale 1, false origin 836,694.05 E, 819,069.80 N, on the **International 1924** ellipsoid and the HK 1980 datum |
| to the builder | PDAL `filters.reprojection` to UTM 31N (EPSG:25831), then `build:tiled … utm31n` | PDAL `filters.reprojection` to WGS 84 / UTM 50N (EPSG:32650), then `build:tiled … utm50n`. PROJ's choice is EPSG's "Hong Kong 1980 to WGS 84 (1)", a 7-parameter Helmert stated at 1 m (checked with `projinfo`) |
| height | NAP, within about 0.1 m of mean sea level | **Hong Kong Principal Datum, about 1.23 m below mean sea level** (Hong Kong Observatory, 1965–1983 North Point tide gauge; **claimed**, from a copy of the Lands Department's explanatory notes). Left as is, every splat stands 1.2 m higher against MapLibre's terrain; inside the D32 ground's 2 m lowering, but a constant `Z - 1.23` in the PDAL step is free |

So **no Dorayaki code is needed beyond E047**: Hong Kong is a PDAL pipeline (reproject to UTM 50N, optionally shift heights, write LAS 1.2 point format 3).
Writing HK 1980 Grid into the framer directly would need the International 1924 ellipsoid (the TM series is per ellipsoid) and the datum shift as well, which is
the part PROJ already does; not worth it at 1 m.

**Color** is the open question, as for Switzerland: if the 2020 LAS has no RGB (the viewer suggests it has none), Hong Kong needs orthophoto colorization
(experiment 3 below) from the Lands Department's imagery, with its own terms to check.

### Experiment: one Hong Kong sheet, end to end (run as E048)

**Done (E048)**: sheet 11-SW-8B (Central), downloaded by hfu in Brave; LAS 1.4 point format 6, **no RGB, no CRS record**, 9.9 M points
(about 22 points/m²), classes 1 to 6; PDAL to UTM 50N with `Z - 1.23` and a color per class; built in 11 s into 5.6 MB. Two IFC stands in place
with terrain off; the demo's terrain hid the ground in Central (stars' DEM has nothing deeper than z7 outside Japan). Fixed with a ground
model of the sheet: CEDD's 2020 DTM (0.5 m GeoTIFF, 7.5 MB a sheet, the same ordering portal), which agrees with the LiDAR's ground
class to 0.00 m at the median, as Terrarium tiles for the demo's `?dem=`. Details in EXPERIMENTS.md. The plan as proposed:

1. **hfu orders one 2020 sheet by hand** on the ordering portal (user type "Other Non-Government/ Private Party"; the CAPTCHA and the order are hfu's) and reads
   the terms shown at that point. Suggested sheet: **Central with the IFC tower** (sheet `11-SW-8B`, chosen; Tsim Sha Tsui is next to the Western Kowloon void): the densest high-rise
   frontage in the territory, glass towers with vertical faces for D11's walls, the harbour as a no-data edge, and elevated roads (the Central–Wan Chai
   bypass, the Kowloon-side flyovers) with undersides, the case the `bridge` fixture exists for. A second choice with a long bridge: **Tsing Ma Bridge** (Ma
   Wan), whose deck and towers stand far above water.
2. `pdal info --metadata` on the file: point format, RGB, classes, scale, the CRS VLR; density from the point count and the sheet's area.
3. PDAL: reproject to EPSG:32650, `Z - 1.23`, colorize from an orthophoto if there is no RGB, write LAS 1.2 point format 3.
4. `build:tiled hk-<sheet> utm50n <file>` with the Sasebo recipe; view in the demo at the sheet's centre.
5. Record density, splats and bytes per km², and how the towers and the underside of an elevated road look, as an experiment in EXPERIMENTS.md.

Decisions for hfu: whether to order a sheet (and which), and whether the ordering portal's terms allow tiles derived from it to be hosted on stars later (only
after ghk's design settles).

## Ranked shortlist of next experiments

Each experiment is small enough for one PR. The builder stays the same until experiment 2.

1. **Done (E047): one AHN tile from GeoTiles, end to end.** Rotterdam 37HN1_09 (176 MB), PDAL to UTM 31N, built in 27 s, viewed in the demo.
   Found: GeoTiles' RGB is 0 to 255 in 16-bit fields (scaled in PDAL); the colors look pale and cyan. Originally: (about 160 to 310 MB per sub-tile; hfu's go-ahead for the download). This takes the densest colored source
   (about 20 points/m², RGB and NIR, a city) through the whole path: PDAL turns LAZ 1.4 format 8 in RD New + NAP into LAS 1.2 format 3 in UTM 31N, then a one-off
   framer builds the tiles and the demo shows them. Why first: color is already in the data, so it tests reading, CRS and density without the colorization question.
   It also measures what D11 predicts for dense flat ground (splats per point, bytes per km²).
2. **Done for UTM (E047, as the `<zone>` argument rather than `--crs`).** Originally: **a parametric Transverse Mercator framer and `--crs` in `build:tiled`.** `jprcs.ts` becomes one preset of a TM function, tested against PROJ for JPRCS, UTM
   and TM35FIN. Why: it is the one code change every foreign source needs, it covers most national systems directly, and PDAL covers the rest. Nothing in the format
   changes.
3. **Orthophoto colorization on a Swiss land tile** (about 20 MB LAS zip plus about 14 to 90 MB of COG per km²). Why: it is the only way to color most of the world's
   lidar, and it puts roof and ground colors on walls and undersides. Look at a tile with buildings and a bridge, and compare a nadir-colored overhang with one colored
   by class. That says whether photo color is good enough, or whether Dorayaki needs a rule such as "a downward-facing splat takes the color of its class, not of the
   photo".
4. **3DEP EPT with NAIP color, read by range requests.** This tests building from a remote octree without downloading whole files, and a low density (2 to 4
   points/m²). The EPT reader works (checked); NAIP's access and licence still need checking. Why fourth: color must come from NAIP, and at that density z17 will look
   sparse.
5. **IGN LiDAR HD**, once its current download URLs and whether it has RGB are confirmed. It is the largest dense national programme, but the tiles are 0.5 to 2 GB and
   the colors are unconfirmed.
6. **Japan beyond Nagasaki**: Tokyo's 23-ward point cloud (needs a check by hand on G空間情報センター, which refused automated reads) and GSI's 点群データ (colored but
   sold; hfu's call on cost and terms). These need no CRS work, and Tokyo would put Dorayaki's bridge and overhang case into a dense city.
7. **Done (E048): Hong Kong, one CEDD 2020 sheet.** Next there: orthophoto color and the demo's terrain. As proposed (the section above): no code beyond E047 (PDAL to UTM 50N, heights shifted by 1.23 m); the sheet is ordered
   by hfu by hand on the CEDD portal (CAPTCHA). It tests a dense high-rise city with elevated roads, and probably orthophoto colorization.

Deferred: LAZ inside Node (until PDAL is the bottleneck), E57 (terrestrial and indoor scans, not map-scale), and per-country hosting (until one country-sized build
exists).

## Reproduce

E047 (Rotterdam) is in EXPERIMENTS.md with its PDAL pipeline and build command.

Samples are under `/Volumes/dorayaki/data/world/` (about 150 MB in all; not in the repository):

```sh
# 3DEP: a 300 m box of NC Edgecombe 2014 from EPT, written as LAS 1.2 point format 3 (7,160,628 B)
pdal pipeline /Volumes/dorayaki/data/world/3dep-edgecombe/p.json
# swissSURFACE3D tile 2615-1176 (zip 20,999,938 B) colored from SWISSIMAGE 2024 10 cm (13,917,097 B)
pdal pipeline /Volumes/dorayaki/data/world/swisssurface3d-2615-1176/color.json
# 3DEP resources that declare RGB: list the bucket with delimiter "/", then grep '"Red"' in each <name>/ept.json
```

## Sources read

- GeoTiles AHN: <https://geotiles.citg.tudelft.nl/tiles/html/25AZ1.html>, <https://geotiles.citg.tudelft.nl/AHN5_T/44CZ1_05.txt>
- swisstopo: <https://www.swisstopo.admin.ch/en/height-model-swisssurface3d>, STAC <https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swisssurface3d>
- USGS 3DEP: <https://registry.opendata.aws/usgs-lidar/>, `https://s3-us-west-2.amazonaws.com/usgs-lidar-public/` (listing and `ept.json`), <https://www.usgs.gov/3d-elevation-program/topographic-data-quality-levels-qls>
- IGN LiDAR HD: data.gouv.fr API `https://www.data.gouv.fr/api/1/datasets/655b12122591e7a83414199e/`
- Finland: <https://www.maanmittauslaitos.fi/en/maps-and-spatial-data/datasets-and-interfaces/product-descriptions/laser-scanning-data-5-p>, the `…-05-p` page
- Estonia: <https://geoportaal.maaruum.ee/eng/Spatial-Data/Elevation-data/Download-Elevation-Data-p664.html>
- New Zealand: <https://registry.opendata.aws/nz-elevation/>, <https://github.com/linz/elevation>
- Poland: <https://geoportal.gov.pl/en/data/lidar-measurements-lidar>
- NRW: <https://ckan-open-nrw.nrw.de/dataset/3d-messdaten-nw-geo-nrw>
- GSI: <https://www.gsi.go.jp/gazochosa/gazochosa61010.html>, <https://www.gsi.go.jp/kanri/kanri61007.html>
- Hyogo: <https://web.pref.hyogo.lg.jp/kk26/hyogo-geo.html>, <https://web.pref.hyogo.lg.jp/kk26/3dgeo.html>; PLATEAU: <https://www.mlit.go.jp/plateau/open-data/>
- Claimed only (search summaries): Denmark (Aalborg working paper, LAStools list), Environment Agency (data.gov.uk), PNOA (datos.gob.es, IDEE slides, REDIAM),
  ELVIS (NSW product specification, ACT planning page), Tokyo (metro.tokyo.lg.jp press releases).
