# Notes

Observed findings from the experimental loop, newest last. Only things
that have actually been observed are recorded here.

## 2026-11-12 — `bridge` fixture

- The naive Surfel Block v1 represents the bridge without any format
  change: ground (z = 0, +z), underside (z = 4/16, −z) and deck
  (z = 5/16, +z) at the same x/y, plus vertical pier faces (horizontal
  normals). Encode/decode preserves all layers and their order (tests in
  `test/bridge.test.ts`). The format is not a height field.
- Limitation observed: the relationship between z and x/y is undefined.
  The fixture had to pick a vertical scale, and it uses the unit square's
  unit for z as well, so the deck sits at 5/16 of a tile width. Read as
  geographic data this height is arbitrary, and it would change with zoom
  level. The codec does not need a frame; geographic rendering does.
- Also observed: a decoded block has no part identity. The tests can tell
  ground, deck, underside and supports apart only by array order, normal,
  and color. Nothing so far needs it.

## 2026-11-12 — experimental MLT frame

- Upstream MLT framing is `[varint size][u8 tag][body]` with `size`
  counting the tag byte. The Surfel Block fits as a frame body unchanged;
  no wire-format change was needed.
- The MLT specification assigns tags 0x01 and 0x02 only and defines no
  experimental or private-use range, so the local tag 0xD0 has no
  protection against a future collision.
- The specification as read does not state a maximum for `size`; the
  uint32 / 5-byte varint limit is a Dorayaki choice.

## 2026-11-12 — first browser render (MapLibre GL JS 6.16.0)

Observed in Chromium (Claude desktop browser pane) with
`npm run demo`:

- The bridge renders in geographic position. Viewed top-down, the
  projected tile corners match the ground surfel extent. Deck (light
  grey), underside (dark), piers (brown) and ground (green) are distinct.
  The view follows pan, scroll zoom, keyboard pitch and programmatic
  bearing/pitch changes.
- Depth testing works: with it off, the underside (drawn after the deck)
  paints over the deck and the piers paint over everything.
- Vertical scale: with z in tile-width units the deck is about 155 m
  above ground at z16. This confirms the earlier note in practice: the
  height depends on the tile's zoom level, not on any physical unit.
- The deck and underside are discs with no edge faces. From a low side
  view the deck shrinks to a line and nearly disappears. This is a
  fixture limitation, not a format one.
- Disc radius (half the cell diagonal) makes every surface edge scalloped
  and overshoot its intended boundary. Ground discs extend past the tile
  boundary, and pier discs poke above the underside and below the ground.
- The 2D tile-outline line layer is not depth-tested, so it draws over the
  deck where they overlap.
- A page in a hidden browser pane did not finish loading the map
  (the worker request stalled, no `load` event). It loaded normally once
  the pane was visible. This is the test environment, not the demo.

## 2026-11-12 — metric z and radius (Surfel Block v2)

- With z and radius in metres, the fixtures need the carrying tile's
  width (`tileWidthMetres`) to choose radius and pier sampling. A tile's
  content is therefore no longer independent of its address. This is
  expected for metric data.
- Demo tile moved to z18 (124.2 m wide). The deck at 12 m now looks like a
  bridge on the OSM basemap rather than a 155 m platform. Top-down, the
  projected tile corners still match the ground extent.
- With the vertical extent (11 m) small relative to the disc radius
  (5.49 m), disc overshoot is more visible. The top pier row (centre
  8.25 m) reaches 13.7 m and pokes through the 12 m deck, visible from
  above as square outlines and from the side above the deck.
- The relative change of Mercator scale across one tile is at most
  2π / 2^zoom (0.0096 % at zoom 16), so the single per-tile width is
  adequate at the zooms used so far.

## 2026-11-12 — `overhang` fixture

- Surfel Block v2 represents the overhang without any format change. Under
  the shelf, decoded columns hold ground (+z, 0 m), underside (−z, 8 m)
  and top (+z, 16 m), in that order.
- Viewed in the demo from beside the tile's east edge with the camera
  3 m above ground, it reads as an overhang: the underside is visible
  overhead, between the hanging lip and the back wall. The camera was
  placed with `calculateCameraOptionsFromCameraLngLatAltRotation`.
  Pitch above 90° drew nothing.
- Disc overshoot now hides architecture, not only edges. On the 124 m
  tile (pitch 7.76 m, radius 5.49 m), the lip's lower row (centre 10 m)
  reaches down to 4.5 m, below the 8 m underside. From the front at eye
  level, the 8 m opening is mostly covered, and the underside shows only
  through the gaps between the scalloped discs. The back wall's discs
  also reach below the ground.
- With a fixed light from the north-west, every south-facing face (lip
  and back wall) gets ambient light only and looks the same dark brown.
  From the front, the two faces cannot be told apart.

## 2026-11-12 — per-patch sampling (fixture change, no format change)

- Change: each fixture surface is sampled on its own grid
  (`src/fixtures/sampling.ts`). The spacing is at most P (1/16 of the tile)
  and fits both sides of the patch, and the radius is half the cell
  diagonal. Before, vertical faces used the horizontal pitch for their
  radius. Horizontal grids are unchanged, so layers still share x/y.
- On the 124 m demo tile:

  | | before | after |
  | --- | --- | --- |
  | overhang lip bottom (underside at 8 m) | 4.51 m | 7.21 m |
  | overhang back wall top (underside at 8 m) | 11.49 m | 8.79 m |
  | bridge pier top (deck at 12 m) | 13.74 m | 12.03 m |
  | surfels: bridge / overhang | 416 / 448 | 432 / 512 |

- In the demo, the overhang's underside now shows from the front at eye
  level as a continuous band under the lip, with the back wall behind it.
  The pier outlines no longer show through the deck from above.
- Residual: circular discs still overshoot a patch edge by r − cell/2.
  That is at most (√5 − 1)/4 ≈ 0.31 of the spacing, or 0.21 for square
  cells (tested). The bridge pier tops still end 3 cm above the deck, and
  the ground, deck and top edges stay scalloped by about 1.6 m. Removing
  the overshoot entirely would need a different surfel shape (for
  example elliptical or clipped discs). That is a format change, not
  pursued here.

## 2026-11-12 — vector basemap at Sapporo Station

- The demo basemap is now `bvmap-koicha-starlight` from hfu/stars
  (`https://stars.optgeo.org/style/bvmap-koicha-starlight`, 125 layers,
  MLT-encoded vector tiles, z3–16). The demo tile moved to Sapporo Station,
  z18/234000/96256 (111.7 m wide), inside the `bvmap-koicha-hokkaido`
  bounds. Rendering over the vector basemap needed no change to the
  surfel layer. Top-down, the tile outline still matches the ground
  extent, and the console showed no errors.
- The surfel layer is added after every style layer, including the
  basemap's labels, so labels inside the tile are hidden by the surfels.
  Inserting it below the label layers would need a rule for which style
  layer to insert before. Not changed.

## 2026-11-12 — `boundary` fixture and a 2 × 2 tile block

- Ownership rule tried: each surfel goes to the tile containing its
  centre (half-open `[0, 1)`); discs may cross into neighbours; nothing is
  duplicated or clipped. The geometry is sampled once on a grid continuous
  across seams, then split (`src/tiling.ts`). No format change: v2
  already allows the disc extent to leave the tile.
- Demo: a 20 m building centred on the corner of four z18 tiles at
  Sapporo Station. The demo loads the four tiles separately, each with its
  own placement matrix and tile width. Top-down and oblique, the roof,
  walls and ground show no gap, overlap or step at the seams. The tile
  outlines (drawn on top) are the only sign of them.
- The half-open rule makes tile sizes uneven when a sample row lies
  exactly on a seam. On the 111.7 m tile, a wall column falls on x = 1.0
  and goes to the east tile: 9005 / 9101 / 9101 / 9197 bytes for NW / NE
  / SW / SE. This is expected, not a defect.
- The four tiles' widths differ by about 2π / 2^18 · sin(43°) relative
  (≈ 1.6 × 10⁻⁵, under 2 mm at 111.7 m). The fixture uses the north-west
  tile's width for sampling; at this zoom no seam artefact was visible.

## 2026-11-12 — toy 3DGS → surfel mapping

- Added a minimal 3DGS PLY reader (binary little-endian, scalar vertex
  properties, reference 3DGS conventions) and a deliberately lossy mapping
  to v2 surfels. The normal is the shortest axis, the radius is
  2·√(product of the other two scales), the color is the SH DC term, and
  alpha is sigmoid(opacity). Tested on a deterministic toy PLY (flat
  ground, a wall rotated 30°, an isotropic "tree" blob) placed at Sapporo
  Station. No format change.
- Flat Gaussians (ground, wall) map naturally. The ground's in-plane
  anisotropy (1.5:1) is lost to the circular disc.
- Isotropic Gaussians have no shortest axis. The blob's discs all took
  the first axis (east) as their normal, and in the demo the tree renders
  as three thin vertical slabs: a volume collapsed into planes. The disc
  record has no way to say "this Gaussian is not flat". The mapping
  records this as `flatness` (≈ 1 for the blob), but the record drops it.
- Alpha is stored (sigmoid(opacity) · 255) but the renderer draws
  opaquely, so the blob's 0.6 opacity is not visible.

## 2026-11-12 — first real data: VIRTUAL SHIZUOKA MMS point cloud (Numazu)

Source: Shizuoka Prefecture VIRTUAL SHIZUOKA, 2019 MMS, mesh 08NE2701
(CC BY; zip 14,113,240 bytes, LAS 1.2 point format 3, 976,195 points,
plane rectangular zone VIII, about 14 m × 14 m × 12 m). Classes:
ground 254,441, low vegetation 406,061, medium vegetation 246,434, high
vegetation 69,259. Not committed; `npm run demo:numazu` rebuilds from
`data/`.

- Pipeline: LAS → one Gaussian per 0.25 m voxel (mean, covariance, mean
  color) → reference-3DGS PLY → existing PLY → surfel mapping → z18 tile
  by centre ownership. 6,365 Gaussians in one tile (z18/232154/103715),
  203,726 bytes. The run took 0.17 s.
- Placement: Gauss–Krüger inverse checked against GSI xy2bl to 1e-8°
  (≈ 1 mm). In the demo the data sits at 35.13419° N, 138.81596° E on GSI
  pale tiles. The stars basemap has no coverage here.
- Not a height field: from beside, the tree canopy overhangs the ground,
  and the trimmed hedges show vertical faces.
- Gaussian shape statistics (after fitting): flatness median 0.24, 57 %
  flat (< 0.3), 17 % round (> 0.6); in-plane anisotropy median 1.4,
  90th percentile 5.0. The circular disc drops the anisotropy, and round
  vegetation Gaussians collapse into arbitrarily oriented discs, as the
  toy fixture predicted.
- Coverage: disc radius (2σ) has median 0.13 m against the 0.25 m voxel
  spacing, so surfaces show the voxel lattice as dotted grids with gaps.
  This comes from the toy fitting and RADIUS_SIGMAS, not from the format.
- Colors are dark in the source itself (mean RGB about 41–55 / 255;
  medium vegetation about 20), so the render is dark. Not adjusted.
