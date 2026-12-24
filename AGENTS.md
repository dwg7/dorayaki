# AGENTS.md

## Project

Dorayaki is an experimental implementation for carrying and rendering
fully three-dimensional surfels in conventional two-dimensional map tiles.

Repository:

- https://github.com/dwg7/dorayaki

Dorayaki is an implementation experiment, not yet a specification.

## Core idea

Use conventional two-dimensional tile addressing while preserving a fully
three-dimensional surfel distribution inside each tile.

In short:

> Horizontal addressing uses tiles. Tile contents use surfels.

The tile contents must not be constrained to a single-valued height field.
Multiple surfels may occupy the same horizontal position at different
heights and orientations.

The representation must be able to preserve:

- vertical surfaces;
- overhangs;
- downward-facing surfaces;
- bridges and their undersides;
- floating objects; and
- multiple vertical layers at the same horizontal position.

## Current state

The first proof of concept (encode, frame, decode and render synthetic tiles in MapLibre GL JS) was
reached early. The work now is on real point clouds: tilesets built tile by tile and published, tile
selection and loading, rendering, camera tours, and other tile grids (EqualTiles). `README.md` says what
has been demonstrated, `EXPERIMENTS.md` what was measured, `documents/decisions.md` what was decided.

## Working method

This project follows an experimental loop:

1. implement the simplest complete path;
2. run it on explicit fixtures;
3. observe a concrete limitation;
4. change one major design choice at a time;
5. compare with the previous implementation; and
6. retain or revert the change based on evidence.

Do not design the final wire specification in advance.

Do not introduce an optimization solely because it is likely to be useful.
Introduce it only after the naive implementation exposes the relevant
problem, except where the optimization is essentially free and does not
complicate the data model.

## Representation

A tile holds a Surfel Block version 6: splats of 12 bytes each (`documents/format.md`). Add a field,
compression or a new layout only when a demonstrated problem justifies it.

## Level of detail

Level of detail is the normal tile zoom hierarchy. Intra-tile progressive refinement is optional and must
not be required by the format or decoder. Do not create competing mandatory LOD mechanisms at both the
tile hierarchy and intra-tile levels.

## MapLibre Tile integration

MapLibre Tile is the intended frame envelope for the Surfel Block.

Treat the initial frame tag and byte layout as experimental. Do not claim
that they are assigned or standardized MLT values.

Keep these concerns separable:

- Surfel Block encoding and decoding;
- wrapping and extracting the block as an MLT frame; and
- rendering decoded surfels.

A Surfel Block encoder and decoder must be testable without MapLibre GL JS.

An MLT embedding test must verify that:

- the frame can be found and decoded;
- it can coexist with other frames;
- an unknown frame can be skipped by its declared length; and
- malformed lengths are rejected safely.

Do not modify the upstream MapLibre Tile implementation.

## PMTiles

PMTiles is the archive of a built tileset. Tiles served as z/x/y over HTTP and PMTiles read directly use
the same Surfel Block decoder.

## Browser implementation

Use TypeScript. The renderer is a MapLibre GL JS `CustomLayerInterface` with `renderingMode: "3d"` on
WebGL2. Do not modify MapLibre GL JS internals.

Preserve the separation between:

- tile selection and loading;
- Surfel Block decoding;
- GPU resource creation; and
- MapLibre custom-layer lifecycle.

## Synthetic fixtures

Synthetic fixtures (`src/fixtures/`) are `plane`, `bridge` (ground, deck, underside, supports),
`overhang`, `boundary` (geometry across tile boundaries) and toy Gaussians. The `bridge` and `overhang`
fixtures are architectural tests: if they cannot be represented and viewed correctly, the implementation
has degenerated into a height field.

Fixtures must be deterministic and reproducible from source code. Do not commit large opaque binary
fixtures without also retaining the code that generates them.

## Validation

Every change should keep the shortest relevant validation path working.

At minimum, maintain automated tests for:

- encode/decode round-trip;
- zero-surfel blocks;
- one-surfel blocks;
- malformed or truncated input;
- invalid record count or byte length;
- MLT frame wrapping and extraction; and
- preservation of multiple z values at the same x/y position.

Keep the exact working commands in this file. CI (`.github/workflows/ci.yml`) runs `typecheck` and `test`
on every pull request and on `main`.

