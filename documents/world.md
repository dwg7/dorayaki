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
4. **Shortlist** (reasons below): (1) one AHN tile from GeoTiles, colored, end to end; (2) a parametric Transverse Mercator framer and a `--crs` for
   `build:tiled`; (3) orthophoto colorization on a Swiss land tile, with a check of how walls and undersides get colored; (4) 3DEP EPT with NAIP color.

## Publishing Hong Kong (Central) with Dorayaki: published 2026-12-04

**State**: both archives are on Source Cooperative (`https://data.source.coop/smartmaps/foil4gr1/dorayaki/`, `dorayaki-hk-central.pmtiles` and `dorayaki-hk-central-dtm.pmtiles`) and
the place is listed on the site (`demo/src/places.ts`, `hk-central`, with the note below and the credit). Checked the same day by range
requests: sizes as in the table, metadata and all tiles (28 and 18) equal to the local upload copies. The whole files' hashes were not
computed here. What follows was written while preparing.

**Decisions** (hfu, 2026-12-04): hfu read the CEDD terms (the PDF bundled with the download) and **accepts the indemnity in clause 4**. Later the same
day (given in the orchestration session and relayed here): **prepare to publish Hong Kong as part of Dorayaki, without waiting for a separate Hong
Kong open-data effort**; this replaces the earlier "publish after that design settles". Each file's upload still needs hfu's go.

### Attribution