- Vertical datum: the LAS heights are absolute (lowest ground point
  7.526 m). The demo sets z = 0 at that point to sit on the flat
  basemap. Real data makes the open "vertical datum" question concrete.
- Size: 32 bytes per surfel; this 14 m patch alone fills 204 KB at 0.25 m
  voxels. The station mesh 08NE3811 is a 3.24 GB zip. Evidence for the
  deferred quantization is starting to appear, but it depends on the
  voxel size chosen.

## 2026-11-12 — z is orthometric height; nationwide basemap

- Surfel Block v2 now defines `z` as orthometric height (標高, metres above
  the geoid). No byte or version change; see the format document's
  compatibility note. Synthetic fixtures' ground at z = 0 means sea level.
- The VIRTUAL SHIZUOKA LAS heights are already orthometric. Ground points
  near the data centre have median 7.78 m, and the GSI 1 m laser DEM gives
  7.6 m there (an ellipsoidal height would be about 40 m higher). The
  Numazu tiles now carry the LAS Z unchanged: z 7.53–19.89 m.
- Changing the vertical origin moved the 0.25 m voxel boundaries:
  6,365 → 6,266 Gaussians, 203,726 → 200,558 bytes. The toy voxel fit
  depends on the coordinate origin, not only on the data.
- On the flat basemap (no terrain), the Numazu data now floats at its
  real elevation, about 7.5 m above the map plane, as seen from beside at
  3 m eye height. Showing it on the ground would need terrain in the
  basemap, or a display offset that the data must not carry.
- Every tileset now uses stars' nationwide `bvmap-starlight` style
  (123 layers, GSI optimized vector tiles). The Numazu source attribution
  is added through MapLibre's `customAttribution`. The GSI pale-tile
  fallback is removed.

## 2026-11-13 — density, zoom levels, and a COPC baseline (08NE2701)

- COPC baseline (PDAL 2.10.2 `writers.copc`, same 976,195 points):
  6,360,621 bytes with all attributes (6.52 B per point); 5,183,226 bytes
  with GPS time, intensity and other non-geometry attributes zeroed
  (5.31 B per point). Plain LAZ: 5,150,333 bytes.
- Footprint 111.9 m², about 8,700 points per m².
- One Gaussian per occupied voxel of v_z = tile width / 512 (`npm run
  measure:numazu`): z18 7,650 · z19 30,057 · z20 99,926 · z21 259,440 ·
  z22 512,461 · z23 783,501. Growth per zoom falls from about 3.9× to
  1.5× as the voxels approach the point spacing.
- At the current 32-byte record, the Gaussians beat COPC (xyz+rgb) only
  down to z20 detail (0.62×). z21 detail is 1.60× and z22 detail 3.16×.
  This is the first measured evidence for a more compact record.
- Design proposal written up in `documents/decisions.md` (not
  implemented).

## 2026-11-13 — v3: level table and a progressive maxzoom tile (Numazu)

- Surfel Block v3: a 16-byte header with `level_count` and a level table
  (uint32 per level) before the unchanged 32-byte records. v1/v2 are
  rejected. Fixture hashes and test vectors regenerated.
- Numazu pyramid (`npm run demo:numazu`, 3.6 s): z18 aggregated 7,639
  Gaussians (244,502 B), z19 aggregated 29,989 (959,702 B), and z20 as two
  maxzoom tiles with 512,401 finest Gaussians (1.53 cm voxels) in 3
  levels. The z20 prefixes are 3.19 MB (level 0), 8.23 MB (0–1) and
  16.4 MB (all), that is 0.62×, 1.59× and 3.16× COPC (xyz+rgb).
- Bug found by real data: `placeDiscs` used `Math.min(...array)`, which
  overflows the call stack above about 500 k elements. Now uses loops,
  with a 600 k test.
- In the demo, zoom-based selection works top-down: z18 → z19 → z20 levels
  1, 2, 3 at zooms 18.5, 19.5, 20.3, 21.3, 22.3. In pitched close-ups it
  does not: the map zoom stayed 19.58 from 60 m to 10 m in front of the
  trees, so coarse tiles were drawn close up. Selection needs camera
  distance (screen-space error), not map zoom.
- None of the finest Gaussians is flat (about 1.9 points each). Their
  normals are arbitrary, and from above, edge-on discs leave the canopy
  gappy. This is evidence for camera-facing rendering of round Gaussians
  and for dropping the normal from round records in a compact v4.

## 2026-11-13 — GitHub Pages site from main:docs/

- Design documents moved from `docs/` to `documents/` (hfu offered either
  that or a miso instance; cafebabe noted that miso means authoring an
  instance, not moving files). `docs/` now holds only the built site
  (`npm run site`).
- First build: MapLibre unbundled, `maplibre-gl.mjs` and its worker side by
  side under `docs/vendor/`, relative import map. At `/dorayaki/` (local
  Python http.server, symlinked root) the worker returned 200 and all four
  synthetic fixtures rendered.
- Switched to the dwg7-recommended single-file page (pointed out by hfu):
  `docs/index.html` with all JS (demo + MapLibre GL JS 6.16.0, minified,
  about 1.09 MB) and all CSS inline; no hashed file names. Only
  `docs/maplibre-gl-worker.mjs` (519 KB, self-contained in 6.16.0), the
  tiles and `.nojekyll` are separate. Bundled, MapLibre's `import.meta.url`
  is the page, so the build defines the worker path and the demo calls
  `setWorkerUrl`. At `/dorayaki/` the worker was fetched from
  `/dorayaki/maplibre-gl-worker.mjs` (200), and the bridge fixture and the
  vector basemap rendered with no console errors. The other three
  fixtures' tiles were fetched (200/304), but their rendering was not
  observed: the browser pane was hidden, so the map never fired `load`.
- Not yet verified on GitHub Pages itself: the live URL and the
  Content-Type served for `.mlt` (read as an ArrayBuffer, so it should not
  matter).

## 2026-11-14 — Numazu: omission at maxzoom; EXPERIMENTS.md

- Pages is live at https://dwg7.unopengis.org/dorayaki/. The worker is
  served as `text/javascript` (200) and `.mlt` tiles as
  `application/octet-stream` (200). Numazu was missing because the site
  build excluded it (17.6 MB).
- Omission measured in `EXPERIMENTS.md` E002. Keeping level 0 whole and
  dropping refinement surfels with support below 6 brings the whole
  Numazu pyramid to 5,140,841 B (0.99× COPC xyz+rgb), with all level-0
  cells covered.
- The large-array spread trap struck again, in a measurement script
  (`push(...keep)` with about 170 k elements). Fixed with a loop.
- `splitByTile` and `orderByRefinement` are now generic, so per-surfel
  producer data (here `support`) survives tiling and ordering.
- Browser timings (GPU upload, frame time) could not be taken: the
  session's browser pane was hidden, so MapLibre never fired `load`. The
  demo now carries the instrumentation (`dorayaki.report()`,
  `dorayaki.measureFrames()`).

## 2026-11-14 — Numazu as PMTiles on stars; scale-floor artefact

- Decision (hfu): the Numazu tiles are not committed to `docs/`. They are
  packed into one PMTiles archive, `dorayaki-numazu.pmtiles`, for stars,
  where Martin decodes the archive and serves z/x/y. `src/pmtiles.ts`
  writes PMTiles v3: tile type 6 (MLT), raw tiles, and gzip directories
  and metadata, the same shape as stars' existing MLT archives. Tile IDs
  match the pmtiles reference implementation exhaustively at z4 and at
  sample tiles up to z26. The pmtiles 4.5.0 reader reads back the header,
  metadata and every tile.
- stars' answer (stars session): files go to `/home/stars/data/` on the
  stars host, uploaded under a hidden name and then moved into place.
  Martin 1.14.0 registers them without a restart and serves them as
  `application/vnd.maplibre-tile`. CORS echoes the requesting origin.
  Missing in-range tiles are 204. Placement needs hfu's direct instruction
  to the stars session; this session does not upload.