Current working commands (Node.js 22 or later):

```sh
npm install
npm run typecheck   # tsc --noEmit over src/, test/, scripts/, demo/src/
npm test            # clears build-test/, tsc into it, then node --test
npm run build       # tsc src/ into dist/
npm run demo:tile   # write demo tiles (demo/tiles/{bridge,overhang,boundary,toy-gs}/18/x/y.mlt)
npm run demo:build  # demo:tile + esbuild bundle of demo/src/main.ts
npm run demo        # demo:tile + bundle + serve http://127.0.0.1:8000/demo/
npm run site        # rebuild the GitHub Pages site in docs/ (commit the output)
node scripts/thumbs.mjs [name ...]   # the entry page's pictures (demo/thumbs/*.jpg), views of the published site in headless Brave
npm run equaltiles:build -- <file.las[,...]> <zone: utm18n, ...; 1 to 19 is a Japanese plane zone> <out dir> <name> [min order 9]   # E069 to E072 (experiment; DORAYAKI_NOCOLOR=drop, DORAYAKI_Z17_WIDTH): splats on EqualTiles (HEALPix face) tiles, orders 15 down, one PMTiles per face (`face{f}.pmtiles`) and `index.json`, the catalog of EqualTiles SPEC.md (authalic latitude unless DORAYAKI_EQ_LATITUDE=geodetic) that the viewer opens (`?fixture=`, demo/src/places.ts), and `bundle.equat`, the same in one file (D38; DORAYAKI_EQ_OUTPUT=faces|equat|both)
npm run equaltiles:take -- <bundle dir> <out dir> [from order 13]   # E087: the tiles of those orders out of a face bundle, for `EQ_PHASE=pyramid` when the shards are gone
npm run measure:walls     # E083: the inferred walls of the synthetic fixtures against their true walls; in build:tiled, DORAYAKI_INFER_WALLS=1 adds them (DORAYAKI_INFER_WALL_COLOR=near|flat; off by default; documents/inferred-walls.md); measure:quality ... <dir> 17 17 --inferred compares views without and with them
npm run measure:codec     # encode/decode timing in Node (bridge, Numazu tiles)
npm run measure:quality -- <tileset dir> <ref zoom> <cand zoom|mixed> [<cand dir>] [--views lng,lat,zoom,bearing,pitch;...] [--out dir]  # E012: software-render both from fixed cameras, print holes/color/depth differences, optional PNGs
npm run color:stats -- <index.json> <zips dir> <out.json> [--reference sasebo-si_saza-chou] [--per-project 12] [--extend <table.json>] [--projects a,b] [--min-mb 20] [--max-mb 300]   # E033: per-project Lab statistics by height class from sampled sheets, and the sheet-to-project map: the table DORAYAKI_COLOR_MATCH takes; E045: --extend keeps a table's projects as they are and adds the missing ones (a new stage), --max-mb 500 for the dense 2022 projects (Nagayo, Nagasaki city)
npm run measure:flight -- <shots.json> [--height px] [--dt s] [--dem-cache data/dem]   # E031: the tour's flight log before it plays: speed, acceleration, jerk, bearing and pitch rates, lowest height, cuts; E053: over the ground with --dem-cache (without it a change of the gaze's height reads as the camera moving)
npm run measure:framing -- <tileset dir> <shots.json> <targets.json> [--range 1500] [--log from:to:step]   # E053: where standing targets ({name: {at, radius_m}}) appear in the frame as the tour plays
npm run serve:throttled -- <archive.pmtiles> [--port 8090] [--mbps 4] [--latency 0.1] [--slots 0] [--log out.jsonl]   # E050: the archive as z/x/y over one slow link shared by the responses in flight (HTTP/1.1, 127.0.0.1 only), for loading tests without the origin; scripts/e050-pan.js holds the measured camera moves, scripts/e050-view.js one ordinary viewing for the origin
npm run pack:dem -- <tiles dir> <out.pmtiles> [--attribution "..."]   # E052: ground-dem.py's Terrarium tiles into one PMTiles archive; a tileset or `?dem=` address ending in .pmtiles is read by the page with range requests (serve:throttled answers them at /archive.pmtiles)
npm run simulate:selection -- <archive.pmtiles> [--budget 40] [--size 1024x768] [--batch 0] [--guess mean]   # E056, E060 (how an unloaded tile is counted: mean, high-default, high, p90, max, exact): replays the budgeted selection off the browser with an archive's tile sizes (directories only): does it take back detail it has loaded; in the browser, scripts/e056-churn.js runs fixed camera moves and reads dorayaki.churn (`?measure=1`)
npm run pack:sizes -- <archive.pmtiles> <out.sizes>   # E061 (prototype): every tile's size from the directories, for the demo's `?sizes=<url>`
npm run simulate:loading -- <archive.pmtiles>   # E066: a long pan replayed off the browser with the archive's real tile sizes under three loading policies (nearest first, coarse first, coarse first with a kept cover): holes, bytes, time to settle
npm run measure:entropy -- <tiles dir of one zoom> [sample]   # E041: bits a splat if entropy coded (deflate, brotli, columns), lossless against version 6
npm run video:plan -- <shots.json> <out plan.json> [--seconds 60] [--fps 30] [--segments from-to:seconds,...]   # E039: the tour second of each video frame (faster where little happens, slower in turns), whole or in clips
npm run video:frames -- <out dir> [--port 8010]   # E039: the receiver of the demo's frame renderer (?render=<plan.json>&shots=...); scripts/shots/shipyards-video.py joins the clips (documents/demo.md)
npm run shots:poi-tour -- <route.json> <out shots.json>   # E037: a tour past an ordered list of points of interest (scripts/shots/*.route.json; names from node scripts/shots/pois.mjs <w> <s> <e> <n>), heights from the hosted tileset
npm run lint:tour -- <tileset dir> <shots.json> [--size WxH] [--mbps a,b] [--latency s] [--parallel n] [--start lng,lat,zoom,bearing,pitch] [--ground dem|none] [--dem-cache data/dem] [--json out.json]   # E028, E044: the tour linter: tiles a tour wants and when (three fetch policies on one link, the wait before playing), then every 0.1 s the camera's clearance over the D32 ground and the data edge (look-at on land without data, the frame's land without data; the sea left out); exit 1 on an error. DEM tiles cached under data/dem; Pillow with WebP
npm run plan:compile -- <plan.json> <out shots.json> [--size WxH] [--dem-cache data/dem] [--dem-shift 2] [--lint <tileset dir>] [--json report.json]   # E044, E046: a director plan (demo/plans/) compiled into a shot script (hold, dolly, orbit, travel, crane, follow, eye; framing in screen terms solved into metres, speed planned, joints computed); with --lint written only if the linter passes (D33, proposed)
npm run plan:revise -- <plan.json> "<beat|all> <word>; ..." <revised plan.json> [--tiles <tileset dir>]   # E053: lower, higher, slower, faster, closer, farther, other-side as plan field changes, with what changed in real values
npm run build:tiled -- <name> <zone> <file.las[@filters][,file2.las ...]> [--workers N] [--centre lng,lat] [--keep]   # the builder (E022): <zone> is a JGD2011 plane rectangular zone (1 to 19) or a UTM zone (utm31n, utm50n, utm55s; E047, other CRSs reprojected to UTM by PDAL first); scatter to shards, one job per z17 tile, gather, PMTiles; DORAYAKI_ADAPTIVE_LEVELS (required), _REFINE, _THICKNESS, _COLOR, _SPARSE; DORAYAKI_ZOOM_CELL_SCALE/_THICKNESS_SCALE/_COLOR_SCALE coarsen the lower zooms (E023); DORAYAKI_Z17_CELL_SCALE=2 coarsens z17 itself and a 17: entry caps a z17 tile (E025); DORAYAKI_MERGE_MAX_SCALE limits how far a cap loosens the merge rule (E026); DORAYAKI_MIN_LONG_AXIS_PX=16:2,... drops splats under k pixels at those zooms (E027); DORAYAKI_LOWER_ZOOMS=16,15,14,13 and DORAYAKI_ZOOM_TARGET_SPLATS=16:100000,15:160000 (E024); DORAYAKI_CLASS_PLANE=1 writes a class plane (E021); DORAYAKI_COLOR_MATCH=<table.json> brings each sheet's project's colors to the reference project's at scatter (E033); DORAYAKI_COLOR_OFFSETS=<color-offsets.json> adds the E051 sheet offsets and regional field in the tile job (clear done/ to rebuild); DORAYAKI_NOCOLOR=drop and DORAYAKI_MIN_Z=-30 leave out colorless sea points and returns far below ground at scatter (documents/build.md); DORAYAKI_MAX_TILE_BYTES=17:2000000 caps a z17 tile, the smallest splats going (D31, E040); DORAYAKI_PYRAMID_ZOOMS=12,...,6 builds those zooms from their children's splats (D30, E040); DORAYAKI_TILE_COMPRESSION=gzip (default raw; Martin 1.14 cannot read gzip MLT tiles); DORAYAKI_ATTRIBUTION; work in data/tiled-work/<name>
npm run terrain:samples -- <archive.pmtiles> <out.json> [--tiles 300] [--per-tile 20] [--cell 2] [--seed 42]   # E042: lowest and highest splat of random 2 m cells; then python3 scripts/measure-terrain.py <out.json> [--out result.json] (Pillow with WebP): the terrain of each map zoom against the data
npm run produce:opennagasaki -- <name> <count | codes file>   # unzip Open Nagasaki sheets and run build:tiled with the E024 and E025 recipe (documents/datasets.md); ON_DIR, LAS_DIR, WORKERS, CENTRE, REMOVE_LAS, INCREMENTAL=1 (scatter each sheet as its zip arrives, then remove its LAS; for areas larger than the disk holds as LAS; a code `<CODE>-<project>` is a sheet the download index hides, from zips-hidden/: E049), LANES, SCATTER_ONLY=1
# E064: `node scripts/render-views.mjs <demo base url> <out dir> [--looks flat,soft] [--views a,b] [--shots] [--frames]`: the fixed views of the rendering work in headless Brave, pictures and frame times (needs the local tilesets its views name)
# E085: `node scripts/e085-budget.mjs <page url> <out.json> [--fixture pmtiles-local] [--frame none,33,16] [--look soft] [--seconds 60]` pans the camera in headless Brave (BROWSER=) and records the budget of `?frame=` and the layer's GPU time, fixed against following the frame time
# E055: `node scripts/e055-run.mjs <page url> <function> '<options json>' [--runs n] [--out file.json]` runs a camera script of scripts/e055-reload.js (roundTrip, sizes, still, backAndForth) in headless Brave (BROWSER=); `swift scripts/e055-webkit.swift <page url> <function> '<options json>' <out.json>` the same in a WKWebView window with its memory
# Operations (documents/operations.md is the runbook): `ON_DIR=<download dir> scripts/opennagasaki/downloader.sh start|stop|status`; `scripts/ops/stage.sh <config> table|scatter|colors|build`; `python3 -I scripts/ops/build-progress.py <work area>`; `REMOTE=.. REMOTE_DIR=.. scripts/ops/upload-archive.sh check|upload|swap` and `python3 -I scripts/ops/verify-served.py <url> <tile dir> --version <v>` (uploads and swaps need the owner's go)
# E054: `npm run site` lists the published places of demo/src/places.ts (addresses with ?v= are edited there; documents/datasets.md)
```