> Source: 2020 airborne LiDAR data (points) and its digital terrain model (terrain), [CEDD Spatial Data Portal](https://sdportal.cedd.gov.hk/),
> Civil Engineering and Development Department, Government of the Hong Kong Special Administrative Region. The Government owns the intellectual
> property rights in the data and in all copies ([terms](https://sdportal.cedd.gov.hk/templates/terms-and-conditions-of-use/tcu_en.html)) ·
> reprojected, colored by class and converted to Gaussian splat and terrain tiles by [Dorayaki](https://github.com/dwg7/dorayaki), an experiment,
> whose own contribution is [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/); that does not extend to the Government's rights. The
> Government's data may not be re-sold ([DATA.GOV.HK FAQ](https://data.gov.hk/en/faq), Q4)

The same text is in `demo/src/places.ts` (`hk-central`). It is in both archives' metadata (as HTML). Checked in the local demo: it shows in the map's attribution when the splat archive is read; a second,
separate credit from the DEM archive was not seen there, so the one text names both. A page or listing that republishes the files must carry it too.

### Against the terms' wording, and what could not be confirmed

- Clause 4 requires: compliance; the Government identified as the source; **its ownership of the intellectual property acknowledged in the data and
  all copies, including copies on other websites**; and the indemnity. The text above does the second and third; the indemnity is accepted.
- **Clause 4 lists "browse, download, distribute, reproduce, hyperlink to and print"; it names no right to modify or adapt.** No wording in the terms
  permits or forbids derived works (the only "edit" is the Government's own right, clause 9). Our tiles are a transformation of the data
  (reprojected, merged into splats, recolored; a resampled terrain). Whether that counts as permitted reproduction and distribution is **not
  confirmed**; asking CEDD (admin_svygis@cedd.gov.hk) would settle it (see the decision below). The same holds for the CC0 on our contribution: it covers only what is ours.
- The terms may change without notice (clause 7); read here as bundled with the downloads of 2026-11-30 and 12-01.

### Practice elsewhere, and the decision to publish without asking CEDD (2026-12-04)

**Decision** (hfu, 2026-12-04, given in the orchestration session and relayed here): **proceed toward publication without asking CEDD.** The upload
itself still needs hfu's go for each file. Each source below was opened and read the same day.

- **DATA.GOV.HK's FAQ**, Q4 (<https://data.gov.hk/en/faq>): except re-sale of the data, there is no restriction on its uses so long as users comply
  with the terms of DATA.GOV.HK and related websites. CEDD's LiDAR is listed there as `hk-cedd-csu-lidar`, whose note points to the CSDI Portal (the
  catalog record gives no license id and `isopen: false`). Our files came from CEDD's own portal; that the FAQ governs them is a reading, not stated.
- **Used or re-published**: Zenodo record 13311916 publishes annotated point clouds and an `original_data.zip` under CC BY 4.0, saying the data is the
  Government's. Esri China (Hong Kong) offers a 5 m DSM converted from the 2020 survey on ArcGIS Online
  (<https://www.arcgis.com/home/item.html?id=aec73d5d4dbe4c599c93b5d3070b6e10>), pointing to the GeoData Store's terms; whether it has a separate
  arrangement is unknown. `seichris/open-bike-computer` pull 942 (merged) keeps 5 m terrain tiles made from CEDD's 0.5 m DTM, noting that the terms
  list copying and distribution, not adaptation, and deciding to use it on the reading that processing is covered.
- **Cautious**: `mapterhorn/mapterhorn` pull 218 (closed) declined the 0.5 m DTM because the terms can change without notice and because of the
  indemnity; adaptation was not the point raised. `TecnaGamer/BeamNG.Earth` pulls 1104 and 1105 (merged) do use the data, reading the DATA.GOV.HK and
  CSDI terms as allowing redistribution with attribution, but **keep everything derived from it out of their sharing paths** for the same two reasons.
- **Limit**: other people's practice is not a grant of permission. The terms we accepted still name no right to modify or adapt.

### How it looks, and the note to publish with it

Checked in the local demo with the upload copies (`/Volumes/dorayaki/data/world/e048/view-publish-copy.jpg`, zoom 14.9): the sheet stands alone on a
dark, flat plane, with a dashed line around the data's bounds; no basemap shows outside Japan; colors are one per class.

The note published with it (the card's and the panel's summary and note on the site):

> Central, Hong Kong: one map sheet (750 x 600 m, 11-SW-8B) of the 2020 airborne LiDAR survey, an experiment. **The colors are placeholders by
> point class** (ground, vegetation, buildings and unclassified), not photographs. **Outside this sheet there is no data**: the terrain is drawn flat
> at 0 m, so the hills and city around it are missing; under buildings the ground is interpolated. Heights are shifted to approximately mean sea
> level. Not for surveying, planning or navigation.

### Files uploaded (prepared for たいる)

| path on aalto | bytes | SHA-256 |
| --- | ---: | --- |
| `/Volumes/dorayaki/data/world/upload/hongkong/dorayaki-hk-central.pmtiles` (splats: MLT, z6 to z17, 28 tiles) | 5,598,249 | `5447d976ff38a900e0cb6a2b82b90bb028cb981937464d846666bc294a7c4c13` |
| `/Volumes/dorayaki/data/world/upload/hongkong/dorayaki-hk-central-dtm.pmtiles` (terrain: Terrarium PNG, 512 px, z8 to z16, 18 tiles) | 344,582 | `1f427291fa2f92be3c913982d5a91ca767231afe7c1761ffdc4cccec13ff244e` |

`SHA256SUMS` beside them. Both are the E048 builds with the attribution in the metadata (and, for the splats, the vertical datum text corrected to say
the heights were lowered 1.23 m). The client takes both: the splat archive as the tileset and the DEM archive as its terrain (E052, `?dem=`).
Read from Source Cooperative by the site since 2026-12-04.

## Publishing Rotterdam: terms, attribution and the file (2026-12-04; published)

**State**: on Source Cooperative (`https://data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-ahn-37hn1.pmtiles`) and on the site since 2026-12-04; size, metadata and 8 sampled
tiles checked equal to the local upload copy. On 2026-12-06 the whole file was checked too: the host's multipart ETag equals the one computed from
the local copy with 8 MiB parts (109 parts). What follows was written while preparing.

Overseas tilesets are to go to Source Cooperative (`smartmaps/foil4gr1`) as PMTiles read directly by the client, Rotterdam first. Each upload
needs hfu's go.

### Terms, re-read 2026-12-04

| what | license as stated | where |
| --- | --- | --- |
| AHN5 point cloud (original, 2023 and 2024) | the 37HN1 page's table says **"Het Waterschapshuis, CC-BY"**; its footnote says the point cloud is public domain; the AHN registry and DSM/DTM datasets on data.overheid.nl are CC0 | `https://geotiles.citg.tudelft.nl/tiles/html/37HN1.html`; data.overheid.nl package search |
| aerial photographs (the colors) | CC BY 4.0 (Beeldmateriaal Nederland) | the same page; data.overheid.nl "Luchtfoto Beeldmateriaal … open data" |
| GeoTiles' colored sub-tiles | "a new product created by GeoTiles"; its "index and derived products (spatial index, colored point clouds, sub-tiles, etc.) are copyright GeoTiles and are distributed under the CC BY 4.0 license"; it asks users to confirm the license with the source | the 37HN1 page and `https://geotiles.citg.tudelft.nl/` |

Not confirmed: a license statement for the AHN5 LAZ on ahn.nl itself (its pages gave none to a script). The statements on the point cloud differ
(CC BY, public domain, CC0 for derived datasets); **crediting all three under CC BY 4.0 satisfies each of them**. This corrects the "points
public domain" in the sources table above for AHN5.

### Attribution to display, and the license of the tiles

**hfu's decision (2026-12-04): Dorayaki's tiles are offered under CC0 1.0**, with the sources credited, as hfu has done before with products made
from CC BY data: this work is an experiment. CC0 waives only our own rights in what we made; it cannot waive the sources' terms, so the credit
travels with the tiles and the inputs stay under CC BY 4.0.

> Sources: [AHN5](https://www.ahn.nl/), Het Waterschapshuis · colors from [Beeldmateriaal Nederland](https://www.beeldmateriaal.nl/) aerial photos ·
> colored point cloud by [GeoTiles](https://geotiles.citg.tudelft.nl/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)) · cropped,
> reprojected and converted to Gaussian splat tiles by [Dorayaki](https://github.com/dwg7/dorayaki), an experiment, whose own contribution is
> [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)

It is in the upload copy's PMTiles metadata (`attribution`, as HTML). A client reading the archive directly should show it; one with a TileJSON
or a hand-written source must carry the same text. **Hong Kong the same way** (CC0 for our own work, the source named), when it is published:
CEDD's terms still require the Government to be identified and its intellectual property acknowledged on every copy, so the credit there says
that too, and CC0 does not cover the Government's rights.

### The file uploaded (prepared for たいる)

| path on aalto | bytes | SHA-256 |
| --- | ---: | --- |
| `/Volumes/dorayaki/data/world/upload/rotterdam/dorayaki-ahn-37hn1.pmtiles` | 912,013,215 | `844ffef5234878e2fb3757cfac370bf2dfc10c442ba7ae6a56f79c90db033750` |

MD5 `6354b93f98fdd529617c19b4ebfa875b`; `SHA256SUMS` beside it. PMTiles v3, tile type 6 (MLT), zooms 6 to 17, 1,312 tiles, bounds
4.4412, 51.8646, 4.5181, 51.9239. It is the E047 sheet build with only the metadata's attribution changed (the tile data checked
identical). It contains sub-tile 37HN1_09, so the single sub-tile archive is not needed. **No DEM to upload**: on this flat sheet stars'
DEM or upstream Mapterhorn serves (E048's measurements). The site reads it over HTTP ranges (E052; Source Cooperative answers them with CORS).
## Publishing Bern: uploaded 2026-12-06

**State**: both files are on Source Cooperative (`https://data.source.coop/smartmaps/foil4gr1/dorayaki/`), uploaded with the owner's go at
11:25 JST on 2026-12-06 and checked: size, the host's ETag equal to the local files' (multipart for the splats, MD5 for the terrain), a
range request answered 206 with CORS. The site lists the place `bern` once the pull request that adds it is merged.

- Terms, read 2026-12-06 ([swisstopo, terms for free geodata](https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices),
  published 2022-08-26, version 1.3.2021): use, distribution, processing and commercial use are allowed; naming the source is
  mandatory, "©swisstopo" among the accepted forms. The page also points to the general terms of the Federal Spatial Data
  Infrastructure (geo.admin.ch/terms-of-use), which were not read. No indemnity and no restriction on re-publication on that page.
- Credit in both archives: "Source: ©swisstopo (swissSURFACE3D 2023 lidar, SWISSIMAGE 2024 orthophoto; terms) · colored from the
  orthophoto, reprojected and converted to Gaussian splat and terrain tiles by Dorayaki, an experiment, whose own contribution is
  CC0 1.0" (with links).

| file in `data/world/upload/bern/` | bytes | SHA-256 |
| --- | ---: | --- |
| `dorayaki-bern-2600-1199.pmtiles` (splats, z6 to z17) | 27,382,107 | `9744068bfb44cdc5afca7277d8e5cf6d3216c4a4a94e3d564e6ded4802b71e4d` |
| `dorayaki-bern-2600-1199-dtm.pmtiles` (terrain, Terrarium PNG, z8 to z16, 29 tiles) | 2,145,123 | `d3418e9989395297fc27bfef170cb7c0eb76bc048cd765a8b8868bf621521e14` |

The splat archive's metadata was cut to a summary before upload (it named local paths); its tiles are unchanged. Built with `scripts/world/bern/build.sh`; the 67 splat tiles are byte-identical to E062's local build. The terrain was made again from
the points: the same grid as E062's, a few cells different by up to 1 m (PDAL), so 27 of its 29 PNG tiles differ.

Proposed note to publish with it: one 1 km² sheet of Bern, an experiment; colors from an aerial photograph taken a year after the
laser scan; what lies under bridges, canopies and eaves carries the color of what is above; walls are thinly sampled and speckled;
the river is mostly without data; outside the sheet the ground is drawn flat at 530 m. Not for surveying or navigation.

## Sources

Columns: what Dorayaki needs. "pts/m²" is the source's density, all returns unless noted. The **evidence** column says how each row was established.

| source | coverage | density | RGB | classes | format | CRS (horizontal + height) | license | download | evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Netherlands, AHN5 via GeoTiles** (TU Delft re-publication) | Netherlands (AHN5 flown 2023 to 2025) | 19.8 (tile `44CZ1_05`) | **yes, RGB + NIR**, from the aerial photo nearest in date ("may be years off") | ASPRS 1, 2, 6, 9, 26 in that tile | LAZ 1.4, point format 8, with `.lax`; sub-tiles 1 x 1.25 km with 25 m overlap | EPSG:7415 = RD New (28992) + NAP (5709) | points public domain, photo CC BY 4.0, the colored product is "remixed by GeoTiles, CC-BY" | per tile over HTTP, e.g. `https://geotiles.citg.tudelft.nl/AHN5_T/44CZ1_05.LAZ` (157,184,053 B) | **checked**: lasinfo report `…/AHN5_T/44CZ1_05.txt`, HEAD; license **page** (tile page 25AZ1) |
| Netherlands, AHN official (PDOK, ahn.nl) | Netherlands | not found | not found | not found | LAZ; COPC claimed | RD New + NAP | CC0 for the rasters (**page**); point clouds not confirmed | PDOK | **claimed** |
| **Switzerland, swissSURFACE3D** | Switzerland and Liechtenstein "since 2024"; renewal 2024 to 2029 | page: min 15, mean 25 to 40 (2024+), min 5 (older); the one tile read: 1.8 M points/km², 68 % water class | **no** (point format 1) | 1, 2, 3, 6, 9, 17 in that tile | page: COPC LAZ 1.4 (2024+), LAS 1.2 older; **the 2024 tile read is a zipped LAS 1.2, point format 1, no CRS record** | LV95 (EPSG:2056) + LN02 | STAC says `proprietary`; terms of use not read; the sample zip is "test purposes only" | STAC API per 1 km tile: `https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swisssurface3d/items` | **checked** (tile `2615-1176`, 20,999,938 B zip, 50,797,435 B LAS); density and license **page** |
| Switzerland, SWISSIMAGE 10 cm (to color the above) | Switzerland | n/a | orthophoto | n/a | COG per 1 km tile, 0.1 m and 2 m | LV95 | as above | STAC, e.g. `…/swissimage-dop10_2024_2615-1176_0.1_2056.tif` (13,917,097 B) | **checked** |
| **USA, USGS 3DEP** (`usgs-lidar-public`, EPT) | USA, 2,297 EPT resources (projects) | QL2 ≥ 2, QL1 ≥ 8 (**page**); about 3.6 measured in a 300 m box of NC Edgecombe 2014 (Web Mercator area corrected by cos² of latitude) | **mostly no**: 2 of 41 sampled resources declare RGB; Edgecombe's RGB is (0, 1280, 52736) on every point | ASPRS | EPT (LAZ nodes, octree); COPC on Planetary Computer (**page**) | EPT: EPSG:3857, heights not stated in `srs`; original LAZ: per project, typically UTM + NAVD88 (**claimed**) | US public domain (**claimed**; not read) | anonymous HTTP range reads: `https://s3-us-west-2.amazonaws.com/usgs-lidar-public/<name>/ept.json` | **checked** (bucket listing, 41 `ept.json`, PDAL read of one box) |
| **France, IGN LiDAR HD** | metropolitan France and overseas except Guyane, "by 2026" (**page**, data.gouv.fr) | ≥ 10 pulses/m² (≥ 5 above 3,200 m) | not confirmed (a third-party viewer shows none) | 11 classes: 8 ASPRS + 3 custom | COPC LAZ 1.4, 1 x 1 km tiles, "500 MB to 2 GB" a tile | Lambert-93 + IGN69 (**claimed**, from file names `…_LAMB93_IGN69`) | Etalab 2.0 (**claimed**) | cartes.gouv.fr (a JavaScript app); the old OVH storage URL now answers 401 | **page** (data.gouv.fr API) and **claimed** |
| Denmark, DHM Punktsky | Denmark | 4 to 6 (2023 update) | yes (**claimed**, one working paper) | yes (**claimed**) | LAZ, 1 km tiles in 10 km packages | ETRS89 UTM32 (EPSG:25832) + DVR90 (**claimed**) | open (**claimed**) | Dataforsyningen (pages not reached: 404) | **claimed** |
| England, Environment Agency National LIDAR Programme | England | not found | not found | not found | LAZ in 5 km zips, OS grid | British National Grid (OSGB36) + ODN (**claimed**) | Open Government Licence (**claimed**) | Defra Data Services Platform | **claimed** |
| Spain, PNOA-LiDAR (CNIG) | Spain; 2nd coverage 2015 to 2021, 3rd 2022 to 2026 | 0.5 (1st), > 1 (2nd), 1.5 (Andalusia 2020 to 2021) | yes, **claimed**: "RGB from PNOA orthophotos of 25 or 50 cm" | yes | LAZ, 2 x 2 km | ETRS89 UTM + orthometric (**claimed**) | CC BY 3.0 ES on a 2019 slide; current license not read | CNIG download centre (form) | **claimed** |
| Poland, GUGiK | Poland | 4 to 20 (12 in cities) | "can also be assigned RGB" (**page**, geoportal.gov.pl) | yes | LAS / LAZ per sheet | PL-1992 or PL-2000, not confirmed | free "for any purpose" (**page**) | per sheet from the geoportal | **page** |
| Germany, NRW 3D-Messdaten | North Rhine-Westphalia | 4 to 10, more in forest (**page**, metadata) | not stated (point format 1 suggests none) | yes | LAZ, LAS 1.2 point format 1 | ETRS89 UTM32 + DHHN2016 (**claimed**) | dl-de/zero-2.0 (**claimed**) | opengeodata.nrw.de | **page** (CKAN metadata) |
| Finland, NLS laser scanning 5 p | Finland | ≥ 5 | not stated | ASPRS 2, 3, 4, 5, 7, 12, 15, 16, 17 | LAZ 1.2 (2020 to 2023), 1.4 (2024+), 1 km blocks | ETRS-TM35FIN (EPSG:3067) + N2000 | **not open**: a fee per km² and terms to accept | MapSite file service | **page** |
| Finland, NLS 0.5 p | parts of Finland | 0.5 (thinned from 5 p) | not stated | as 5 p | LAZ | as 5 p | CC BY 4.0, with processing fees per sheet (**page**) | MapSite file service | **page** |
| Estonia, Maa- ja Ruumiamet | Estonia, about a quarter re-scanned each year | not found | not found | not found | raw lidar per map sheet; format not stated | L-EST97 + EH2000 (**claimed**) | free; open-data terms (**page**, terms not read) | geoportaal.maaruum.ee, by map-sheet number | **page** |
| New Zealand, LINZ | most of New Zealand by region | not found | not found | yes | point clouds on OpenTopography; the AWS bucket `nz-elevation` has **no point clouds** ("not included in the initial release") | NZTM2000 (EPSG:2193) + NZVD2016 (**claimed**) | CC BY 4.0 (**page**, for the DEMs) | OpenTopography per dataset | **page** |
| Australia, ELVIS (Geoscience Australia; states) | patchy, by project (e.g. all of the ACT, NSW) | NSW spec: ≥ 4 | not found | yes | LAZ 1.4 (NSW), LAS 1.4 (ACT) | GDA2020 MGA zones + AHD (ACT also ellipsoidal and AVWS) | CC BY 4.0 for the ACT; CC BY 3.0 AU and 4.0 conflict for NSW marine | elevation.fsdf.org.au (a JavaScript app) | **claimed** |
| **Japan, GSI 点群データ** (国土地理院) | about 15,000 km² as of 2025-11-28 (Hokkaido Oshima and Hiyama, the Iwate and Miyagi coast, Noto, Chuetsu, …); more planned for spring 2026 | not stated | **yes**: "color information" and simple classes (ground, water, other) | ground, water, other | not stated; 3rd-order mesh (about 1 km) units | not stated (JGD2011 assumed, **claimed**) | **sold**: 13,900 yen a 2nd-order mesh (about 10 km), USB, from the Japan Map Center; redistribution terms not read | `https://net.jmc.or.jp/mapdata/3d/tengun.html` | **page** (gsi.go.jp press release of 2025-11-27) |
| Japan, Tokyo (東京都デジタルツイン) | the 23 wards (published 2024-10-31), Tama and the islands | 55 (airborne `lp`, one mesh at Akihabara, measured) | **yes** (every point) | 1, 2 and a few 3 | LAS 1.2, point format 3, one zip per survey mesh of about 400 x 300 m | JGD2011 zone IX (coordinates checked) | **CC BY** (the dataset page `tokyopc-23ku-2024`, checked by hand 2026-12-06) | `https://gic-tokyo.s3.ap-northeast-1.amazonaws.com/2024/dig/lp/<mesh>.zip`, downloads directly | **measured**: Ueno to Akihabara (datasets.md) |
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
| false color by class, height or normal | hfu's false-color-by-class idea; color by tilt is already prototyped in the demo | no imagery, no license question; not a photo look | demo prototype only |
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
**The whole sheet 37HN1** (31.25 km², E047, 2026-12-03): 912 MB, 29.2 MB/km² for all zooms, so about 1.0 TB for the Netherlands' land at that rate
(arithmetic; still a city sheet).

Measured before: Sasebo on the production recipe, 359 MB for 32 sheets (about 17 km², half sea), and 01JE with the forest at z17, where z17 averaged 1.6 MB a tile
(15.93 GB / 9,899 tiles; the whole archive 18.14 GB, 1.14 times z17). If a country's land averaged 1.6 MB a z17 tile and 1.14 times that for all zooms, that is
about 1.8 TB for the Netherlands (about 34,000 km² of land at 52°: 52 MB/km²) and about 22 TB for metropolitan France (about 550,000 km² at 46°: 40 MB/km²). These figures assume Sasebo's terrain and recipe and are meant
only as a scale. The stars host and its single-file upload (the 18 GB archive took 26 to 73 minutes) are built for prefecture-sized archives, so a country would need one
archive per region or another host. The 3D Tiles comparison in datasets.md holds per point and is not repeated here.

### 6. Licenses

CC0, public domain, CC BY 4.0, OGL, Etalab 2.0 and dl-de/zero all allow re-publishing derived tiles with attribution (`DORAYAKI_ATTRIBUTION`). Points to settle
before hosting anything from them:

- **GeoTiles' colored AHN** is a CC-BY remix: credit AHN, Beeldmateriaal and GeoTiles.
- **swisstopo**: the STAC license field says `proprietary`, but its terms of use for free geodata (read 2026-12-06, E062) allow use,
  distribution, processing and commercial use with the source named.
- **Finland 5 p** and **GSI's 点群データ** are sold (a fee per km² or per mesh). Redistribution of tiles derived from them is not established.
- **PNOA**: CC BY 3.0 ES on a 2019 slide; check the current license.

## Hong Kong: CEDD's airborne LiDAR (added 2026-11-30)

hfu asked for Hong Kong to be measured against the same yardstick as AHN, as the point-cloud arm of ghk. ghk itself (a harvester, a catalogue and basemap PMTiles
for Hong Kong's open data) is a separate track, paused as of 2026-12-04. **The Central sheet is published since 2026-12-04** (see "Publishing Hong Kong" above).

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

Decided since (2026-12-04): a sheet was ordered and built (E048), and published ("Publishing Hong Kong" above).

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
3. **Done (E062): orthophoto colorization on a Swiss land tile** (Bern). Far better than class colors; the error is points covered by
   something higher (bridge decks), not downward faces, which an airborne scan hardly holds. As proposed: **Orthophoto colorization on a Swiss land tile** (about 20 MB LAS zip plus about 14 to 90 MB of COG per km²). Why: it is the only way to color most of the world's
   lidar, and it puts roof and ground colors on walls and undersides. Look at a tile with buildings and a bridge, and compare a nadir-colored overhang with one colored
   by class. That says whether photo color is good enough, or whether Dorayaki needs a rule such as "a downward-facing splat takes the color of its class, not of the
   photo".
4. **3DEP EPT with NAIP color, read by range requests.** This tests building from a remote octree without downloading whole files, and a low density (2 to 4
   points/m²). The EPT reader works (checked); NAIP's access and license still need checking. Why fourth: color must come from NAIP, and at that density z17 will look
   sparse.
5. **IGN LiDAR HD**, once its current download URLs and whether it has RGB are confirmed. It is the largest dense national programme, but the tiles are 0.5 to 2 GB and
   the colors are unconfirmed.
6. **Japan beyond Nagasaki**: Tokyo's 23-ward point cloud is **done for Ueno to Akihabara** (27 meshes, datasets.md; CC BY, checked by hand). GSI's 点群データ (colored but
   sold; hfu's call on cost and terms) remains. Neither needs CRS work.
7. **Done (E048): Hong Kong, one CEDD 2020 sheet.** Next there: orthophoto color and the demo's terrain. As proposed (the section above): no code beyond E047 (PDAL to UTM 50N, heights shifted by 1.23 m); the sheet is ordered
   by hfu by hand on the CEDD portal (CAPTCHA). It tests a dense high-rise city with elevated roads, and probably orthophoto colorization.

Deferred: LAZ inside Node (until PDAL is the bottleneck), E57 (terrestrial and indoor scans, not map-scale), and per-country hosting (until one country-sized build
exists).

## Reproduce

Published and prepared sheets rebuild with `scripts/world/{rotterdam,hong-kong,bern}/` (the head of each `build.sh`). On 2026-12-06
Hong Kong's was run: its splat tiles and its terrain archive came out byte-identical to the published ones (the splat archive's
metadata differs in the name and in the vertical datum text, which was edited by hand before publishing). Rotterdam's was not run.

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

## Publishing New York: terms, attribution and the files (2026-12-15; published)

**State**: on Source Cooperative (`https://data.source.coop/smartmaps/foil4gr1/dorayaki/`, `dorayaki-nyc-midtown.pmtiles` 114,903,600 B and
`dorayaki-nyc-midtown-dtm.pmtiles` 6,757,269 B), uploaded with the owner's go. Served sizes and ETags equal the local upload copies.

**What it is**: nine tiles of the 2017 NYC Topobathymetric LiDAR (Midtown East, Manhattan), colored from the spring 2018 orthoimagery
fetched from the New York State image server.

**Terms, as read on 2026-12-15** (they do not all agree):

- Points: NYC Open Data. The city's Open Data Law (Admin. Code 23-502) asks for public data sets without license requirements or
  restrictions on use (read from a search result, not the current code text). The LiDAR's own metadata states only public access.
- Colors: the city's [aerial imagery metadata](https://github.com/CityOfNewYork/nyc-geo-metadata/blob/main/Metadata/Metadata_AerialImagery.md)
  states CC BY 4.0, lists the 2018 flight and names the state program as its source.
- The state's [orthoimagery FAQ](https://gis.ny.gov/orthoimagery-faqs) and image service state no terms. The city's own 2018 tile service
  points to the NYC.gov Terms of Use ("All rights are reserved"). That the city's and the state's 2018 images are one flight is likely, not
  stated.

**Decision** (owner): publish on the basis of the city metadata's CC BY 4.0, crediting both the state and the city. No inquiry was sent to
either. Our own contribution is CC0 1.0, which does not waive the sources' terms.

**Attribution to display**: as in the archive's metadata and `NEW_YORK` in `demo/src/places.ts`.