- The demo now reads external tilesets from TileJSON (local
  `tiles/numazu/tilejson.json`, or Martin's), and lists tiles from bounds
  and zoom range. East and south edges count as exclusive, so pyramid
  bounds do not pull in neighbour tiles. The site build lists Numazu only
  when `DORAYAKI_NUMAZU_TILEJSON` is set.
- Artefact found: the voxel fit floored every Gaussian's scales at a
  quarter voxel (since v3). This erased the thin axis of planar voxels.
  Fixed: the floor applies only to voxels with fewer than 3 points. It
  corrects the 2026-11-13 "0 % flat" finding (EXPERIMENTS.md E003).

## 2026-11-15 — Surfel Block v4: anisotropic splat records (breaking)

- The record is now a 16-byte quantized Gaussian splat instead of a
  32-byte disc: x, y as uint16 of the tile, z as uint16 steps (1 mm) from a
  per-block float64 origin, three log-quantized scales (10 steps per octave),
  a 23-bit "smallest three" rotation, and RGBA. Header 32 bytes (z origin and
  step added). v1–v3 are rejected. Decoding is lossy within documented
  tolerances (`documents/format.md`).
- Quantization finding: with codes 0..126 and code 63 = 0, the identity and
  all axis-aligned rotations are exact. A first grid of 128 codes could not
  represent 0 and left every identity rotation 0.6° off. Round-to-nearest
  on the three stored components then gave up to 1.6° worst case on random
  rotations, and more than 2° where all four components are about 0.5 (the
  wall normals of the synthetic fixtures). Choosing the best of 8 round-up/
  down combinations at encode time brings that to 1.2° worst, 0.7° mean,
  with no change to the decoder.
- Fixtures stay circular surfels and are converted by `surfelToSplat` before
  encoding; the demo reduces decoded splats back to discs (`splatToSurfel`) in
  this step. The renderer does not draw anisotropy or round blobs
  differently yet; that is the next step.
- Test vectors, fixture hashes and the MLT frame examples were regenerated.
  Tests compare decoded splats with the originals within the quantization
  tolerances (`test/helpers.ts`) instead of exactly.
- Numazu pyramid in v4 (`npm run demo:numazu`, same inputs and omission as
  E002): z18 122,294 B, z19 479,894 B, z20 491,326 + 1,477,086 B; the
  PMTiles archive (gzip directories) is 2,571,655 B, exactly half of the v3
  archive (5,141,899 B) and 0.50x the COPC (xyz+rgb, 5,183,226 B). Node
  decode of the larger z20 tile: 26.2 ms for 92,313 splats (v3: 22.7 ms).

## 2026-11-15 — renderer: ellipses and camera-facing round splats

- The demo draws each splat as its 2-sigma ellipse in the plane of its two
  longer axes (`demo/src/splat-instances.ts` builds the per-splat semi-axis
  vectors; the shader uses `centre ± axisU ± axisV`). A splat whose largest
  scale is under 1.5x its smallest (`ROUND_RATIO`) is a round blob and is
  drawn as a camera-facing disc of the equal-area radius; the camera's right
  and up come from rows 0 and 1 of the local-frame-to-clip matrix.
- Shading is now two-sided (`abs(dot(normal, light))`), because an axis's
  sign carries no meaning in v4. The synthetic fixtures' down-facing
  surfaces (bridge underside, overhang underside) are therefore lit like
  up-facing ones and are told apart by their color, no longer by being dark.
  Round splats use a constant shade.
- Observed: in `toy-gs` the isotropic blob, which v3 drew as three thin
  vertical slabs, now reads as a rounded cluster. In the Numazu tiles the
  crown of the tree reads as a volume and the roof as tiled ellipses; the
  vector basemap is unchanged.
- Numazu in the browser (Apple M1, ANGLE Metal): the four tiles (2,570,600 B,
  160,644 splats) took 59 ms to fetch from the local server, 505 ms to
  decode and 47 ms to upload. The decode is about 3 µs per splat in the
  page against 0.28 µs in Node: the first calls run cold, and each splat
  becomes a JS object. Decoding straight into typed arrays is the obvious
  next optimization, but it is not needed yet.
- Browser tooling: navigating to a URL that differs only in the hash does not
  reload the page, so a rebuilt bundle was not picked up until a query was
  added. Screenshots of the hidden pane lag: the DOM and the map state are
  current, but the image can show an earlier frame for several seconds.

## 2026-11-15 — Numazu profiles; coarser is better at close range

- `buildPyramid` (`src/pointcloud/pyramid.ts`) now builds the Numazu
  pyramid; `npm run demo:numazu` takes `DORAYAKI_NUMAZU_PROFILE` = `medium`,
  `fine` (the E002 pyramid) or `coarse`. Sizes and the
  visual comparison are in EXPERIMENTS.md E004: PMTiles 2,204,268 B
  (medium), 2,571,701 B (fine), 603,132 B (coarse).
- The finding that matters: the thinned `fine` pyramid looks worse close up
  than the single-level `medium` one, although it costs more. Its level 0
  is made of sampled 1.5 cm Gaussians, so it is a sparse cloud, not a
  surface.
- The demo has `?lod=<zoom>`, a debug override that chooses tiles and levels
  as if the map were at that zoom. It exists because the map zoom does not
  follow the camera's distance to the data.
- The medium PMTiles was cross-checked with go-pmtiles 1.28 (`pmtiles tile`
  returned a z20 tile byte-identical to the file written by the producer).
- During these browser checks someone clicked in the pane, and the camera
  state can drift if scripted and manual input mix.

## 2026-11-15 — coarse becomes the standard Numazu tileset

- Direction (hfu): the hosted `dorayaki-numazu.pmtiles` is the `coarse`
  profile, to lead with how light it is (603,132 B, 0.12 times the COPC,
  0.62 bytes per source point), then refine according to need. `npm run
  demo:numazu` now defaults to `coarse`; `medium` builds
  `dorayaki-numazu-medium.pmtiles` and the dev demo's `numazu-medium`, `fine`
  builds `numazu-fine`.
- The standard archive: 2 tiles (z18/232154/103715 and z19/464309/207430),
  gzip directories, tile type MLT, minzoom 18, maxzoom 19. go-pmtiles 1.28
  returned the z19 tile byte-identical to the producer's file. The z19 tile
  differs from the one inside the `medium` archive: in `coarse` it goes
  through the maxzoom path (ordered by cell), in `medium` through the
  aggregated path, so the content is the same set of Gaussians in a different
  order.
- Upload procedure on stars (from hfu/stars `CLAUDE.md` and
  `docs/KNOWN_FACTS.md`): `ssh spacex.optgeo.org` lands as the `stars`
  user; files go to `/home/stars/data/`; stage under a hidden name
  (`.dorayaki-numazu.pmtiles.new.<rand>`, invisible to Martin's `*.pmtiles`
  scan), then `mv` into place; Martin registers new files without restart.
  Authentication is hfu's.

## 2026-11-15 — dorayaki-numazu.pmtiles published on stars

- Uploaded with hfu authenticating (Cloudflare Access opens a browser window
  for `ssh spacex.optgeo.org`; the first attempt timed out at a 20 s connect
  timeout while the window waited, so use a long `ConnectTimeout`):
  read-only check (no dorayaki files, 1.3 TB free, Martin active), `scp` to
  `/home/stars/data/.dorayaki-numazu.pmtiles.new.<rand>`, size and sha256
  verified on the host (603,132 B, `7c3ce0b1…d643b017`), then `mv -n` to
  `dorayaki-numazu.pmtiles`.
- Martin registered it with no restart. `https://stars.optgeo.org/dorayaki-numazu`
  returns a TileJSON (minzoom 18, maxzoom 19, the attribution from the
  PMTiles metadata). z18 and z19 tiles come back as
  `application/vnd.maplibre-tile` with the exact sizes (122,294 and 479,894 B)
  and the producer's sha256. Out-of-range tiles are 404. CORS echoes the
  request origin (`https://dwg7.unopengis.org` and a local origin were
  checked). Responses are cached for 4 hours (`max-age=14400`).
- Martin 1.14.0 read the archive with gzip directories and raw MLT tiles, as
  predicted. A `?cb=` query on the TileJSON request is copied into the
  `tiles` template it returns; without a query the template is clean.
- The demo page (built with `DORAYAKI_NUMAZU_TILEJSON=https://stars.optgeo.org/dorayaki-numazu`)
  loads Numazu from stars: 2 tiles, 602,188 B, 37,628 splats. Fetch from
  stars 235 ms, decode 14.7 ms, upload 13.5 ms (Apple M1, local page, remote
  data), with no console errors.

## 2026-11-15 — high elevation: the camera is relative to sea level; Virtual Shizuoka survey

Observed with a debug offset (`?dz=<metres>` raises every tile; demo only,
`SurfelLayer.setZOffset`) on the local Numazu tileset at zoom 17.6, pitch 0
and 60. The splats disappear at +300 m and above (and from +200 m at pitch
60, where they move off the top of the screen). Reading
`defaultProjectionData.mainMatrix` in the page, the clip-space `w` of a point
over the tile centre falls linearly with its height, from 985.5 at z = 0 to
0 at about z = 318 m, and is negative above that. So MapLibre places the
camera about 318 m above sea level at this zoom, and any splat higher than
that is behind it. The camera altitude scales with 2^(−zoom): roughly 950 m
at zoom 16, 120 m at zoom 19, 60 m at zoom 20 (extrapolated, not measured).
Cause: MapLibre's camera is positioned above z = 0 of the (flat) basemap;
it does not know that the data is hundreds of metres higher. Consequences
for high ground (a dam at several hundred metres): the data vanishes or is
magnified wildly when the camera is close, and it floats that many metres
above the flat basemap. Not yet tried: subtracting a per-tileset base
elevation in the layer (for a flat basemap), or MapLibre terrain.

Virtual Shizuoka bucket (`virtual-shizuoka.s3.ap-northeast-1.amazonaws.com`,
public listing): `2019`–`2022`, `2025`; per year some of `ALB` (airborne
laser bathymetry), `LP` (airborne laser), `MMS`, `Backpack`, `UAV`, `MISC`.
2019 MMS ground points cover mesh zone 08 only: 1,795 zips, 1.56 TB. Mesh
codes `08NE2701` decode as: 50 km-class cell `NE` (30 km north-south,
40 km east-west; zone VIII, row `A` starts at X = +300 km, column `A` at
Y = −160 km), then a 5000-scale cell `27` (3 km × 4 km, row then column from
the north-west), then a 300 m × 400 m sub-cell `01`. This reproduces the
Numazu mesh. By this rule the Kawazu loop bridge (34.7917 N, 138.9390 E;
plane coordinates X = −133,954, Y = 40,173) is in `08OF4060`: the 2019 MMS
zip is 2,940 MB, 14–15 bytes per point at Numazu's zip ratio suggests
on the order of 200 million points (estimate, not read). The current LAS
reader loads a whole file, which that size rules out. ALB 2019 covers
`08NE`, `NF`, `OE`, `OF`, `PE`; none of the survey data has been downloaded
beyond Numazu's `08NE2701`.

## 2026-11-15 — MapLibre terrain and the custom layer (mapterhorn-japan-bridge)

Debug flag `?terrain=<exaggeration>` in the demo adds a `raster-dem` source
from `https://stars.optgeo.org/mapterhorn-japan-bridge` (Terrarium, WebP,
minzoom 0, maxzoom 16, GSI DEM tiers) and calls `map.setTerrain`. Observed
with MapLibre GL JS 6.16.0, local Numazu tileset, mostly zoom 18–21:

- The custom layer still draws and its matrix is still in true elevation.
  With terrain on, the camera follows the terrain under the map centre. In
  the page, the clip `w` of a point at ground level was 985–1020 at zoom 18
  and 20, pitch 60, whether the ground was at 7.6 m (Numazu) or 3,770 m
  (Mt Fuji summit); a point at sea level was far away (`w` 8,735 at the
  summit, zoom 18). Without terrain the camera was relative to 0 m (see the
  entry above). So terrain does the job of a base elevation, and a splat's
  z needs no offset when it is on the terrain.
- The DEM and the point cloud agree here: the terrain elevation at the data's
  centre is 7.59 m; the splats' ground is at about 7.5 m. Splats and the
  basemap (draped on the terrain) line up with no visible gap at pitch up
  to 82°.
- Terrain exaggeration is not applied to splats. At exaggeration 3 the
  terrain at the data was 22.8 m, the splats stayed at 7.5 m, and they were
  hidden inside the terrain.
- That burying is a depth test against the terrain mesh, not the
  background color: making the basemap's `background` color transparent
  (`rgba(0,0,0,0)`) left the splats hidden, and switching the layer's depth
  test off made them visible. (Only the `background` layer's color was
  tried, not other fills.)
- Unexplained: with terrain on there were rows of blue-tinted dots near the
  building (top of the view at zoom 21, pitch 70), also with depth test off.
  They were not seen without terrain. Not investigated.

Not checked: stability while panning and zooming over steep terrain with
real data at high elevation (there is none locally), the cost of terrain on
frame time, and globe projection.

## 2026-11-15 — Kawazu loop mesh `08OF4060` downloaded and its header read

Downloaded `08OF4060.zip` (2,939,949,911 B, SHA-256 `3c1403f1…4f9c24`, from
`2019/MMS/Ground/08/OF/40/` of the Virtual Shizuoka bucket) into `data/`
(not committed). It holds one file, `08OF4060.las` (6,684,694,805 B).
Header, read by streaming the first 375 bytes out of the zip (not extracted):
LAS 1.2, point format 3 (RGB + GPS time, 34 bytes per record), producer
Aero Asahi Corp., **196,608,664 points** (the 200 million estimated from the
zip size). Scale 1 mm. Plane rectangular zone VIII bounds: easting
40,001.8–40,380.4 m, northing −134,100.0 to −133,800.0 m (379 m × 300 m, so
the mesh is nearly full and the loop bridge, X = −133,954 / Y = 40,173, is
inside), height 177.1–245.2 m (68 m of relief). Mean density about 1,700
points per m², one fifth of Numazu's 8,700 per m² but 200 times the points.
Not yet read: color content, classification, the actual distribution of
points over the loop bridge.

## 2026-11-15 — streaming voxelisation of the Kawazu mesh (196.6 million points)

`VoxelAccumulator` (`src/pointcloud/voxel-accumulator.ts`) feeds points one at
a time into a typed-array hash table; `npm run measure:stream` reads a LAS
file in 64 MB chunks. Checks and measurements (Apple M1, Node 22):

- On Numazu (`08NE2701`) it reproduces the in-memory counts exactly:
  29,989 voxels at z19 (12.2 cm) and 7,639 at z18, the same as the demo
  draws. A unit test compares it with `fitVoxelGaussians` on synthetic points
  (positions to 1e-9, scales and colors to 1e-6, same supports).
- On `08OF4060` (196,608,664 points, 6.68 GB LAS) one pass with both grids
  took 22.2 s (8.8 million points per second), peak RSS 0.81 GB.
  Occupied voxels: 1,232,293 at z18 (24.5 cm, 160 points per voxel) and
  4,384,382 at z19 (12.3 cm, 45 points per voxel).
- So the coarse profile for this mesh would hold about 4.4 million splats at
  z19, about 70 MB of 16-byte records before tile overhead, plus 1.2 million
  at z18. Against COPC the ratio is not measured here; Numazu's COPC was 5.3
  bytes per point, which would put this mesh's COPC near 1 GB (extrapolation,
  not a measurement), so the ratio would be of the order of 0.07.