The camera (director plans, shot scripts and their player, the flight log and the tour linter, `groundOf`) is the package
`michiyuki`, from [dwg7/michiyuki](https://github.com/dwg7/michiyuki) at a Git tag. To change
it: a pull request there, `dist/` rebuilt and a new tag, then the tag in `package.json` here. The tools that read our DEM and tiles stay here.

Current repository structure:

```text
src/surfel-block.ts          Surfel Block encoder/decoder, version 6 only (12-byte bit-packed records; documents/format.md)
src/equaltiles/              E069, E070, E071, E087 (catalog.ts: SPEC.md's index.json and archive metadata; equat.ts, equat-file.ts: the .equat file; take.ts): the tile frame and z/x/y addressing shared by builder and viewer (demo/src/equaltiles-source.ts); healpix.ts copied from EqualTiles (MIT, do not edit)
src/splat.ts                 splat geometry: rotations, disc <-> splat conversions
src/mlt-frame.ts             experimental MLT frame wrapper (tags 0xD0 surfel block, 0xD1 class plane, 0xD2 provenance plane, 0xD3 inferred block)
src/class-plane.ts           class plane: one class code per splat beside the block
src/provenance-plane.ts, inferred.ts  E082: inferred splats in a block of their own (0xD3) with a method code a splat (0xD2)
src/pointcloud/walls.ts, wall-tile.ts  E083, E084: walls inferred from roof outlines (off by default); fixtures: src/fixtures/walls.ts, wall-error.ts
src/tile-geometry.ts         tile address -> lng/lat and tile width in metres
src/tileset-metadata.ts      what an archive's metadata says beyond name and attribution: small, no per-tile list, no paths
src/tiling.ts                centre-ownership split of a tile block into tiles (fixtures)
src/pmtiles.ts               minimal PMTiles v3 writer in memory (leaf directories when the root exceeds 16 KiB); pmtilesHead
src/pmtiles-file.ts          streaming PMTiles writer (Node): the archive written from tile files one at a time (used by build:tiled)
src/fixtures/                deterministic fixtures: plane, bridge, overhang, boundary (2 x 2 tiles), toy-gaussians (toy 3DGS PLY); sampling.ts shared
src/gaussian/ply.ts          minimal binary little-endian PLY reader/writer
src/gaussian/to-surfels.ts   3DGS Gaussian -> splat mapping and tile placement
src/pointcloud/las.ts        minimal LAS reader (formats 0-3, no LAZ); las-spec.ts: `file.las@c2@first` input specs
src/pointcloud/voxel-gaussians.ts  one Gaussian per voxel: moments, eigen decomposition; the in-memory fit is the tests' reference
src/pointcloud/voxel-accumulator.ts  the same fit, streaming: memory grows with voxels, not points
src/pointcloud/adaptive.ts   E005: merge coplanar, same-color voxel Gaussians into larger splats
src/pointcloud/pyramid.ts    D30, D31: zooms below z13 from their children's splats (moment merge); the per-tile cap's keepLargest
src/pointcloud/tile-build.ts buildTilePieces: points of one z17 tile -> z17 splats and pieces of the lower zooms (to z13; E022 to E024)
src/pointcloud/tile-ledger.ts which tiles of a tiled build are done and which are stale
src/pointcloud/tile-shard.ts shard records (16 bytes) of the tiled build
src/pointcloud/class-slots.ts class slots of the builder for the class plane (E021)
src/pointcloud/color-match.ts E033: Lab conversion, per-project color statistics by height class, the local ground grid, the matcher
scripts/color-stats.ts       E033: the color-match table from an Open Nagasaki index and its zips
src/pointcloud/color-offsets.ts  E051: per-sheet offsets by height class and a regional field, applied by the tile job (DORAYAKI_COLOR_OFFSETS)
scripts/color-seams/         E051: p0.py statistics of the shards, p1.py sheet offsets, preview.py, export.py writes the builder's tables (python3 with numpy; E051_DIR, E051_SHARDS, E051_CODES, defaults the first run; up to 8,192 sheets)
src/geodesy/transverse-mercator.ts  Transverse Mercator inverse (GRS80) with parameters; zones: JPRCS 1 to 19 and UTM utm<N>n/s (E047)
src/geodesy/jprcs.ts         JGD2011 plane rectangular -> latitude/longitude (a preset of transverse-mercator.ts)
src/geodesy/tile-frame.ts    TileFramer: plane point -> z17 tile and tile-local metres (E022)
src/index.ts                 package entry point
test/*.test.ts               node:test test suites
scripts/generate-demo-tile.ts  writes one demo tile per synthetic tileset
scripts/build-tiled.ts       the builder: scatter, tile jobs, gather, archive
scripts/produce-opennagasaki.sh  Open Nagasaki sheets -> build:tiled, with a run report
scripts/opennagasaki/        the downloader (fetch.py: holds while the origin is down), downloader.sh (start, stop, status, watcher), health.py (judged by the last successful file)
scripts/world/rotterdam/     AHN5 37HN1: download.sh, convert.py (PDAL: crop, UTM 31N), build.sh
scripts/world/hong-kong/     sheet 11-SW-8B: convert.py (UTM 50N, class colors), dtm.py, build.sh (tileset and terrain)
scripts/world/bern/          swisstopo sheet 2600-1199: convert.py (orthophoto colors, ground raster), fill.py, build.sh
scripts/ops/                 stage.sh (a stage's phases), build-progress.py, upload-archive.sh and verify-served.py (replacing a served archive), slim-metadata.py (a copy of an archive with small metadata, tiles unchanged)
scripts/shots/shipyards.py   E036: the waypoints of the shipyards tour -> demo/shots/shipyards.json (python3; joined tracks, heights from the splats)
scripts/video-plan.ts        E039: frame times of a tour video; scripts/video-frames.ts the frames' receiver; scripts/shots/shipyards-video.py the shipyards video's clips and assembly
scripts/poi-tour.ts          E037: the points-of-interest tour generator; scripts/shots/pois.mjs (the basemap's names of things in an area), scripts/shots/sasebo-pois.route.json
scripts/terrain-samples.ts   E042: ground samples of a tileset; scripts/measure-terrain.py the terrain of each zoom against them
scripts/ground-dem.py        E048: a ground raster (EPSG:3857) -> Terrarium PNG tiles for the demo's `?dem=` (GDAL's Python with numpy)
scripts/dem-terrain.ts       E044: MapLibre's terrain off the browser (the DEM zoom of a map zoom, bilinear, lowered 2 m) for the linter and the plan compiler; scripts/dem-decode.py decodes a Terrarium WebP tile
scripts/compile-plan.ts      E044: plan:compile; scripts/measure-tour-demand.ts is lint:tour
scripts/tile-tops.ts         E053: the ground and top of what stands near a point, from a tile directory (plan:compile --tiles)
scripts/measure-framing.ts   E053: measure:framing; scripts/revise-plan.ts: plan:revise (michiyuki's plan-revise.ts)
scripts/build-site.ts        builds docs/: single-file index.html (JS+CSS inline), worker, synthetic tiles, shots
scripts/serve-throttled.ts   E050: a local tile server with a slow shared link; scripts/e050-pan.js the camera moves run in the page
scripts/e063-scenarios.js    E063: a long pan, a zoom in and a tour over a slow link: holes, detail, waiting (run by e055-run.mjs --module)
scripts/pack-pmtiles.ts      E052: pack:dem
scripts/pack-sizes.ts        E061: pack:sizes (demo/src/size-table.ts)
scripts/simulate-loading.ts   E066: simulate:loading
scripts/simulate-selection.ts E056: simulate:selection; scripts/e056-churn.js the camera moves for the churn record
scripts/measure-codec.ts     codec timing in Node
scripts/render-views.mjs     E064: the rendering work's fixed views, pictures and frame times in headless Brave
scripts/e055-reload.js, e055-run.mjs, e055-webkit.swift   E055: fetch and upload counts of camera moves, in headless Brave or WKWebView
scripts/measure-quality.ts   E012/E015 quality comparison between tile zooms, tilesets, or the mixed-zoom choice
demo/index.html              demo page (MapLibre GL JS via import map)
demo/src/                    demo modules (equaltiles-source.ts and equat-reader.ts: an EqualTiles bundle from index.json or one .equat file, E088; field-record.ts and record-page.ts: `?record=1`, documents/recording.md; retained.ts: E055, GPU buffers kept after leaving the drawn set; terrain-lift.ts: E042, the lift in pixels; tile-index.ts: D25, the tiles a view may need from the TileJSON's bounds, no list; tour-plan.ts: E029, a tour's tiles planned and fetched in deadline order; frame-render.ts: E039, a tour rendered frame by frame with every tile): load, TileJSON, decode, tile streaming and selection (mixed-selection.ts: E024 budget), placement, GPU (gpu-surfels.ts decodes v6 records in the vertex shader), layer, camera helpers, look controls and tour control (the shot player and the director are in the `michiyuki` package); cpu-render.ts and image-metrics.ts serve measure:quality (documents/demo.md lists them)
demo/shots/                  shot scripts (pure JSON data; copied to docs/shots/ by npm run site); sasebo.json is the worked example; shipyards.json (E036, E037) is the earlier shipyards tour (`?shots=shipyards`; nagasaki's card plays hosted tours), sasebo-pois.json the E037 benchmark; sasebo-harbour.json, shipyards-plan.json (E046), muroran-scenic.json, muroran-framed.json and muroran-cityhall*.json (E057 to E059) are compiled from demo/plans/ (do not edit); radio-department.json (michiyuki's examples/radio-department, a benchmark tour over Akihabara, `?fixture=ueno-akiba&shots=radio-department`) is compiled there (do not edit)
demo/plans/                  director plans (E044, pure JSON data): sasebo-harbour.json, the first case; shipyards.json (E046), the shipyards tour as a plan; muroran-scenic.json (E057), a follow along murorantiles' nine places; muroran-framed.json (E058), the same framed at each place; muroran-cityhall.json (E059), eyes over City Hall; kawazu-loop.json, unzen.json and nagasaki-all.json, one tour each
demo/og.jpg                  the link preview's image (og:image), copied to docs/og.jpg by npm run site
demo/src/surface-splat.ts    E067: surface splatting (`?look=surface`): the offscreen target, the normalization pass and the depth arithmetic
demo/src/layout-c.ts         the default layout (left controls, bottom display, floating, dark with the dark basemap); ?ui=panel for the old panel
demo/src/places.ts           E054: the ledger of places (what the viewer and the site list); entry-page.ts the site's index.html; place-panel.ts
docs/                        built GitHub Pages site only (npm run site; do not edit by hand)
documents/format.md          Surfel Block version 6, the MLT frames, the class plane and the provenance plane
documents/operations.md      the production runbook: downloads, stages, uploads, version pins, lessons
documents/build.md           how tilesets are built (build:tiled, streaming fit, adaptive merging)
documents/inferred-walls.md  E082 to E084: inferred walls, conditions for generative completion, outline sources, related work
documents/demo.md            the demo, URL flags, modules, the Pages site, dark basemap, camera direction
documents/datasets.md        Numazu, Kawazu, Sasebo, Open Nagasaki: recipes, hosting, size and scale, size against 3D Tiles
documents/decisions.md       decisions with reasons, open items (2026-11-21 onward, the compaction)
documents/director.md        from human intent to camerawork: the merged design memo (2026-11-28) and its plan
documents/camera-api.md     where the camera went: dwg7/michiyuki (2026-12-05)
documents/camera-product.md  the proposal to split it out (2026-12-05; done the same day)
documents/recording.md      recording ordinary use on a real machine (`?record=1`, Japanese)
documents/rendering-a-tour-video.md   runbook of the E039 tour video
documents/rendering.md       drawing splats as a continuous surface: survey of implementations and research, render targets, shortlist and plan (2026-12-06)
documents/lineage.md         where surfels and splats come from (1985 to 2024) and what Dorayaki can take from it
documents/japan.md           the line within Japan after Nagasaki: remaining sheets, Shizuoka, Hiroshima, Nagano; publishing on Source Cooperative (study, 2026-12-06)
documents/world.md           open point clouds beyond Japan (2026-11-30): sources, what was checked, approaches and a ranked shortlist
EXPERIMENTS.md               experiments E001, E002, ...: question, measurements, decision
NOTES.md                     observed experimental findings (chronological)
```

Do not invent commands that are not present in package.json.

## Change discipline

Prefer small, reviewable commits.

Do not combine a wire-format change, renderer rewrite, build-system change, and optimization in one step.

When changing the binary layout:

update the format description;
update the encoder and decoder together;
update or regenerate fixtures;
add or update tests; and
state whether backward compatibility is intentionally broken.

Breaking changes are acceptable during the experimental phase, but they must be explicit.

## Documentation

Keep documentation factual.

Distinguish clearly between:

what is currently implemented;
what has been demonstrated;
what is only proposed; and
what has been deliberately deferred.

Do not describe Dorayaki as a standard.

Do not describe experimental frame tags as official MLT assignments.

Record important experimental findings in a short NOTES.md or equivalent log after they have been observed. Do not fill it with anticipated findings.

## Security and repository hygiene

Do not add credentials, tokens, private URLs, or personal data.

Do not add generated dependency directories such as node_modules.

Do not add large binaries unless they are necessary to reproduce a specific experiment.

Use a permissive open-source license unless the repository owner directs otherwise.

Spelling: American English (`color`, not `colour`) in code, flags, environment variables and documents (unified 2026-11-17).