- The accumulator is not the limit; what comes after it is. 4.4 million
  Gaussians as JavaScript objects, then placed splats and tile splitting, are
  a few GB of heap. Next: fit and write one tile at a time.

## Kawazu mesh 08OF4060 at 50 cm and 25 cm (2026-11-15)

`npm run build:tileset` (scripts/build-tileset.ts) streams a LAS file into one
accumulator per voxel size and builds the pyramid from them
(`buildPyramidFrom`); one level per tile, cells = tile width / 512 at each zoom.
Run on the 196.6 M-point Kawazu MMS mesh (zone 8), built and viewed with
`?terrain=1`:

| set | zooms | cell at maxzoom | splats at maxzoom | all tiles | build time, RSS |
| --- | --- | --- | --- | --- | --- |
| `kawazu-50cm` | z16, z17 | 49 cm | 318,817 | 6.33 MB (6 tiles) | 20 s, 0.68 GB |
| `kawazu-25cm` | z16, z17, z18 | 24.5 cm | 1,232,293 | 26.0 MB (13 tiles) | 36 s, 1.46 GB |

- The 50 cm estimate (about 6 MB for the finest level) matched: z17 is 5.1 MB.
  Against the extrapolated COPC of about 1 GB these are about 0.006 and 0.026
  (the COPC size is itself an extrapolation, not measured).
- On Numazu the streaming builder gives the same splat count per tile and the
  same x, y. About 6 % (z18) to 12 % (z19) of the records differ in the
  last bit of z (1 mm), a color level or the rotation code, from a different
  summation order. It is not byte-identical.
- Looked at at zoom 17.3 and 18.6, pitch 45–55: both show the loop, the
  pillars and the trees. 50 cm is visibly coarser: lane markings and the
  railings blur into patches, tree crowns become blocks. 25 cm keeps the road
  surface and the pillar shapes. Judged by eye in one browser; no frame time
  or image metric was taken.

## 2026-11-15 — Slow loading in the browser pane was the hidden pane

While comparing Kawazu sets the demo page sat on "loading..." for 30 to 60 s.
`performance.getEntriesByType("resource")` showed all requests to the local
server and to stars finished within 0.2 s, then nothing until the DEM TileJSON
request (made in `map.on("load")`) started at 60.3 s. The page's own timings
(`dorayaki.report()`) were small: fetch 97 ms, decode 669 ms, upload 103 ms for
388,755 splats (6.2 MB). The Browser pane was hidden (`tabs_context` said so);
a hidden page runs as a background page and its animation frames are throttled,
and MapLibre's `load` waits for a rendered frame. After showing the pane and
reloading, `load` fired at 447 ms, and fetch 132 ms, decode 90 ms, upload
84 ms, the page ready within about 10 s (the check happened after a 10 s wait).
So the slowness was a property of measuring in a hidden pane, not of the demo.
What it does not show: behaviour on a slower GPU or phone, or with tile counts
far above 6; the demo still fetches and uploads every tile at start.

## 2026-11-15 — dorayaki-kawazu.pmtiles on stars; Martin 1.14 does not read gzip MLT tiles

- The first archive (Surfel Block v5, gzip tiles, 15,952,873 B) was uploaded
  with hfu authenticating. Martin did not register it: its log
  (`systemctl --user status martin`; `/home/stars/martin.log` is old) said
  `reload apply failed; retaining baseline for retry error=PmtilesError(
  InvalidMetadata("Format Mlt and compression Gzip are not yet supported"))`, and
  `/dorayaki-kawazu` was 404 (Martin's catalog lists a source only when it
  loads). The file was replaced by a raw-tile archive (23,357,992 B, SHA-256
  `042e4dce...b3dbc`), which Martin registered within seconds.
- Served tiles equal the local files byte for byte; Cloudflare does not
  compress them in transit (6,333,031 B for the largest tile with
  `Accept-Encoding: gzip, br`).
- The Pages site was rebuilt with both tilesets listed from stars. Numazu is
  still a version 4 archive on stars; the version 5 decoder reads it (37,628
  splats). Kawazu loads with terrain and splat scale 1.3 by default.
- A browser pane that has been hidden again between steps stalls MapLibre's
  `load` (no basemap or DEM request is made); show the pane and reload.

## 2026-11-16 — nine-mesh area on stars; the demo streams tiles; the terrain is lowered 2 m

- `dorayaki-kawazu-area.pmtiles` (132,030,481 B, 46 tiles) is on stars. The first
  `ssh spacex.optgeo.org` of the day timed out at 180 s while the Cloudflare Access
  window waited for hfu; with `ConnectTimeout=300` it passed once he approved.
- The demo now fetches only the tiles in view (nearest nine of the selected zoom)
  and swaps the set when complete. Before it, `?fixture=kawazu-area` requested all 46
  tiles (132 MB; fetch 0.8 s, decode 3.2 s, upload 2.1 s locally); after it, zoom 16.4
  requested 9 tiles (25.8 MB) and the zoom 17.6 view 12 (59 MB, now capped at 9).
- Terrain: the DEM is up to 2.4 m above the point cloud's ground (E010); the demo
  lowers it by 2 m (`?terrainshift=`). MapLibre's `raster-dem` custom encoding takes
  `baseShift` with the opposite sign to what the name suggests (elevation = decoded -
  baseShift).
- `map.once('idle')` never fired on the demo page (the custom layer keeps repainting
  or the terrain keeps loading), so a script that awaits it hangs; use a timeout.
- Later on 2026-11-16, at hfu's request, stars was left with one Kawazu archive:
  `dorayaki-kawazu.pmtiles` (single mesh, 23,357,992 B) was removed and
  `dorayaki-kawazu-area.pmtiles` renamed over it (`rm`, 8 s, `mv -n`). The new source
  appeared within the first poll, its tiles equal the local files, and
  `dorayaki-kawazu-area` returns 404 (TileJSON and tile). The local copies were renamed
  alike: `demo/tiles/kawazu` is the area, `kawazu-single` the first version. Until the
  PR that changes the demo is merged, the live site (which fetches every tile of a
  TileJSON) loads the 132 MB archive in full.

## 2026-11-16 — after the merge: stale tiles at the edge; the TileJSON URL is versioned

Checked the live site (`dwg7.unopengis.org`) after PR #12 was merged: the page code was
new, but it drew the old single mesh (4 tiles, 550,330 splats). Cloudflare served
the old `dorayaki-kawazu` tiles (age about 1,770 s, `cf-cache-status: HIT`) for the
live origin, and cached 404s for tiles that now exist: 20 of 46 tiles stale; other
origins and `?cb=` saw the new files. The TileJSON itself had expired and was fresh.
`https://stars.optgeo.org/dorayaki-kawazu?v=20261116` returns a tile template with
`?v=20261116`; those URLs returned the new tiles (MISS). The site is built with that
URL. Lesson: after replacing an archive under an existing name, check the live origin
with `curl -sI -H 'Origin: https://dwg7.unopengis.org' <tile>` and bump `?v=`.

## 2026-11-16 — zoom-out instability: heap and lost contexts (E011)

- Decoded `Splat` objects were retained after upload (about 280 bytes per splat: 739 MB at
  z17, 1,058 MB right after z17 to z16). Now instance data (56 bytes per splat) is built at load
  and dropped after upload: 420 MB fresh at z17, 229 to 383 MB over a zoom sequence.
- After `WEBGL_lose_context` loseContext/restoreContext the `surfels` layer was gone from the style
  and never came back (MapLibre 6.16.0 restores its own layers only); the demo now adds a new layer
  on `webglcontextrestored` and reloads the tiles (1.9 s).
- The per-zoom sparse threshold factor is 10 from now on (111.0 MB for nine meshes against
  132.0 MB with 4; the z16 view of the showcase angle is 10.8 MB instead of 26.9 MB).
- Tooling: a script run in the pane executes in the *fronted* tab; after the user clicks another tab
  it silently runs there. Pass `tabId` to `javascript_tool` and `tabs_select` first.

## 2026-11-16: factor-10 Kawazu archive hosted

`dorayaki-kawazu.pmtiles` on stars was replaced by the factor-10 area build
(110,972,600 B, SHA-256 `90afb84f...`, matched on the host). Tiles 15/29030/13002 and
17/116123/52009 returned 200 with the Pages origin; the first is byte-identical to the
local file. The TileJSON URL is versioned `?v=20261117` (new edge-cache key).

## 2026-11-16: PMTiles writer gets leaf directories

The writer used to throw when the root directory did not fit in the first 16 KiB. It
now moves entries into equal leaf directories (starting at 4,096 entries, growing by 20 %
until the root fits); small archives are byte-identical to before. A test writes 40,001
tiles (uncompressed and gzip directories) and reads samples back with the reference
`pmtiles` reader. Not tried: stars' Martin reading such an archive. The writer still builds
the whole archive in one `Uint8Array`, so an archive of tens of gigabytes needs a
streaming writer (found while doing this; not done).

## 2026-11-16: white holes in the data at low zoom with terrain (zoom 12.7)

Seen by hfu at zoom 12.7 on the Pages site: the Kawazu data had white patches. Terrain off: no
patches (zoom 12.7 and 14.4). Cause: MapLibre builds the terrain from DEM tiles of about the map's
zoom; at zoom 12.7 the terrain differs from that at zoom 16.6 by -11.7 to +13.7 m (64 points, median
+1.0 m), at 14.5 by -2.3 to +2.7 m (`map.queryTerrainElevation`), so it lies above the splats (which
sit 2 m below the fine ground) in places and hides them.

Tried, at zoom 12.7, with terrain on: splats lowered by 12 m and by 40 m: *more* white (my first
change had the sign wrong; the terrain is above the splats, so lowering them hides more). Splats
raised by 12 m: one small hole left; by 22 m: a few specks. The demo now raises the splats by
`terrainLift(zoom)` = 9 m per zoom level below 15, capped at 40 m (20.7 m at 12.7; 31.5 m at 11.5;
none at 15 or above), set on every zoom event when terrain is on (`demo/src/terrain-lift.ts`).
Looked at zoom 14 and 11.5 (no holes at 14); the slope and cap are tuned by eye on this one area, and
the 40 m cap is an assumption. A different region needs its own check. Raising the data makes it hover
over the basemap by up to 20 to 30 m at zoom 12 (a pixel there is about 25 m).

## 2026-11-17: the Kawazu archive on stars is Surfel Block version 6

`dorayaki-kawazu.pmtiles` on stars is now the version 6 build (83,230,962 B, SHA-256 `9f416dcb...`), replacing the
version 5 file (110,972,600 B). Pages (PR 18, merged the evening before) already read version 6; the version 5 data
of that site was checked first (6 z17 tiles, 25,460,650 B, 1,591,264 splats, as before). The first upload had the wrong
centre (the merge takes it from the first tileset: mesh 08OF4050 had been listed first); fixed by writing the archive
again from the same tile files with the centre of 08OF4060. TileJSON URL: `?v=20261117v6b`.

## 2026-11-17: review of the class plane

An independent review (ten findings) and a review of the specification changed the class plane: codes are 0 to 127 (128 to 255 reserved and
rejected), a reader inflates at most `count` bytes, the builder refuses `DORAYAKI_CLASS_PLANE=1` without the adaptive merge (it would have written
code 242 for every splat), the merge refuses to join planes of the wrong length, the demo computes the vegetation guess only while a class
feature is on, and the legend is cleared. Inflating the planes of 785,133 splats took 305 ms in the browser (the earlier note of 0.1 s per million
splats was not measured; it was about 0.39 s). Details and the table of findings: documents/format.md "Review".

## 2026-11-17 (evening): the Kawazu archive on stars has class planes

`dorayaki-kawazu.pmtiles` on stars is now the version 6 build with class planes (84,036,082 B, SHA-256 `bc5193b0...`, equal on the host); served tiles z15 and z17
byte-identical to the local files; TileJSON `?v=20261117c`; centre the loop bridge. The earlier file (83,230,962 B, SHA `9f416dcb...`) is kept locally as
`demo/tiles/dorayaki-kawazu-v6b.pmtiles`. Until the site that points at `?v=20261117c` is merged, the live site (still on `?v=20261117v6b`) gets cached plane-less
tiles for up to four hours and, for tiles not in the edge cache, tiles with planes: both decode.

## 2026-11-17: colour is now color (a breaking change)

The spelling was unified to American English everywhere: identifiers and API fields (`Gaussian.color`, `colorTolerance`, `classColor`, `u_class_color`, ...), the
demo's URL flag (`?color=class`, was `?colour=class`), its element ids, the environment variable `DORAYAKI_ADAPTIVE_COLOR` (was `DORAYAKI_ADAPTIVE_COLOUR`; the
builder stops with an error if the old one is set, so it cannot be ignored silently), and all documents and comments. Old links with `?colour=class` show the
stored colors. The data is unchanged: no tile, block or archive format changed; manifests written before keep the key `colourTolerance` in their stats and nothing reads it.

## 2026-11-17: panning toward higher ground brought the camera onto the slope; the demo now keeps the zoom

Observed on the site (MapLibre GL JS 6.16.0, Kawazu, terrain on, window 1288 x 1063) from
`#map=17.72/34.792253/138.939012/97.9/59`, with pan drags that move the center west, up the valley side (400 px each):

- The camera stays at 454 m above sea level for seven drags while the ground under it rises from 166 m to 422 m; the
  eighth drag ends with the camera 1.6 m above the ground. The zoom after each drag: 17.37, 18.05, 18.09, 18.37, 18.45,
  18.30, 19.07, 18.83. Continued by hand, it ended at zoom 22 (the maximum), 24 m from the center and 18 m above the
  ground, on a slope with no point cloud: a white page.
- The zoom changes between `dragend` and `moveend`, with no `zoomstart` or `zoomend`. MapLibre holds the center's
  elevation during the drag and, at its end, puts the center on the terrain with the camera left where it is.
- With the zoom put back at `moveend` (`demo/src/pan-zoom-keeper.ts`), twelve of the same drags (2.7 km) keep zoom
  17.72; the camera rises with the ground (388 m to 784 m) and rests 82 to 307 m above it. The lowest during a drag
  was 24 m. The camera moves in one step when the drag ends, by as much as the ground under the center changed
  (about 200 m at the largest).

Not addressed: a right-drag that raises the pitch past about 78 degrees at zoom 18.6 over the loop bridge brings the
camera to the slope behind it. MapLibre keeps it on the terrain with no clearance, which is inside the point cloud
(trees and the bridge stand above the DEM), and the drag's end moved the center about 600 m and the zoom from 18.61
to 16.87.

## 2026-11-22: the camera sinks onto a slope and the splats in front of it vanish (terrain on)

Observed in the demo (`?fixture=kawazu-stars`, MapLibre GL JS 6.16.0, terrain on): at zoom 20, pitch 78, bearing 90 (looking
uphill), moving the center east in 10 m steps (`jumpTo`) took the camera's height above the ground under it from 30 m to
6.7 m to 0.6 m. MapLibre then lowered the pitch (78 to 68) and the zoom (20 to 19.93) itself but left almost no clearance;
the lower-left half of the screen turned white with a sharp diagonal edge (no splats). Drawing without the depth test
brought back part of it (terrain hiding splats); the rest was right in front of the camera (near plane). This is the
situation of maplibre-gl-js#1542 (camera inside terrain), still open there.
A blink when DEM tiles load was not reproduced: the center elevation moved from 508.60 to 508.69 m when the z16 DEM tiles
arrived, and the white fraction stayed under 1 %.
Workaround in the demo (camera-clearance.ts): on `move`, lower the pitch around the same center just until the camera is
15 m above the ground under it (`?clearance=<m>`, 0 = off). Same path afterwards: clearance 15.0, 14.9, 51, 61, 68 m, zoom
stays 20, pitch 56; no white area; pushing the pitch up again stays at the clamped value (no oscillation). Not measured: a
real mouse drag, other bearings, the effect on the frame rate. The pitch does not come back up when the camera moves to
lower ground (it only ever lowers it).


## 2026-11-22: a color grade on the stored colors (`?vivid=`)

The point cloud's colors are dark (the splats on screen in Kawazu, z18.8 pitch 55: mean RGB 66, 69, 64 of 255 with the shading, 68, 71, 67 at z18.5). Judged by eye with CSS filters over the demo canvas (the whole canvas, after shading): brightness 1.35, contrast 1.2, saturation 1.6 reads as natural and clearly more vivid (green canopy, bluish water); brightness 1.6, contrast 1.3, saturation 2.2 is garish and clips the highlights.
`?vivid=<s>` does it in the vertex shader on the stored color, before the shading (gpu-surfels.ts `GRADE_GLSL`): brightness 1 + 0.35 s, contrast 1 + 0.2 s about mid gray, saturation 1 + 0.6 s, clamped. s = 1 is the first setting above and is the default for the point-cloud tilesets (the synthetic fixtures keep s = 0); `?vivid=0` leaves the stored colors. Class colors (`?color=class`) are not graded. Nothing stored changes.
Measured with the same view: mean RGB 66, 69, 64 at s = 0 and 87, 94, 82 at s = 1 (brighter by about 30 %, green up a little more). It looks milder than the CSS preview, which also stretches the shaded values; larger s (1.5, 2) was not judged yet. Not checked: the soft look (`?look=soft`) and the dark basemap together, the program for the 16-byte records (versions 4 and 5) and the one for decoded splats got the same edit but were not run (Kawazu is version 6, the 12-byte program).
Strength tried on the same view (z18.8, pitch 55; mean RGB, mean saturation max-min over max, share of pixels above 250): s = 0: 66, 69, 64, 0.118, 0 %; s = 1: 87, 94, 82, 0.232, 0.01 %; s = 1.5: 99, 109, 93, 0.272, 0.03 %; s = 2: 110, 125, 103, 0.302, 0.08 %; s = 3: 131, 149, 121, 0.318, 0.21 %. Saturation gains fade after s = 2 while brightness keeps rising. By eye 1.5 is rich without looking hazy, 2 is a little washed. The default for the point-cloud tilesets is now 1.5.

## 2026-11-22: the look panel, the soft look and the dark basemap as defaults

The demo has a "look" section in its panel (demo/src/controls.ts): sliders for `vivid`, `shade`, `extent` (splat size), the soft look's core, size and edge (`softcore`, `softscale`, `softfalloff`) and the camera clearance, a soft-look checkbox and a basemap select. The sliders edit one state (`tune` in main.ts) that the layer follows at once; the address bar carries the values that differ from the defaults (`link` copies it, `reset` restores the defaults). Changing the basemap reloads the page (a style swap drops the custom layer).
Defaults changed for the point-cloud tilesets: the basemap is bvmap-nightsky (`?basemap=starlight` for the light one; the page behind the map is `#2f3a30` so that the faded basemap leaves no white), and the look is soft with core 0.85, size 2, edge 5.5 (`?look=flat` for opaque ellipses). Tried on Kawazu z18.8 pitch 55: the earlier values (1, 1.8, 6.5) look like feathered discs; (0.7, 2.4, 4) is watercolor-blurry and loses the detail; (0.85, 2, 5.5) keeps the detail with soft edges. Frame rate while turning the view by 120 degrees over 3 s on an M1 (this pane): 56.2 flat, 52.5 soft. The synthetic fixtures keep the flat look and vivid 0.
Not checked: frame rate on weaker GPUs, the soft look on the 16-byte (versions 4 and 5) programs, phone widths.

2026-11-22 (evening): flat ground at Kawazu z20.01 (`map=20.01/34.7906622/138.9395881`, looking straight down) showed small dark diamonds at the corners where four neighboring discs meet, in a regular diagonal lattice, with the soft core at 0.85 (the same effect as the E018 hole pattern below core 0.75, only milder). With `?softcore=1` the diamonds are gone; the equal-sized round discs on the grid are still visible but much calmer. The default `softcore` is now 1. Observed on this one spot looking straight down only; not checked: tilted views, vegetation and building edges, whether the harder rims are noticeable there. If the lattice of equal discs still bothers, the next candidate is a deterministic per-splat jitter of position and radius in the vertex shader.

2026-11-22 (evening): `?jitter=` (default 0.6 for point-cloud tilesets, panel slider): a hash of the instance index shifts each splat inside its own plane by up to `jitter / 2` of its semi-axes and enlarges it by up to `jitter / 2` (never shrinks, so no gap opens); the same offsets in both passes and every frame, in both shader programs (12-byte and decoded-splat programs; the 12-byte one ran here, the other was not run). At Kawazu z20.01 looking straight down with `jitter=0.6` the diagonal lattice of equal discs is gone and no dots reappear; z19.5 pitch 60 looks fine, no console errors. The default is 0.6 for the point-cloud tilesets (like `vivid`) and 0 for the synthetic fixtures, whose regular layout is the point of them. Not measured: frame rate, effect on vegetation and building edges.

2026-11-23: tiles under the camera vanished in a tilted view (Kawazu, `map=17.46/34.789206/138.947743/-30/60`, 2000 x 1230 window): the streamer keeps the 9 tiles nearest to the centre of `map.getBounds()`, and with pitch 60 the bounds run out towards the horizon, so their centre lay about 0.002 degrees (roughly 200 m) north-west of the point the map looks at; the south-east tiles under the camera (116125/52011, 116126/52010-52011, all present in the archive) were the ones cut by the limit of 9. `viewTiles` and `TileStreamer.update` now take the map centre as the point to measure from (main.ts passes `map.getCenter()`; the bounds' centre stays the default and the mixed selection is unchanged). Same view afterwards: 116125/52010 first, then 116125/52011, 116124/52010-52011, and the foreground is filled, at the default window and at 2000 x 1230. Not changed: the limit of 9 itself, so a very low camera or a very wide window can still cut tiles at the edges; `?mixed=1` (24 tiles, by distance from the camera) was not tried on this view.

2026-11-23: first build of one Open Nagasaki sheet (Sasebo, `01JE3513`, 7.34 million points, 9.8 points/m2, all class 1, RGB present): 7.58 million splats over z15 to z17, 91.0 MB (121 B/m2) with the plain recipe, 210 s, 0.7 GB. In the local demo it reads as an aerial photograph in 3D; z16 (1 m voxels, 3.5 points per voxel) looks good, z17 (1.5 points per voxel) shows white gaps at zoom 18.6 unless `?extent=1.8`. The tileset's attribution was hard-coded to the Shizuoka text and is now `DORAYAKI_ATTRIBUTION` when set. Details and the open points in documents/datasets.md. Not done: adaptive recipe, a second sheet, terrain.

2026-11-23: two Open Nagasaki sheets (Sasebo `01JE3513` + `01JE3531`, 13.8 million points): `build:tileset` in one process died with "heap out of memory" after 13 minutes (the same single sheet takes 210 s); `build:tiled` with 3 workers did both in 47 s (max 0.84 GB per tile job), 6.14 million splats, 73.7 MB, 51 tiles. The tile-aligned build is what makes an area of this size possible on 8 GB. Seam not seen at sheet edge at zoom 18.2 pitch 50 (one view); recipe not tuned for 9 to 10 points/m2. See documents/datasets.md.

2026-11-23: Sasebo hosted: `dorayaki-sasebo.pmtiles` (73.7 MB, two Open Nagasaki sheets, tile-aligned build) on stars, TileJSON `https://stars.optgeo.org/dorayaki-sasebo?v=20261123a`; `sasebo` is a fixture of the site build via `DORAYAKI_SASEBO_TILEJSON`, with terrain and splat size 1.3 by default. Checked: the site build served locally loads the tiles from stars; a tile equals the local one. Not checked: the deployed Pages page (after the merge), other browsers and GPUs. Start view of the site is zoom 18.5 near a wooded slope; `#map=16.4/33.1768/129.7215/-30/62` shows the town.

2026-11-23: the zoom put back by `pan-zoom-keeper.ts` at the end of a pan drag was a `jumpTo`; a screen recording of Kawazu (zoom 18.24, terrain on) shows the zoom wandering to 17.95 and 18.42 after drags and being snapped back to 18.24, which reads as a lurch right after the drag. It is now an `easeTo` (`?zoomease=<ms>`, 0 jumps). 450 ms was the first value; after trying longer ones by hand (1500 at pitch 73, Kawazu) the default is 1500 ms, which reads as a slow camera drift back rather than a correction. A new drag or zoom during the ease stops it, and a new drag heads for the zoom the ease was heading for; a `moveend` while a drag is under way is ignored. Covered by unit tests with a fake map (264 pass). NOT verified live: a real drag could not be produced in the Browser pane (synthetic drags did not end the way a mouse drag does, and a `jumpTo` fires `zoomstart`, which the keeper takes for the user's zoom), so how it looks and whether MapLibre's own change at the end of the drag is itself abrupt (that part this does not touch) are still to be seen by hand.

2026-11-23: E022 step 4, the streaming PMTiles writer (`src/pmtiles-file.ts`, `writePmtilesFile`): tiles are read once each in tile-ID order into a temporary data file, then the header, directories and metadata are written and the data copied behind them; the archive's header part is shared with `writePmtiles` (`pmtilesHead`). `build:tiled` now reads the tile files from disk for the archive. The two-sheet Sasebo archive is byte-identical to the one built with the in-memory writer (SHA-256 `f49dc400...`, 44.5 s, 0.88 GB peak). 600 synthetic tiles of 2 MB (1.26 GB): peak RSS 85 MB against 827 MB in memory (understated: mostly zero pages). 270 tests pass. The z17 tile jobs and the z16 and z15 pieces were not changed.

2026-11-23: Sasebo widened to eight Open Nagasaki sheets (6 km2, 37.85 million points) with `build:tiled` and the streaming writer: 104 s, 145 tiles, 17.0 million splats, 204.0 MB, at most 1.05 GB per process. The demo refused the TileJSON (164 tiles against a guard of 64, and a country-sized bound overflowed the stack before the guard): the guard is now 4,096 and counts first. Nine-tile limit and `?mixed=1` numbers in documents/datasets.md; the count of tiles is a poor budget (z17 tile 0.1 million splats, z16 tile 0.3 million). Not hosted yet; replacing `dorayaki-sasebo.pmtiles` under the same name needs the new site deployed first (the old site would refuse 164 tiles).

2026-11-23: the stars archive `dorayaki-sasebo.pmtiles` is now the eight-sheet one (203,951,931 B, 6 km2, SHA-256 `ed7f8d01...`); the TileJSON pin of the site is `?v=20261123b`. The old pin `?v=20261123a` serves the new file once Cloudflare's 4-hour copies expire (the deployed site lists up to 4,096 tiles, so it copes). Not checked: the deployed page after the merge.

2026-11-23: size against 3D Tiles point clouds (documents/datasets.md, `npm run measure:pnts`): the published Open Nagasaki 3D Tiles (Smart Maps, `.pnts`) carry 15.0 bytes per point (measured on six files' headers); on Sasebo airborne points gzip/brotli bring that to 11.3 to 12.6 and 16-bit positions to about 8 (Kawazu airborne: 7.8 to 9.3). Dorayaki is 2.8 times smaller than `.pnts` at Sasebo (204 MB for 37.85 M points; 1.5 times smaller than 16-bit + brotli) and 85 times at Kawazu (83.9 MB for 476 M points; 44 to 47 times). The advantage follows density, because splats, not points, are stored; the price is the individual points. Draco and a real 3D Tiles tool were not run.

## 2026-11-23: `?mixed=1` drew the far tiles empty (Sasebo)

Observed at Sasebo (`?fixture=sasebo&mixed=1`, camera 16.6 / pitch 45 to 60): everything north of the view centre was dark although 20 tiles were "drawn".
The layer's tile list showed the z16 tiles with `packed: 0` (the float-attribute path) and no splats, while the z17 tiles were packed and visible.
Cause: the demo hands each tile's data to the layer and drops its own copy. With `staged`, the z16 stage set and the final set share z16 tiles; the
final `setTiles` replaced the stage set before the next frame applied it, so those tiles reached the layer the second time with no data and were uploaded empty.
Fix: `inheritPendingData` (`demo/src/pending-tiles.ts`) gives a tile arriving without data the data of the same tile in the unapplied set. After the fix the same view
draws 20 tiles, 3.68 million splats, 44 MB, and the far half is filled (nine z16 tiles of the default selection: 2.60 million splats, 31 MB).

## 2026-11-25: smaller low zooms, z14/z13 and a covering view budget (E024)

A per-tile size target (merge harder where the piece is over its share) brought the low-zoom tiles of the 32 Sasebo sheets from 4 to 5 MB on average and 16 MB at most to 0.6 to 0.9 MB and 1.7 MB at most, with z14 and z13 added;
the archive went from 1.23 GB to 0.71 GB (z17 is now 86 % of it). The viewer's `?mixed=1` now covers the view with the coarsest tiles and refines the nearest within 40 MB / 4 million splats; a tilted view at zoom 16.3
filled the screen with 29 MB, and a view of the whole area at zoom 13.8 took 6.0 MB (63 MB before at zoom 15.2). Compounding merge scales per zoom were too strong (z15 at 2 %); a flat scale or the target is used instead.
Details: documents/datasets.md.

## 2026-11-26: shot player, step 1 of the camera direction note

`demo/src/shot-player.ts` plays a hand-written shot script (`?shots=sasebo` is `demo/shots/sasebo.json`, the worked example of
documents/demo.md, moved from documents/). Played in the local demo (`?fixture=sasebo-32q&terrain=1&extent=1.3&mixed=1&shots=sasebo`,
Browser pane shown): the five shots (hold, crane, traverse, orbit, dolly) ran through in 38 s and ended at zoom 18.1; a wheel input during the traverse stopped it at once
and the wheel's own zoom then applied. Tiles followed the camera (sampled every 3 s: z15 at the crane, z16 in the orbit, z17 at the end of the dolly).

How the camera is approximated (centre/zoom/pitch/bearing with one `jumpTo` per frame; no FreeCameraOptions): the map centre is the look-at point and the camera stands
`distance` metres from it (`distanceForZoom` / `zoomForDistance`, added to camera.ts from the relation cameraModel already used). `alt_m` is the height above the look-at
point (distance x cos pitch), so with terrain it is the height above the ground at the subject, not above the ground under the camera. `radius_m` is the horizontal stand-off,
`range_m` the straight distance. A quantity a shot does not give is kept from the camera as it is. Consequences in the example:

- crane (shot 2): the example gives only the altitudes; the stand-off and bearing are the hold's (about 600 m, -30 degrees), so it starts at pitch 84 and ends at 39. The look-at point
  moves from the town to the bay at its start: a cut.
- traverse (shot 3): the look-at point travels; the camera's distance is interpolated on a log scale and pulled back by up to half again in the middle (`TRAVERSE_PULL_BACK`, a player constant, not script data).
- orbit (shot 4): `alt_m` 400 and `radius_m` 800 fix the camera, which then looks down at 63.4 degrees; the script's `pitch` 55 cannot also hold and is not used (a console warning). It starts
  with a cut into that radius and height, from the bearing the camera has, and sweeps 360 degrees clockwise (`sweep_deg`, default 360).
- dolly (shot 5): pitch and bearing stay; the distance goes to `range_m` on a log scale.

camera-clearance.ts runs on every `move`, so after each `jumpTo` it may lower the pitch where the camera would come within 15 m of the ground under it; the next frame sets the
script's pitch again. They do not fight in a visible way in this script (the lowest camera is 60 m above the subject, and the crane's first frames kept pitch 84); a low shot over a slope would
show the clearance winning frame by frame. Not done: `track`, the scene index, storyboard stills, the agent bridge; `?shots=` on the Pages site (the shots directory is not part of the single-file build).

A bug found while checking it: `selectBudgetedTiles` (E024) kept a coarse tile whole when one of its children was missing, as `selectMixedTiles` does. The z13 and z14 tiles are much larger than the
data, so a close view near the data's edge stayed one z13 tile (the end of the dolly showed 1 tile, 15,823 splats, at zoom 18.1). It now refines into the children that exist (9 z17 tiles there).
The hosted site has the bug until it is rebuilt.

Follow-up the same day: hfu saw the camera "wobble in height as if it followed the terrain". With terrain, MapLibre keeps the map centre (the look-at point) on the ground
under it at every frame (`centerClampedToGround`), and the camera stands relative to that point, so a travelling look-at point carried every bump of the ground into the camera.
The player now switches that clamping off while it plays (and restores it at the end) and gives `jumpTo` an `elevation`: the ground at the first and the last look-at point of
each shot, interpolated with the shot's easing. In a run of the Sasebo script the ground under the look-at point ranged from 0 to 61 m and differed from the player's
smooth height by up to 56 m, which is how far the camera had been lifted and dropped before. (A frame-by-frame measure of the camera's height was attempted but the page
ran at 22 frames in 50 s while the pane was not in front, so no smoothness figure is claimed; the look is for hfu to judge.) Not changed: the zoom-dependent lift of
the splats (`terrain-lift.ts`), which also moves the splats against the terrain while a shot zooms; to be looked at if a heave remains.

Second follow-up (2026-11-26): hfu asked to see when playback ends, and how a tour starts on GitHub Pages. Within the present architecture (no seek, no
rewind): a small control (`shot-control.ts`, top right) shows "Playing 2/5 · crane · 12 / 38 s" with a progress bar and a Stop button, then "Finished" or
"Stopped by your input" / "Stopped" with Replay (the script again from its first shot; the timeline is pure, so a scrubber would be possible later, but none is built). Its own
clicks are not taken as manual input (`ignoreInput`). On Pages: `npm run site` now copies `demo/shots/*.json` to `docs/shots/`, so `?shots=sasebo` works there, and
a tileset listed in `TOURS` (`sasebo`) shows the control with a Play tour button without starting by itself. Checked in the local demo (Play tour, Finished, Replay, Stop → "Stopped at 1 / 38 s")
and on the built site served from a local copy of `docs/` under `/dorayaki/` (`?fixture=sasebo` with the stars archive: "Camera tour: 5 shots, 38 s"). In a pane that is not in front the
frames are throttled, so the time on the control jumps (4 s to 12 s in 3 s of wall time); playback follows the wall clock and still ends on time.

## 2026-11-27: a camera tour over stars showed no new tiles at all; tiles now arrive while the camera moves

hfu saw the Sasebo tour run past unloaded tiles on aalto (Apple M1, 8 GB). Measured on the Pages site (stars through Cloudflare, cold): during the 38 s tour **no set was handed
to the layer** (2 deliveries, both before it started; the 6 z17 tiles of the start view stayed on screen to the end), while single tiles took 5.6 to 12.9 s on average and up to 37 s to
arrive. Locally (no network) the same tour got a new set about every second, and decoding and uploading took 0.37 s and 0.77 s in all over the tour: the machine was not the limit.
Cause: the streamer hands over a set only when all of its tiles have arrived, and a newer view replaces the set being loaded; a camera that keeps moving while tiles take seconds never
completes a set. (The frame times of these runs are not usable: the pane was not in front and the browser ran at about 1 frame per second.)

Changed (`demo/src/tile-streamer.ts`, on with `?mixed=1`): tiles are handed over as they arrive (at most every 250 ms), keeping a tile shown before where a new tile overlapping it has not
arrived (no holes; coarse and fine may overlap for a moment); the last 64 tiles are kept after they leave the set; the shot player reports the views 1.5 and 3 s ahead and the demo
prefetches what the view would choose there (at most 6 new loads each time). The demo no longer drops its copy of a tile's data with `?mixed=1` (a tile may be handed over again).
After: the same tour from stars had **34 deliveries during the 38 s**, the drawn zoom following the camera (z17, z16, z15 and back); 153 tile loads, median 214 ms, 90th percentile 9.8 s,
largest 18.5 s (part of the tiles were in Cloudflare's cache from the first run, so the medians are not comparable; the slow ones are tiles loaded for the first time). Not done:
measuring with the pane in front (frame rate), smaller z17 tiles (the remaining wait is transfer of tiles of up to 6.7 MB, 8.5 MB in the 168-sheet build).

## 2026-11-27: the whole of Open Nagasaki, on an external disk

The build machine got a 480 GB USB disk (one APFS volume after hfu erased it; it had a 537 MB HFS+ partition and a Linux partition). `data/nagasaki`, `data/virtual-shizuoka` and
`data/tiled-work` were copied to it, checked with a second rsync pass (no differences), and replaced by links, so the repository's paths still work (they do not while the disk is
detached; it came off once during the night). The download page's sheet list, saved by hand from the browser, gives 7,824 sheets and about 1.6 TB of zips (its sizes are the zips'; the LAS is about 1.45 times larger). A script outside the
repository downloads them one at a time with 60 s pauses, `01JE` around central Sasebo first (documents/datasets.md, last section). In its first ten minutes 9 files, no failures,
sizes equal to the copies fetched earlier. The 32 sheets held as LAS are downloaded again as zips; their LAS copies are to be removed once each zip is checked against them.
Documents reviewed on the same day: README, AGENTS, EXPERIMENTS (E022 step 4, E023, E024), and the stale status lines of the documents.

## 2026-11-29: the ground measured (E042); a fetch loop during tours

MapLibre's terrain at map zoom Z is the DEM of zoom floor(Z) - 1 (seen in the terrain's tile manager). Over Nagasaki and Kawazu the DEM
follows the data's ground (median the 2 m lowering); the terrain of low zooms lies above the ground by about 0.6 px of the zoom's
pixels (99.9th percentile) in both regions, so the lift is now 1.2 px of the current zoom instead of 9 m per zoom. Numbers: E042.

While measuring, every run of the Sasebo tour on the Nagasaki tileset fetched the same 217 tiles about 3,700 times (main: 4,044 times;
3.1 to 3.4 GB, mostly from the browser's cache): tiles are evicted and fetched again while the tour plays. A still view does not do
it (10 fetches in 35 s). Not fixed yet.

Fixed in E043: the route scheduler asked again for tiles the camera had passed (the cache dropped them on arrival), and the tour's
protected tiles left the cache no room for the look-ahead's tiles. The Sasebo tour now fetches its 212 tiles once each (main: 8,427
fetches, 6.98 GB, in the same warm run).

## 2026-11-30: holes in the 01JE data, found by the tour linter (E044)

Five z17 tiles over land have no splats in the 01JE tileset: three on the Hario side of the wide Hario Strait (112776/52769 to 52771,
hills to 48 m) and two on the Saikai side east of the Saikai bridges (112780/52773 and 52774, to 39 m). The shipyards tour looked at
the Saikai one for about 8 s; nobody had noticed it in the video. Whether these sheets are missing from Open Nagasaki itself is not
checked. The render mode (`?render=`) stalls before its first frame on this branch and on main's site; the normal demo works.
2026-11-30 (E045): adding Nagayo to a clone of the 01JE work area rebuilt only Nagayo's 346 z17 tiles; every other tile came out
byte-identical. Nagayo's files are named `01ke5811_org.las`, and the builder looked up the color project by the file name, so such sheets
were silently left unmatched (also 01JE's two Hirado-Matsuura sheets). Matched, Nagayo's mean color is within dE 1.3 of 01JE's (20 unmatched).

## 2026-11-30: the render mode's stall was a failed tile load left in flight

Reproduced with the Sasebo harbour plan (21 frames) over the local server: one tile request ended in `ERR_CONNECTION_RESET`, the
streamer kept its rejected promise as "in flight", so every set holding that tile was never handed over, `settled` stayed false and
the renderer waited at frame 11 with 38 of 39 tiles. The normal demo hides it (progressive delivery) but kept that tile missing. Now a
failed load is tried again (0.5, 1, 2, 4 s), then left out of that set and asked for again by a later one. With the fix the same plan
rendered all 21 frames, none incomplete; no load failed in that run, so the retry is checked by the tests only. Whether the stall
before the first frame on main's site (Nagasaki over stars) had the same cause is not checked.
Checked later the same day with main's site build from before the fix (`docs/`, no retry) over stars, the pane in view: the first 40 s
of the shipyards tour (nagasaki) and the harbour plan (sasebo), 21 frames each, both rendered to the end, none incomplete, no failed
load seen. The stall before the first frame did not come back, so its cause stays open: a failed load (fixed above) or a hidden pane
(the renderer waits for frames a hidden page does not draw). The site was rebuilt with the fix.

## 2026-11-30: a Dutch city through the builder (E047)

One AHN5 sub-tile of Rotterdam (GeoTiles 37HN1_09, 22.2 M points, 1.34 km²) went through PDAL (RD New to UTM 31N) and `build:tiled ... utm31n`
in 33 s and 27 s, into 32.6 MB of tiles. The Erasmus Bridge (deck, pylon, cables) and the Kop van Zuid towers stand in place. GeoTiles stores
RGB as 0 to 255 in 16-bit fields, which the builder would have turned black; scaled by 256 in PDAL. The colors look pale and cyan, and facades
are rows of discs with gaps between scan lines. z17 averaged 0.57 MB a tile where the tile is fully covered, under a third of the D31 cap.

## 2026-11-30: the second stage, Nagasaki city with Nagayo, and 01JE rebuilt under the cap

Built locally as `nagasaki-d27` (datasets.md): 1,718 sheets, 17,063 z17 tiles of at most 2.00 MB, archive 27.7 GB, 07:03 to 15:55. The tile
jobs took 23,270 s for 24.4 billion points, about 950 s a billion; the 01JE build of 2026-11-29 took about 1,600 s a billion and Nagayo
alone about 920. Why this run was faster than the 01JE one is not checked. The two Hirado-Matsuura sheets are now color matched. Across the
Nagayo and Nagasaki city line no step was seen in two views.


## 2026-11-30: a director plan's joints, and fill at low oblique views (E046)

Compiling the shipyards tour from a plan, every camera defect was at a joint between two shots and none was visible in the plan. The
orbit's camera stood over the DEM under it while the travel's stood over the subject's ground (-12 m at the Oshima quay): a 10 m step.
The player's corner rounding blended path heights across a straight vertex at a joint: the camera ended 7 m high. A point of interest
still in reach as a track ended pulled the last look-at 290 m off the next subject. A full orbit ending away from the way out left a
corner at the subject, rounded off: the next track's first look-at landed 14 m off. The flight log showed each one (acceleration up to
728 m/s², look-at speed up to 2,901 m/s); the linter showed none. Separately: seen at pitch 80 to 85 degrees, a footprint's share of the
frame's height is set by its near edge and hardly follows the distance (fill 2.6 to 3.4: range 805 m to 733 m); its share of the width
does (fill 0.5 to 1.5: 1,909 m to 823 m).

## 2026-11-30: Hong Kong Central through the builder (E048)

One CEDD 2020 LiDAR sheet (11-SW-8B, Central; 9.9 M points, point format 6, no RGB, no CRS record) went through PDAL (HK 1980 Grid to UTM 50N,
heights 1.23 m down, a color per class) in 13 s and `build:tiled ... utm50n` in 11 s, into 5.6 MB. Two IFC, the podiums, walkways and
trees stand in place with terrain off. With the demo's terrain on, the ground and everything low vanish under MapLibre's terrain: the
DEM stands more than 3 m above the data's ground in Central. The portal's download link is single-use, and the app's browser pane did not
save the zip (Brave did).
Why: the demo's DEM (mapterhorn-japan-bridge) has nothing deeper than z7 outside Japan (204 from z8), so MapLibre stretches a 600 m pixel
over Central, 9.5 m above the ground at the median. Upstream Mapterhorn reaches z12 there, a 30 m surface model, still 6.7 m above; in
Rotterdam it reaches z14 and matches the ground to 0.1 m. Hong Kong needs its own ground model: made from the sheet's ground class (1 m raster, gaps filled, Terrarium tiles, 396 KB), the demo
now shows Central with terrain on (`?dem=`).
2026-12-01: CEDD's 2020 DTM of the same sheet (0.5 m GeoTIFF, 7.5 MB against 283 MB of LAS) agrees with that ground model to
0.00 m at the median (p5 to p95 -0.07 to +0.06 m where both measured); it is now hk-central's terrain.
Rotterdam it reaches z14 and matches the ground to 0.1 m. Hong Kong needs its own ground model; terrain is off by default for hk-central.

## 2026-12-01: tile loads piling up, reproduced on a slow local link (E050)

Over a local 4 MB/s link (`serve:throttled`, the d27 archive), 12 camera jumps 1 s apart over Sasebo left up to 132 tile loads on their
way: every set the camera passed kept loading to the end, 159 MB of which 140 MB were tiles never shown, and the last view was complete
31 to 34 s after the camera stopped. A tour never had more than 27 on its way. With at most 6 loads at once, the view's set first and
loads nobody wants dropped or aborted, the same moves fetched 35 MB, 5 to 9 MB never shown, and the view was complete after 4 s. A
self-signed certificate is refused by the app's browser pane, so HTTP/2 (as through Cloudflare) was not reproduced locally.

## 2026-12-01: Open Nagasaki's index hides one side of a split sheet

The third stage (Togitsu, Isahaya-Omura) showed a wedge without data on the Nagasaki city / Isahaya line. The download index lists one
file per sheet code; the other municipality's file of the same sheet exists on the server (one tried, then 391 candidates checked by HEAD:
173 exist, 47.9 GB). Being fetched. The color step on the same line (Isahaya brighter and greener) is a separate matter (per-sheet and
regional color correction, proposed).

## 2026-12-02: the hidden sheets fill the wedge

With the 173 hidden sheets built in (stage 3b), the wedge without data between Nagasaki city and Isahaya is gone at the view where it was
seen, and the color step there is much softer: the city's part of the split sheets now covers the strip the Isahaya file's clip left open.
Not looked at on the other 40 mixed 2 km blocks.


## 2026-12-03: the whole Rotterdam sheet (E047)

25 sub-tiles of AHN5 37HN1 (739 M points, 31 km²) built in 13 minutes into 912 MB: 29 MB/km² for all zooms, z17 tiles 0.79 MB on average
inside the sheet, 14 at the 2.0 MB cap. Download 6.1 GB in about an hour, PDAL conversion 20 minutes.

## 2026-12-04: PMTiles read straight by the page (E052)

Source Cooperative answered a browser's range requests with CORS (206, readable `content-range` and `etag`), without a cache at the edge
(`no-cache`, `DYNAMIC`). Splat tiles read from a local archive were byte for byte the built tiles, and E050's cap and cancelling behaved
as over z/x/y. The `pmtiles` library keeps a failed directory read in its cache, so a retry needs a fresh instance.

## 2026-12-04: E050 over stars in ordinary viewing

Opening Sasebo and six jumps 3 s apart, tiles from the origin: with and without the cap of 6 the page fetched the same 71 to 73 tiles
(65 to 67 MB) and the views were complete about as soon; the page had at most 6 requests at once instead of 29, and a tile took 1.0 s on
average instead of 2.5 s. stars sends no `Timing-Allow-Origin`: the page cannot read time to first byte or sizes of its tiles.

## 2026-12-04: the entry page and the viewer apart (E054)

The addresses shared so far open the viewer unchanged through the new entry page. Numazu's former default view, the tileset's center
close in, left its small sample mostly above the screen; it now has its own start view.

## 2026-12-04: Rotterdam on the site, read from Source Cooperative

The first tileset served without a tile server: the page read the 912 MB archive with range requests and drew the start view in 4.0 to 5.8 s
from page start (13 tile loads, 11 MB), in a hidden browser pane.

## 2026-12-04: standing structures, and a jump that was not there (E053)

The splats give the heights the DEM lacks: the Hario towers 50 to 189 m, the Oshima cranes -12 to 114 m. A gaze reaching far to a tower
went on looking back at it after the pass, over land without data. `measure:flight` without ground reported 185 m/s² where only the
look-at height had changed; with the ground (`--dem-cache`) the maximum was the unchanged 48.6 m/s².

## 2026-12-04: Hong Kong Central on the site

Splats and terrain both read from Source Cooperative archives, no tile server. At zoom 16 the sheet stands alone on a flat dark plane with
Two IFC upright; the credit and the note take about a third of an 800 px wide window while the panel is open.

## 2026-12-04: tiles that come back (E055)

With the streamer's cache the mixed view did not fetch a tile again on the way back, but uploaded every one again. `gl.finish()` took no
measurable time in headless Brave or in WKWebView on an Apple M1. Keeping 64 MB of buffers raised WKWebView's WebContent footprint by 50
to 130 MB, 32 MB by 20 to 35 MB. Quick moves back and forth abort tiles that are asked for again moments later (38 of 44 aborts).

## 2026-12-04: sheet color offsets remove the standing-out sheets, not every edge step (E051)

On the Inasa and Sotome test build the single-sheet dark and purple blocks are gone. Over all sheets the 95th percentile of the color
step across sheet edges falls by about a quarter only, and the mean ground lightness drops by 2 L.

## 2026-12-05: a line flown from its own corners kinks the camera (E057)

With the look-at point several hundred meters ahead on the same line, every corner of a polyline shows as a step in the camera's velocity:
rounded corners of 8 straight pieces gave 40 m/s² at 45 m/s, a line smoothed continuously and sampled every 5 m 21 m/s², the rest of that
at the track's start and end (6.9 m/s² in between).

## 2026-12-05: easing to rest at every waypoint bends a camera's path (E058)

Height and look-ahead eased with a smoothstep between waypoints stop changing at each one; with pieces of line about 400 m long at 45 m/s
that gave 5.8 to 6.9 m/s² vertically. Smoothing the two along the line gave 3.4, the places still within a few meters of what was asked.

## 2026-12-05: the demo's clearance lifts a camera that is meant to be low (E059)

`keepCameraClearance` acts on every move, also the player's: a tour's pose 2 m over a plaza was drawn from 7 m looking straight down.
Off while a tour with an eye plays.

## 2026-12-05: the tile count of a build is a poor guide to its time when jobs run biggest first (stage 4)

The builder runs the z17 tile jobs in order of shard bytes. After 36 min the count (604 of 45,169) pointed to 45 h and the bytes (4.6 %)
to 13 h; a fit of minutes per tile and per GB, made at 04:50, to an end around 22:15. The tile jobs ended at 19:50, 18.4 h after the start.

## 2026-12-05: half a degree takes detail back (E056)

At 1920 x 1080 five of ten still views stayed drawn over the 40 MB budget (up to 49.5 MB), loaded on guessed tile sizes. Turning the
camera by half a degree chose again with the real sizes and replaced 26 to 28 tiles (32 to 35 MB) with coarser ones at once. At
1024 x 768 the budget never bound. No tile was asked for again within 30 s of being dropped in the fixed moves.

## 2026-12-06: no size guess gives both the budget and the detail (E060, replay only)

Replayed on the stage 4 archive's tile sizes, every higher guess for an unloaded tile ended the first choice's overshoot of 40 MB by
loading far less (1920 wide: 198 to 218 MB over ten views against 338 MB with sizes known ahead). With known sizes no view went over.
A table of all 61,786 tile sizes to 8 KiB is 55 KB gzipped.

## 2026-12-06: with tile sizes known ahead the budget holds in the viewer (E061)

With a side file of the stage 4 archive's tile sizes (`?sizes=`, local only) no still view of ten drew over 40 MB (without it five, up to
49.5 MB at 1920 x 1080 and 59.8 MB at 2560 x 1440), and a half-degree turn took back 8 tiles instead of 22 (20 instead of 83 at 2560).
The fixed moves fetched 4 % fewer bytes; re-fetches did not change.

## 2026-12-06: Bern colored from the orthophoto (E062)

One swissSURFACE3D sheet of Bern, colored by PDAL from SWISSIMAGE, reads far better than class colors; the Kirchenfeld bridge and its arches
stand in place. Points under the bridge decks take the deck's color (same mean). An airborne scan holds hardly any underside, so the error
is covered points, not downward faces. Walls look speckled. swisstopo's terms allow processing and redistribution with the source named.

## 2026-12-06: a running process is not a working download

The Open Nagasaki downloader was reported as running through 12-05 while nothing had arrived since 12-04 17:55: the publisher's
announced stop (12-04 18:00 to 12-06 18:00). Its retry rule gave up one sheet about every 3.3 h (11 by 12-06 06:00). The downloader
now holds while the origin is unusable and its health is the age of the last successful file (documents/operations.md).

## 2026-12-06: float render targets on the M1, and no multisampling today

A WebGL2 probe on an Apple M1 (headless Brave with ANGLE Metal, and WKWebView) rendered additively into `RGBA16F` and `RGBA32F`
framebuffers with a 24-bit depth texture without error and with exact sums; `EXT_color_buffer_float` and `EXT_float_blend` are present
in both, GPU timer queries only in Brave. Not tried: iPhone, Safari itself, Intel, Windows. MapLibre GL JS 6.16.0 creates its context
without antialiasing by default and the demo does not turn it on (read in the source). documents/rendering.md.

## 2026-12-06: the archive's metadata is a cost for every request on a tile server

Measured on stars by its agent (hfu/stars, benchmarks/20261206T0159Z-dorayaki-latency; its figures, not repeated here): Martin 1.14.0
copies a source's TileJSON, metadata included, for each request. The 66.6 GB Nagasaki archive carried 4,070 kB of metadata, almost
all our per-tile list: about 370 ms of CPU a request, against 4 to 10 ms for an archive with 36 kB; on one tile, about 89 ms a MB.
The metadata also named the build machine's LAS paths. Nothing in the demo or the scripts reads either. The builder now writes a
summary of a few kB (src/tileset-metadata.ts), and scripts/ops/slim-metadata.py makes such a copy of an existing archive.

## 2026-12-06: removing a served archive before renaming the new one leaves 404 answers in caches

The stars agent tried both on a separate Martin 2.0.0 (about 12 MB archives, six readers; its figures): 20 overwrites with `mv -f`,
83,166 requests all answered with correct bytes; 7 rounds of `rm`, 1 s, `mv`: 12,608 answers of 404 "Source does not exist", sent with
`cache-control: public, max-age=14400`. `upload-archive.sh swap` now renames over the served file. Not tried at 66 GB; a rename does
not depend on size.
