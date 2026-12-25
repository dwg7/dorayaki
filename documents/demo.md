# Demo, site and camerawork

The browser demo (`demo/`), the GitHub Pages site (`docs/`, built by `npm run site`), the dark basemap and the camera direction (shot player and tours). The sections below were separate documents until 2026-11-27.

Commands named in the older sections below that are no longer in package.json (`build:tileset`, `merge:tilesets`, `demo:numazu`, `measure:*` other than `measure:codec` and `measure:quality`, `prototype:tile-scatter`, `compare:tile-build`) and `DORAYAKI_BLOCK_VERSION` were removed on 2026-11-27 (compaction, [decisions.md](decisions.md)); they are in Git at the tag `pre-compaction-2026-11-27`. Their results are in EXPERIMENTS.md.

Contents: demo and site, dark basemap, camera direction.

## Browser demo and GitHub Pages site

Status: implemented. This page holds the developer details of the demo that
the README only summarises.

### Run locally

```sh
npm install
npm run demo
```

Open <http://127.0.0.1:8000/demo/> in a browser with WebGL2. The server is
esbuild's dev server with the repository root as document root, so the page
can load MapLibre GL JS from `node_modules/` through an import map. It
listens on 127.0.0.1 only. Stop it with Ctrl-C.

The camera is kept in the URL fragment (`#map=zoom/lat/lng/bearing/pitch`).
Other fixtures: append `?fixture=overhang`, `?fixture=boundary` or
`?fixture=toy-gs`.

The page loads the fixture's tiles over plain HTTP:
`demo/tiles/{fixture}/18/234000/96256.mlt` (at Sapporo Station, 111.7 m
wide) for `bridge` and `overhang`, and that tile plus its east, south and
south-east neighbours for `boundary`. Each tile holds a synthetic unknown
frame followed by the fixture as an experimental surfel frame. The red
dashed lines are tile boundaries. The "depth test" checkbox turns depth
testing off. The basemap is the dark `bvmap-nightsky` style from
[hfu/stars](https://github.com/hfu/stars) (`?basemap=starlight` for the light one; documents/demo.md), so the page needs network access
for the background map (not for the surfels).

Each splat is drawn as its 2-sigma ellipse in the plane of its two longer
axes; splats with no preferred orientation are drawn as camera-facing
discs. Mercator projection only.

### URL flags

All optional; the camera is in the fragment, the rest in the query.

| flag | effect |
| --- | --- |
| `?fixture=<name>` | tileset: `bridge`, `overhang`, `boundary`, `toy-gs`, or a real-data set listed in `EXTERNAL_TILESETS` of `demo/src/main.ts`; without it `nagasaki` (the growing prefecture tileset on stars, since 2026-11-29; `bridge` where it is not listed) (`numazu*`, `kawazu-*`; those under `demo/tiles/` exist only after building them) |
| `?lod=<zoom>` | choose tiles and levels as if the map were at this zoom |
| `?skirts=1` | keep MapLibre's terrain skirts (walls hung from the terrain tiles' edges to hide cracks between zooms). Off by default (`terrainSkirtLength: "none"`, E038): they carry the faded basemap's texture, so where a road or a coastline crosses a tile edge they showed as vertical lines below the splats |
| `?terrainshift=<metres>` | lower the terrain by this much (default 2): the DEM lies up to 2.4 m above the point cloud's ground and would hide splats there (E010) |
| `?terrain=<exaggeration>` | add MapLibre terrain from stars' `mapterhorn-japan-bridge` Terrarium DEM. Needed for data far above sea level: without terrain the camera is relative to 0 m and high data vanishes or is magnified (NOTES.md) |
| `?dem=<tile URL template>` | a Terrarium DEM of the tileset's own (512 px tiles, relative to the page) instead of stars' DEM, up to `?demmaxzoom=` (default 16). `hk-central` takes its LiDAR's ground class this way (E048, `scripts/ground-dem.py`): stars' DEM has nothing deeper than z7 outside Japan |
| `?look=soft` | the soft look (E018): every splat is drawn twice, an opaque core of the full extent that carries the depth, then a larger Gaussian-feathered, alpha-blended splat on top; `?softcore=` (default 1; below about 0.75 the cores leave gaps and the feathered splats show as a pattern of dots), `?softscale=` (1.8) and `?softfalloff=` (6.5) tune it |
| `?look=surface` | E067, surface splatting (documents/rendering.md): a visibility pass, a weighted accumulation of the splats within a tolerance of the nearest surface into an `RGBA16F` target, and a normalization into the map's framebuffer, so the splats of a surface average into one color instead of one winning. `?surfeps=` (default 0.04) is the tolerance in splat radii: larger lets what lies behind a surface show through it; `?surfw=` (default 4) the exponent of the Gaussian weight: larger leaves holes where splats overlap little. A browser that cannot render into half floats, or `depth test` off, draws the flat look. Off by default. E091, each off by default: `?lowpass=<px>` widens a splat whose half-extent on the screen is under that many pixels and lowers its weight by the area gained (also in the soft and flat looks); `?edl=<strength>` darkens depth steps by eye-dome lighting in the normalization pass (surface look only) |
| `?look=stochastic` | E068: the soft look as one dithered pass with depth writes (no draw order, grain at the rims); for comparison only |
| `?hideveg=1`, the "hide vegetation" checkbox; `?hide=3,4,...` | hide the splats of the vegetation classes (3, 4, 5 and 64) or of the listed class codes, from the tile's class plane ([format.md](format.md), E021). A tile without a plane gets a weak guess from the splats alone (E019: well above the local ground and round, about 11 % of the Kawazu splats; `?vegh=`, `?vegcell=`, `?vegshape=0` tune it) |
| `?color=class`, the "color" select | draw by class in a vivid palette, with a legend (E021); needs a class plane to be meaningful |
| `?path=1` | With a tour (`?shots=`, or Play): the tour's path as the rails of a roller coaster under the camera's own track, bright ahead of it and dim behind (michiyuki's `TrackLayer`). Drawn over everything, so a low flight beside buildings can be judged by eye |
| `?measure=1` (with `?mixed=1`) | E028: every 250 ms, the share of the wanted tiles' ground the layer holds (`cTarget`) or covers with an ancestor or descendants (`cAny`), and every fetch's start, end and bytes, in `dorayaki.e028` |
| `?route=0` | E029 off: a tour only prefetches the tiles 1.5 and 3 s ahead. By default (with `?mixed=1`) a tour plans its tiles before playing (`demo/src/tour-plan.ts`), fetches them in deadline order, waits until the measured rate can deliver them in time (at most 30 s; the control shows an amber lamp and amber moving stripes in its bar, "Loading tiles before the tour", the seconds waited and an estimate of the rest, and Stop; a green lamp while the tour plays), and keeps the ones around the camera from being evicted while it plays (those still wanted, up to 120 MB ahead; E036: keeping a long tour's whole plan, 3 GB for the shipyards tour, filled the streamer and left the view on an earlier place's tiles) |
| `?cover=<zoom>` | E066b (with `?mixed=1`; off by default, implies `?live=1`): the tiles of that zoom (10 is the first to try) over everything the view wants are asked for before all else and kept under the view; they are drawn while the camera moves and until every tile of the set has been drawn (`onFirstDraw`), then let go. The finer tiles over a drawn cover tile carry it as `replaces` (E065). With a tour, the cover of its whole route joins the tour's plan (E066c), due at the start. Where a cover tile and finer tiles are both drawn the splats double; the look that fades one into the other is the renderer's |
| `?live=1` | E066 (with `?mixed=1`; off by default): what has arrived is handed to the layer every 250 ms even while the camera moves at every frame (a tour, a scripted pan); by default each move restarts that timer and nothing new is drawn until the camera pauses |
| `?order=coarse` | E066a (with `?mixed=1`; off by default): within a view's tiles, the coarsest are asked for and started first, then the nearer finer ones (the default is nearest first). A change of order only; E063's pan over a slow link is the scenario |
| `?inflight=<n>`, `?cancel=0` | E050: with `?mixed=1`, at most 6 tile loads at once (`?inflight=0`: no limit, as before), the rest queued with the view's own set first, then a tour's route, then the look-ahead; a queued tile the view no longer wants is never fetched, and while the view's tiles wait a started load nobody wants any more is aborted, the oldest first (`?cancel=0` lets them finish). The frame renderer (`?render=`) keeps no limit. With `?measure=1`, every 100 ms the loads on their way and started, and every tile handed to the layer, in `dorayaki.e050` |
| `?gpucache=<MB>` | E055: the GPU buffers of tiles that leave the drawn set are kept, up to this much buffer data (default 32) and 128 tiles, so a tile that comes back is not uploaded again; `0`: freed at once, as before. None for the frame renderer (`?render=`) |
| `?cold=1` | E028: a query on every tile URL that no cache has seen, so the tiles come from the server as on a first visit |
| `?color=slope`, `?color=aspect` | draw by the tilt of each splat's normal (hfu's idea, 2026-11-28), keeping the stored brightness: `slope` blue flat, green 45°, red vertical; `aspect` hue by the facing direction (axial: a direction and its opposite share a hue, because the normal's sign means nothing), saturation by slope from white (flat) to full at 45°. Round splats (no normal) are grey. In Sasebo, walls take one hue per face while vegetation scatters into confetti |
| `?inferred=0`, `?look=provenance` | E082: leave out the inferred splats (walls, off by default in builds); or draw them by method, magenta (placeholder color) and orange (color from nearby points) ([format.md](format.md)) |
| `?shade=<0..1>` | strength of the shading: 1 (default) is the fixed two-sided Lambert light, 0 draws the colors as stored (no shading, as 3D Gaussian splats do) |
| `?mixed=1` | draw tiles of several zooms at once, chosen by distance from the camera (`mixed-selection.ts`; E015). `1`: under a budget that always covers the view with the coarsest tiles, then refines the nearest first (E024; `?budget=` megabytes, default 40, `?splats=` default 4000000; sizes of loaded tiles, else a guess by zoom); `?frame=<ms>` (E085, with `1`): the splat budget follows the frame time instead of the fixed 4000000: the layer's GPU time per splat is measured with a timer query and the budget is what fits in `<ms>` less the map's 5 ms, lowered at once and raised by at most 10 % a second, with `?budget=` as the ceiling in megabytes; where the browser has no timer query, or a tour plays, or `?splats=` or `?render=` is given, the fixed budget is used (`dorayaki.frameBudget` in the console shows it); `2`: the older cap of the 24 nearest tiles, instead of the nearest nine tiles of one zoom (the default for `sasebo`; `?mixed=0` switches it off) |
| `?record=1` | issue 123: a record of ordinary use (tile requests, responses, frame intervals while the map redraws, drawn and held bytes, lost contexts), saved by the viewer's user as a JSON file with the one button the flag adds; nothing is sent (documents/recording.md) |
| `?sizes=<url>` | E061, prototype: the archive's size table (`size-table.ts`, made by `npm run pack:sizes`); the budget then counts every tile at its size before it is loaded, and nothing is selected until the table has arrived (or failed: then tiles are guessed as before). Off by default; no published place has a table |
| (no `#map=`) | a tileset opens at its own view when `START_VIEWS` in main.ts has one (`nagasaki`: Sasebo harbour from the south, zoom 14.25, pitch 60), else close in at its centre |
| `?ui=panel` | the old floating panel. Layout C is the default since 2026-11-29 (hfu; proposed 2026-11-28, after Open MCT, built by hand, `layout-c.ts`): the map fills the rest of the window, the left column holds the controls (Data, Look, Tour, Free), the bottom shows one display chosen by the left; `?view=<item>` opens one; on a phone the left becomes a row of icons and the controls move into the bottom sheet. On a wide screen the map is the whole window's background and the two panes float over it, translucent and blurred (2026-11-29, hfu; `?float=0`: the grid, the map only in what is left; the map's centre is still the window's, not the visible part's). The panes take the basemap's tone (2026-11-29, hfu): dark, white on black, with the dark bvmap-nightsky (the default), light with bvmap-starlight; `?theme=light|dark` overrides. The colours are tokens (CSS variables on `#ui-shell`), MapLibre's zoom buttons and attribution follow them, and `color-scheme` makes the native controls (selects, sliders, check boxes) match. The old panel stays behind `?ui=panel` until it is removed |
| `?shots=<name or path>` | play a shot script once the first tiles are drawn (`shot-player.ts`; a bare name is `shots/<name>.json` next to the page, e.g. `?shots=sasebo`; the site build copies `demo/shots/` to `docs/shots/`). Without it, a tileset with a tour (`TOURS` in main.ts: `sasebo` for the Sasebo tilesets, `shipyards` for `nagasaki` since 2026-11-29) shows the control with a Play tour button and does not start by itself; a tour of a minute or more shows its times as m:ss. The control (`shot-control.ts`, top right) shows playing / finished / stopped, the time and a progress bar, with Stop or Replay; while playing, the bar seeks (click or drag), Pause holds the camera, and a rate menu plays the tour at -4x to 8x (negative: backward; the tour's clock is a media clock, `TourHandle` in shot-player.ts; the rate is kept for the next play, and a negative one plays from the end); any other pointer, wheel, touch or key input on the map stops the tour |
| `?render=<plan.json>` | with `?shots=`: render the plan's frames to a local receiver instead of playing (E039; `?size=WxH`, `?post=`; "A video of a tour" below) |
| `?hold=1` | with `?render=` and `?mixed=1`: one level of detail over each clip of the plan. The renderer first visits the clip's views (every 6th frame), then holds the finest of the tile sets they chose while it draws the clip, so detail never switches inside a clip; between clips a change of detail is left to the cut or cross-fade. Meant for short clips: a long clip that moves far would hold too much |
| `?staged=0` | switch off the staged first display: the next coarser zoom is shown while the first set of tiles loads (E014) |
| `?dz=<metres>` | raise every tile, to test high-elevation behaviour |
| `?lift=<pixels>` | with terrain, raise the splats this many pixels of the current zoom above the terrain (default 1.2, E042; 0 shows where the smoothed terrain covers them) |
| `?canopy=<metres>` | the height above the ground the tile selection allows for when it follows the screen's bottom rays down to the ground (default 85, E042) |
| `?keepzoom=0` | with terrain on, leave the zoom as MapLibre sets it when a pan drag ends. By default the demo puts the zoom back to what it was when the drag started (`pan-zoom-keeper.ts`; with an ease of `?zoomease=` ms, default 1500, 0 jumps): MapLibre GL JS 6.16.0 keeps the camera's height above sea level across a pan drag, so panning toward higher ground brought the camera down onto the slope and the zoom up to 22 (NOTES.md, 2026-11-17) |
| `?labels=` | the basemap's names and the splats (2026-11-29, hfu): `auto` (default) draws the names in front of the splats while the pitch is at most `?labelpitch=` degrees (default 60) and behind them when the view is flatter; `front` and `back` fix it. In front they are white on a dark halo at full opacity, and only the names of things are kept (stations, mountains, capes, facilities): town and district names (vt_code 210, 220), spot heights (7201), the symbols without a name (32xx, 63xx) and the contour and depth values are left out, since they crowded the far town in a pitched view (hfu: the splats are the subject, not the names). `?labelstyle=0` keeps the basemap as it is. A name stands at its ground point, so in a flat view it would float in front of what stands before it; in Sasebo they still sat over their places at 68 degrees |
| `?water=<hex>` | the fill of the basemap's water areas (source layer WA: sea, lakes, rivers), e.g. `?water=1a2b38`; `?water=0` keeps the style's own. On the dark basemap the default is `#14304a` (hfu, 2026-11-29, chosen from `#1e282b` (the style's), `#1a2b38`, `#14304a` and `#103a5e` rendered over three scenes of the shipyards tour): the style's water is too close to its land (`#2f3a30`) to read as sea, and `#103a5e` outshone the splats. Whatever the color, the water layer is kept at every zoom: the style ends it at zoom 17, and with terrain the near ground is drawn from z18 tiles even at map zoom 16, so the near sea showed as land, a dark slab with a straight tile edge |
| `?sky=<zenith>,<horizon>[,<fog>[,<blend>]]` | MapLibre's sky, in hex colors: the zenith color shading into the horizon color, and a fog (default: the horizon's color) over the terrain from `blend` (0 the map center, 1 the horizon; default 0.9) outward. `?sky=0` leaves the style's sky (none: black). On the dark basemap the default is `08101e,2a4060` (hfu, 2026-11-29, chosen from `0b1626,1f3247`, `10161c,2a3540` and `08101e,2a4060` rendered over three scenes of the shipyards tour): dark at the zenith and a little lighter at the horizon, so ridges stand off the sky, in the water's blue and low in saturation so the splats stay the subject. The fog tints the basemap only, not the splats, so it is kept near the horizon; `atmosphere-blend` (the globe's atmosphere) is 0 |
| `?shield=<hex>` | the national route number's shield (bvmap's grey inverted triangle, sprite image `国道番号-20`) filled with this color, its shape and soft edge kept; default `0054a6`, the road-sign blue (hfu, 2026-11-30: over the splats the grey shield read as just another grey shape); `?shield=0` keeps the style's grey. The number on it is white with a dark halo, as every label of the demo |
| `?fade=0` | keep the basemap at full opacity. By default its layers fade from zoom 15.5 to 20 % at zoom 19, so the splats stand out. Only layers whose opacity is a plain number are changed (92 of 135 opacity properties of the bvmap-starlight style, including 59 of 99 line properties); layers with their own zoom expressions are not |
| `?extent=<factor>` | scale every splat's semi-axes (default 1); about 1.3 closes the gaps between neighbours ([build.md](build.md)) |

The panel at the top left has a minimize button (the title stays).

In the page, `window.dorayaki` exposes `map`, `layer`, `loaded`, `timings`,
`report()`, `measureFrames()` and `holeFraction(rect)` for measurements.

**Measuring in a hidden pane is misleading.** A page in a hidden browser pane
runs as a background page; MapLibre's `load` waits for a rendered frame and was
delayed by about 60 s (NOTES.md, 2026-11-15). Show the pane before timing
anything.

### Demo modules (`demo/src/`)

Kept separate as AGENTS.md requires.

| module | responsibility |
| --- | --- |
| `load-tile.ts` | fetch tile bytes over HTTP |
| `tilejson.ts` | read TileJSON of external tilesets |
| `decode-tile.ts` | MLT frame extraction + Surfel Block decoding |
| `tile-selection.ts` | choose zoom and level prefix |
| `tile-matrix.ts` | tile-local to Web Mercator placement (float64) |
| `camera.ts` | (michiyuki's `src/camera.ts` since 2026-12-05) the map view's camera (as MapLibre's), effective zoom of a point, visible ground |
| `pan-zoom-keeper.ts` | keep the zoom across a pan drag over terrain (workaround; `?keepzoom=0` switches it off) |
| `mixed-selection.ts` | tiles of several zooms by distance (`?mixed=1`) |
| `shot-player.ts` | (michiyuki's `src/shot-player.ts` since 2026-12-05) shot scripts played as a camera (`?shots=`), step 1 of documents/demo.md |
| `frame-render.ts` | E039: a tour rendered frame by frame to a local receiver, each frame with its whole tile set (`?render=`; "A video of a tour") |
| `layout-c.ts` | layout C (the default; `?ui=panel` for the old panel): moves the page's own elements into a left control column and a bottom display; the tour control's buttons and status are placed apart (`ShotControl.parts`) |
| `shot-control.ts` | (michiyuki's `src/shot-control.ts` since 2026-12-05) the tour's status control: playing / finished / stopped, progress (seekable), play, stop, again and pause as signs, playback rate |
| `status-format.ts` | the tour control's waiting state before a tour plays (E029): the measured rate turned into the seconds still to wait, no estimate before 4 s. The panel's tile figures (loaded, drawn, waiting) that this file once formatted are gone: the tachometer control on the map shows the tiles on their way |
| `splat-instances.ts` | camera axes for the shader, and per-splat instance math kept as the reference for the packed shader's decoding (tests) |
| `gpu-surfels.ts` | shader decoding the 12-byte version 6 records, buffer upload, instanced draw |
| `surfel-layer.ts` | MapLibre `CustomLayerInterface` lifecycle; `setTiles` swaps the tile set |
| `retained.ts` | E055: what is kept after leaving the drawn set, within a byte budget and a count (the layer's GPU buffers) |
| `field-record.ts`, `record-page.ts` | `?record=1`: the counting, and the page side (frame timing, samples, the save button) |
| `size-table.ts` | E061: the side file of an archive's tile sizes: encode, decode, look up |
| `tile-view.ts` | which tiles of a zoom intersect the view (nearest first, at most 9) |
| `places.ts`, `entry-page.ts`, `place-panel.ts` | E054: the ledger of places; the site's entry page made from it; the viewer's foldable panel on what one is looking at |
| `churn.ts` | E056 (`?measure=1`): fetches, tiles the streamer stops holding, and how tiles leave the drawn set (for a coarser tile, finer ones, or out of view), in `dorayaki.churn` |
| `pmtiles-source.ts` | E052: a tileset whose address names a `.pmtiles` archive, read with range requests (the `pmtiles` library); a `?dem=` archive goes through MapLibre's pmtiles protocol |
| `tile-streamer.ts` | loads the in-view tiles of the selected zoom and hands the whole set over when complete; E050: a cap on loads at once, a queue by need, cancellation of loads nobody wants |
| `main.ts` | map setup and wiring |
| `demo-tile.ts` | demo tile address and deterministic tile bytes |

### Tile streaming

Since D25 (2026-11-28) the demo lists no tiles up front: the tiles a view may need come from the TileJSON's bounds and zoom range (`tile-index.ts`), and a tile the server answers 204 or 404 for is remembered as missing; the synthetic fixtures keep their exact lists. The demo does not fetch every tile of a tileset. On load and after every map move
(`moveend`) it picks the zoom (`selectZoom`), takes the tiles of that zoom that
intersect the view, nearest to the centre first and at most nine, and fetches,
decodes and uploads only those. The previous set keeps being drawn until every
tile of the new set has arrived, then the whole set is swapped (no holes; the tiles on their way are counted by the tachometer of [hfu/maplibre-gl-tile-tachometer-control](https://github.com/hfu/maplibre-gl-tile-tachometer-control) at the map's top right — the map's own sources from its events (the basemap, the DEM), and this page's tiles reported from the streamer's inflight count, whatever asked for them (the view's set, prefetches, a tour's route); a tile that fails is not counted: missing (D25) or dropped after its retries, it is not on its way. The panel's loaded and drawn rows went with its Tiles item; `dorayaki.report()` in the console has the held totals). A tile's 12-byte records are taken from the block as they are (no Splat objects) and uploaded to the GPU, where the vertex shader decodes them (E013, then version 6; the float-instance path `?gpu=legacy` was removed on 2026-11-27); the JS heap stayed near 230 to 420 MB at the Kawazu views when the records were dropped after the upload (E011; since E055 they are kept with the tile, in every mode). If the WebGL context is lost and restored, MapLibre does not bring the custom layer back: the demo adds a new layer and loads the tiles again. A tile already in flight or held is reused;
tiles outside the new set leave it but are kept for a camera coming back (E055: the last 32,
with `?mixed=1` the last 64, with their data; their GPU buffers within `?gpucache=`). Kawazu's nine-mesh set (46 tiles, 83 MB) has 12 tiles at z17; before the cap of nine,
zoom 17.6 requested 12 (59 MB). At the showcase view (zoom 16.6) the page fetches 10.8 MB (E011).

### Terrain at low zoom

With terrain on (the default of Kawazu, Sasebo and Nagasaki) MapLibre builds the terrain at map zoom Z from DEM tiles of zoom
floor(Z) - 1, so at low zoom it is a smoothed ground that lies above the splats in places and hides them. The demo raises the layer by
`terrainLift(zoom, lat)` (`demo/src/terrain-lift.ts`): 1.2 pixels of the current zoom (`?lift=<pixels>`; 13.6 m at zoom 12.5, 0.8 m
at 16.6), continuous in the zoom. E042 measured the need over Nagasaki and Kawazu: about 0.6 px of the zoom's pixels in both (the
first rule, 9 m per zoom below 15 capped at 40 m, was tuned by eye at Kawazu: NOTES.md 2026-11-16).

### The ground (D32)

One function, `groundOf` ([michiyuki](https://github.com/dwg7/michiyuki)'s `ground.ts`): the terrain where the map has it (`queryTerrainElevation`), 0 m where it has none, unknown where
its tile has not arrived (MapLibre's `queryTerrainElevation` itself gives 0 there, so `demo/src/loaded-ground.ts` asks for the DEM's state; a tour planned on unknown ground is planned again as the terrain arrives). The tile selection, the tour's fetch plan, the shot player, the frame renderer and the camera clearance all
read it. The tile selection follows the screen's bottom rays down to it plus `CANOPY_M` (85 m, `?canopy=<metres>`): the highest data
above the terrain E042 measured is 83 m.

### A video of a tour (E039)

Frame by frame, so no tile is missing however fast the video runs: `?render=<plan.json>&shots=<script>` (`frame-render.ts`) jumps
to each frame's tour second, waits until the splat streamer has handed over the whole set the view wants and the basemap's and the
terrain's tiles are loaded, draws twice, and POSTs the canvas (JPEG) to a local receiver. In this mode the map is alone (no panel, no
controls), `?size=WxH` (default 1920x1080) whatever the window, one canvas pixel per CSS pixel, labels without fading, and the splat
cache holds 400 tiles, the tiles 10 frames on are fetched while one waits, the streamer hands over only whole sets, and the
splat layer is hidden while a frame waits (drawing 25 million splats on every tile's arrival kept the page busy) and drawn once for
the capture. `?post=` names the receiver (default `http://127.0.0.1:8010/frame/`). Give it a large budget
(`?budget=250&splats=25000000`): time does not matter here, and with the live budget (40 MB) the detail of the near ground changed
from one frame to the next.

```sh
npm run video:plan -- demo/shots/shipyards.json demo/build/plan-ship.json --segments "$(python3 scripts/shots/shipyards-video.py --segments)"
npm run video:frames -- /Volumes/dorayaki/video/shipyards      # the receiver; keep it running
# open http://127.0.0.1:8000/demo/?fixture=nagasaki&shots=shipyards&budget=250&splats=25000000&render=/demo/build/plan-ship.json
# and keep that page in view (a hidden page does not draw) until document.title says "render: done"
python3 scripts/shots/shipyards-video.py demo/build/plan-ship.json /Volumes/dorayaki/video/shipyards shipyards.mp4
```

`video:plan` chooses the tour second of every frame: the tour plays faster where little happens and slower where the camera turns,
tilts or flies low (each moment's demand: bearing rate over 30 deg/s, pitch rate over 15, the ground's flow over 1.5 rad/s; the largest
within 6 s either way, smoothed over 3 s), within 1x to 60x, scaled to the length asked for. A whole tour of many minutes does not fit a
minute (the shipyards tour turns 1,820 degrees in all), so `--segments from-to:seconds,...` makes clips of chosen ranges;
`scripts/shots/shipyards-video.py` joins them with cross-fades and lays a title, the place names, the attribution and the source over
them (PIL and ffmpeg).

### GitHub Pages site

Published from `main:docs/` at <https://dwg7.unopengis.org/dorayaki/>.
`docs/` holds only the built site; design documents live in `documents/`.

```sh
npm run site    # rebuild docs/ (wiped and rewritten); commit the result
```

GitHub Pages does not build anything. `docs/index.html` is the entry page (E054, `demo/src/entry-page.ts`): one line on what this is, a
button to Nagasaki, a card per published place (Japan, World) and the synthetic data folded. `docs/viewer.html` is the demo, a single
file: all JavaScript (the demo and MapLibre GL JS, bundled by esbuild) and all CSS inline, with no content hashes in file names. An
address of the entry page with a camera (`#map=`) or any query but a sharer's tracking parameters goes to the viewer unchanged, so
addresses shared before E054 keep working. Besides the two pages, only MapLibre's Web Worker (`docs/maplibre-gl-worker.mjs`, which
cannot be inlined), the synthetic tiles, the shots, `og.jpg` and `.nojekyll` are separate files. MapLibre derives its worker URL from its
own `import.meta.url`, which bundling turns into the page URL, so the build defines the worker's page-relative path and the demo passes
it to `setWorkerUrl`. The build fails if the worker is not self-contained.

**The places** are one ledger, `demo/src/places.ts`: id (`?fixture=`), title, group, published or not, the published address and the
dev page's, summary, credit, note, start view, tour and flag defaults. The viewer's switch, defaults and its foldable panel
(`place-panel.ts`: what one is looking at, the credit, that the address keeps the view, the way back to the places) and the entry page
come from it. The site lists only published places; publishing one needs its confirmed address and credit (the build refuses without).
A new `?v=` of a hosted archive is edited there. The former `DORAYAKI_*_TILEJSON` variables are gone (the build refuses them).

In the page's console, `dorayaki.report()` and `await
dorayaki.measureFrames()` give load, upload and frame timings.

## Dark basemap for the splat demo (proposal)

Status: **in use.** The style `bvmap-nightsky` is served by hfu/stars (`https://stars.optgeo.org/style/bvmap-nightsky`, checked 2026-11-27) and is the demo's default basemap
(`?basemap=nightsky|starlight` or a style URL; `demo/src/main.ts`). Whether it is the mechanical night version below or a palette made in bvmap is for the bvmap repository
to record; this page keeps the reasons and the first prototype. The sections below were written as a proposal on 2026-11-22.

### Why

The demo draws splats over the bvmap-starlight basemap, which is light (white background, white `AdmArea` fill, silver
grays). Where the splats are missing (camera close to a slope, the edge of the data, tiles still loading) the screen
shows white, which reads as a broken page (NOTES.md, 2026-11-22). The mean color of the splats on screen in Kawazu was
rgb(68, 71, 67) (z18.5, pitch 60), an almost neutral dark olive gray. A basemap close to it makes gaps look like more
ground.

### What was tried (demo only, nothing committed upstream)

1. Dark container and background only: the white became light gray. The white comes mostly from the 11 `fill` layers
   (`AdmArea` white, water, buildings), which the demo also fades to 20 % at zoom 19.
2. Also recoloring those 11 fills to `#2f3a30`: the gaps became dark olive. Roads and contours stayed visible.
3. A mechanical night version of the whole style (`?basemap=<style URL>` in the demo): every `rgba()` literal in the
   published bvmap-starlight style is mapped by its lightness `t` (0 black, 1 white) to
   `dark + (1 - t) * (light - dark)` with dark `#2f3a30` and light `#eaedea`, alpha kept. White becomes dark green, black
   becomes near white, the ordering of the grays is reversed, so a road that was darker than the ground is now lighter
   than it. Looked right at zoom 20 and 15.2 in Kawazu. Not checked: labels in a dense area (none in the view), sprite
   icons (the starlight sprite is dark gray icons on transparent, so they will not show on dark), the zoom 4-7 land/sea
   swap, and every layer one by one.

### Where a real dark style belongs

bvmap-starlight is generated: `dwg7/bvmap` `generator/starlight-input.yaml` (about 28 palette tokens, categories,
priority chains, `patches`; 9 layers still literal) through `assemble.py`; `dwg7/bvmap-koicha`
`style/make_koicha_starlight.py` builds the koicha style from a snapshot of the published starlight style; `hfu/stars`
serves both. Notes for the sessions that own them:

- A dark variant is mostly a second palette. The colors in `starlight-input.yaml` are tokens, and the mechanical test
  above shows a lightness reversal with a green tint is enough as a first pass. Reading rules to settle there, not here:
  the `background` step expression (zoom 4-8 gray, which paints sea against the white `AdmArea`), text halos (7 symbol
  layers use white; they must become dark), the 9 literal layers, the tokens that two layers share on purpose.
- `bvmap-dark.json` in `dwg7/bvmap` is the GSI style under a misleading name (white background); a new dark style should
  not reuse that name.
- The sprite needs a light-on-dark version (`generator/sprite_grayscale.py` makes the starlight one from the GSI sprite;
  a night one is its inverse).
- koicha: its style would be generated from the dark variant in the same way; tiles are unchanged.
- Whether the variant also gets the splat-friendly settings of the demo (fade, a green tint chosen from the data) is a
  design question for bvmap, not for this repository.

### Name

Starlight names the palette (low saturation, bright, silver gray). The general-purpose dark style that is kept beside it
is named **`bvmap-nightsky`** (chosen by the owner on 2026-11-22; the other candidates were `bvmap-midnight` and
`bvmap-moonlight`). The tea names stay with koicha (the tile set), so a koicha style from it would follow koicha's own
naming rule (D20), which is for that repository to settle.

### Next steps (as proposed on 2026-11-22; steps 1 and 2 are for the bvmap and koicha sessions, step 3 is done: hosted and the demo's default)

1. Send this note to the bvmap session (palette, halo, sprite) and the koicha session (generated style); neither session was running on 2026-11-22.
2. Prototype as a second palette in `starlight-input.yaml`; compare with the mechanical version above.
3. Then publish through hfu/stars, with the owner's approval, and point the demo at it.

## Camera direction: language-driven camerawork for 3D surfel maps (idea note)

Status: an **idea note**, written 2026-11-26 at Fujimura's request. Nothing here is
implemented, and nothing here is a specification. It records a direction to explore,
in the spirit of the house rules: the naive thing first, optimization and wire
decisions only after a real problem shows itself.

### The problem

Dorayaki puts real 3D geometry on a map, and the moment the map is 3D the camera
becomes the hard part. A 2D map asks for three degrees of freedom (pan x, pan y,
zoom), which a drag and a wheel cover almost exactly. A 3D view adds pitch, bearing,
camera height and a look-at point that is no longer the map center. A 2D pointing
device cannot express that, and the failure modes are familiar to anyone who has
flown the demo by hand: the subject leaves the frame, the camera clips into a
building, the user ends up looking at the underside of the terrain, or simply gets
lost and resets the view.

The claim of this note: **direct manipulation is the wrong abstraction for a 3D
map camera.** In film, the director does not carry the camera; the director states
intent and the camera operator executes. A 3D map should work the same way: the
human says what they want to see, the computer does the camerawork.

### The proposal

A *director* that turns intent into camerawork on MapLibre GL JS, in two forms that
share one shot representation. The forms are not equal in priority: **the
agent-operated form comes first** (decided by Fujimura, 2026-11-26); the in-browser
control is a later host for the same director, not the starting point.

1. **An agent-operated map.** The shot script is the contract by which an external
   agent (an LLM agent such as the ones already working in dwg7) operates the map
   on the user's behalf: the agent reads the scene, writes shots, and the map
   executes them.
2. **A MapLibre control inside dorayaki.** A `DirectorControl` (working name) next
   to the existing controls: the user types or picks an intent ("show me Sasebo bay
   from the sea, then move in on the shipyard"), the control compiles it to a shot
   script, previews it, and plays it by driving the map's camera. The control is
   the in-browser host of the director; the agent interface is the out-of-browser
   host. One shot model, two hosts.

The deliverable of the director is not a video file. It is a *live* camera
performance on the real renderer, over the real tiles, which the user can interrupt
at any moment (any manual input hands control straight back).

### The shot model

A shot is the unit of camerawork. Each shot carries two paths, not one:

- the **camera path** (where the camera is, in space, over time), and
- the **look-at path** (what it is pointed at, over time),

plus a duration and an easing. This is the drone operator's model — airframe path
plus gimbal target — and it is what `flyTo`/`easeTo` cannot express, since those
animate a single map state (centre, zoom, pitch, bearing) from A to B.

A small set of primitives covers most intents; they are the vocabulary the
director compiles into:

| Primitive | Meaning |
|---|---|
| `hold` | Static camera; the subject or the light changes, not the camera |
| `orbit` | Circle a subject at a fixed radius and height |
| `dolly` | Move toward (or away from) a subject along the view axis |
| `crane` | Rise (or descend) while holding the subject: the reveal |
| `track` | Follow a linear feature — a river, a coast, a road — at a stand-off |
| `traverse` | Pull back from A, travel, and settle on B (the establishing move) |

Sketch of the representation (a sketch, not a format; no wire decision is made
here):

```json
{
  "shots": [
    { "type": "crane",  "subject": "sasebo-bay",  "from": { "alt_m": 60 },  "to": { "alt_m": 900 }, "duration_s": 8, "easing": "easeInOut" },
    { "type": "dolly",  "subject": "shipyard",    "to": { "range_m": 250 }, "duration_s": 6, "easing": "easeOut" }
  ]
}
```

Subjects are named places or features, resolved against a scene index (below),
not raw coordinates: the user and the agent both speak in subjects.

### Executing shots on MapLibre

- `flyTo` and `easeTo` interpolate map state, not a camera. For directed work the
  player drives the camera per frame (`requestAnimationFrame`), interpolating the
  camera path and the look-at path separately (spline through keyframes, easing
  applied to shot progress).
- The `center`/`zoom`/`pitch`/`bearing` state is an approximation of a camera: it
  cannot set camera position, field of view and attitude independently. Where a
  shot needs the real thing, `FreeCameraOptions` (camera position as a
  `MercatorCoordinate` with altitude in metres, plus orientation) is the honest
  interface. Which shots can live with the approximation is an experiment to run,
  not a decision to make here.
- MapLibre itself is not modified (house rule). The director is a control plus a
  player; the surfel layer does not need to know it exists.
- **Camera speed is a streaming problem.** A shot that outruns tile loading shows
  holes. The player should know the tile budget along the path — prefetch ahead of
  the camera, and cap shot speed by what the archive can stream, the way the
  covering-view budget already caps tile selection in the demo.

### Scene awareness: the surfels are the set

A directed camera needs to know the scene, and dorayaki is unusual here: the tiles
*are* measured 3D geometry. That gives the director facts a flat map cannot offer:

- **Subject geometry.** Height and extent of a subject from surfel statistics in
  its tiles: the stand-off distance and framing of an `orbit` or `dolly` can be
  derived from the data, not guessed.
- **Collision and clearance.** Keep the camera path above the maximum surfel
  height along its corridor (plus a margin), so a `track` along a valley does not
  clip the slope. The demo already concedes this point for manual control: it
  keeps the camera a minimum height above the ground under it
  (`demo/src/camera-clearance.ts`, `?clearance=`, default 15 m) and works to stop
  the view sinking onto slopes during a pan (`demo/src/pan-zoom-keeper.ts`). Even
  hand navigation already needs machine assistance; direction is that assistance
  taken seriously.
- **Data range.** A shot must stay inside the range where real data exists; a
  pull-back that reveals missing or placeholder geometry is a failed shot. (The same
  rule appears in geo-video-factory's camera review: never adopt a framing where
  the buildings disappear.)
- **A scene index.** Subjects need names and footprints: place names, notable
  features, per-area summaries. This is the grounding an LLM compiler needs so
  that "the shipyard" resolves to coordinates and a height. Where that index lives
  (tile metadata, a sidecar, the cafebabe/miso knowledge work) is an open question.

### The real-world link: drones speak the same language

This is where dwg7's position is unusual, and worth stating plainly: **the group
works across web, embedded and the physical world, and the shot abstraction is the
same in all three.**

- yuiseki's drone work (UNopenGIS/7 issues #1021 and #1036; `yuiseki/dji-waypoints`)
  plans physical camera flights for 3DGS capture: waypoint path, gimbal angle,
  speed, and hard-won lessons (sub-metre waypoint spacing breaks heading/gimbal
  compliance; the planner must respect what the aircraft will actually do).
- A shot designed against dorayaki's surfels could be *flown* by a drone to capture
  the very point cloud the next build consumes, and a flown mission could be
  *rehearsed* in dorayaki before anyone travels to the site. Design in the virtual
  camera, verify in the real one, feed the capture back into the tiles.
- The constraints differ (a drone has battery, wind and regulation; a virtual
  camera has tile streaming and render load) but the intent layer — subject,
  primitive, path, look-at, duration — is shared. One vocabulary, three hosts:
  agent, browser control, aircraft.

### Prior art in the group

`yuiseki/geo-video-factory` (2026-11) is the closest existing work and should be
read before building anything: an AI agent writes shot JSON, and a renderer
(TypeScript, headless Chromium via Playwright) drives a MapLibre camera over GSI
photo/elevation terrain and PLATEAU buildings to produce narrated explainer
videos. Its `geo-video-camera` skill codifies shot recipes (dolly, tracking,
orbit, reveal, overhead — a standard set of ten), easing conventions, focus
fixing in 2.5D/3D, and a review checklist (speed, chapter boundaries, label
collisions, data range). Two differences from this note:

1. geo-video-factory renders **offline to video**; dorayaki's director performs
   **live and interruptible** on the interactive map. Latency, interruption and
   mid-shot redirection are new problems; shot vocabulary and review discipline
   are reusable.
2. Its camera note matches the execution concern above: MapLibre's
   `center`/`zoom`/`pitch`/`bearing` are treated explicitly as an approximation
   of a real camera's independent position, framing and attitude.

### The interaction loop

1. The user states an intent (text, or a picked subject plus a primitive).
2. The director compiles a shot script and renders **storyboard stills** (a frame
   every couple of seconds) before playing anything.
3. The user corrects in language ("lower", "slower", "from the other side"); the
   script is revised, not the camera.
4. Play. Any manual input interrupts and returns control to the user; the
   director can be asked to resume or to re-frame from the current position.

### Open questions

- How are shots evaluated? "Good camerawork" needs the review discipline
  geo-video-factory started (framing, speed limits, label collisions) adapted to
  an interactive setting where the user, not a render, is the judge.
- How much scene index is enough for an LLM to ground subjects reliably, and how
  does the director behave when a subject cannot be resolved (ask, approximate,
  refuse)?
- Does the approximation (`center`/`zoom`/`pitch`/`bearing`) suffice for the six
  primitives, or does the player need `FreeCameraOptions` throughout?
- Accessibility: a directed camera is also an accessibility feature — 3D maps
  become usable by people who cannot perform multi-axis pointer control at all.
  Worth designing for, not bolting on.

### First steps (small, in house style)

1. A player only: hand-written shot JSON for the six primitives, per-frame camera
   driver, on the existing Sasebo demo. No language input yet.
2. Storyboard stills from a shot script (cheap: seek the player, capture frames).
3. The agent-facing interface (the same shot JSON in and out), with LLM
   compilation of free-text intent: the priority form, per the proposal above.
4. Later, if it earns its place: a `DirectorControl` shell with typed intent
   compiled by a small, inspectable rule set.

Each step is independently reviewable, and none of them changes the tile format,
the surfel layer, or MapLibre.

Step 1 is implemented as michiyuki's `shot-player.ts` (here as `camera/` until 2026-12-05) (2026-11-26), playing the worked example
`demo/shots/sasebo.json` with `?shots=sasebo` on the demo (five of the six primitives). What it assumes and where it differs
from the example: NOTES.md, 2026-11-26.

`track` is played since 2026-11-28, asked for by hfu/ax (which bundles shot-player.ts unchanged, to fly along a railway with
measured heights): `{"type": "track", "path": [[lng, lat, alt?], ...], "offset_m": 40, "alt_m": 30, "lead_m": 80,
"duration_s": 20, "easing": "linear"}`. The look-at point runs along `path` at an even arc-length rate, `lead_m` ahead of the
point the camera stands beside; the camera stands `offset_m` to the side (positive: right of the direction of travel, taken
from the path smoothed over 25 m either way) and `alt_m` above the path there. The look-at height is the path's `alt` when
every point has one, else the ground at the vertices. `PlayOptions.groundAt` lets a map without terrain own the look-at
height as with terrain (the map's clamping is switched off while playing). `sasebo.json` has one track (shot 5, 20 s): national
route 35 toward the town, 1.73 km and 66 points from GSI's optimized vector tiles (layer `RdCL`, 国道; chained at junctions by the
smallest turn), 60 m to the right, 80 m above, looking 120 m ahead; heights from the terrain. Seen playing on `?fixture=sasebo&shots=sasebo`
(2026-11-28): the look-at point follows the road and the camera faces the town; at 80 m it flies among the taller blocks.

Proposed in E031 (2026-11-28, measured, not yet the tour's default): a track may carry `motion` (`cruise_mps`, `lateral_accel_mps2`,
`accel_mps2`, `heading_dps`, `round_m`, `time_scale`: the planned flight shown that many times faster; michiyuki's `track-motion.ts`): its corners are rounded, its speed is planned from those limits
and its duration comes from the plan; and `look_at` (a point the camera keeps looking at while it flies along the path, instead of the
path `lead_m` ahead), framed by `max_pitch_deg` (default 70) and `frame_place` (default 0.9, hfu's choice of E032 B; E032: a far point is kept that far up the
upper half of the frame, the pitch at the limit, the camera rising when needed). The scripts of the E031 and E032 variants are in the history (removed once the experiments were decided).

E057 (2026-12-05, proposed): a director plan's `follow` flies along a line of its `lines` at `framing.height_m` and `pitch_deg`
(`speed_mps` a ceiling), compiled into a planned track with `level_gaze` (the look-at point at the height of the camera's base, so the
pitch holds over hills). Example: `demo/plans/muroran-scenic.json`, played with `?shots=muroran-scenic` (over the basemap and terrain;
no splats there). E058: `framing_at` gives points of the line their own height and pitch (`demo/plans/muroran-framed.json`,
`?shots=muroran-framed`), written into the track as `leads_m` and `drops_m`, one value per path point.

E059 (2026-12-05, proposed): an `eye` shot states the camera by where it stands: `{"type": "eye", "from": {lng, lat, alt, bearing,
pitch}, "to": {...}, "rise_m": 16, "duration_s": 12, "easing": "easeInOut"}` (`from` may be left out). A plan's `eye` motion compiles to
it (`demo/plans/muroran-cityhall.json`, `?shots=muroran-cityhall`). While such a tour plays, the demo's camera clearance is off.

JSON Schemas of both files (2026-12-05): `schema/shot-script.schema.json` and `director-plan.schema.json` in michiyuki. The reader ignores keys it does
not know; the schemas refuse them (except those starting with `_`, and `$schema`), so that a mistyped one is seen. michiyuki's `test/schema.test.ts` holds them to its files and types.

A planned track may also carry `speeds_mps` (2026-11-29): one speed limit per path point, in m/s, interpolated along the path and carried
through the corner rounding like the heights; the cruise speed still bounds it. One track can then fly fast and high in one part and slow
and low in another. `?fixture=nagasaki&shots=shipyards` (E036) is the worked example: three planned tracks joined without cuts (at each
joint the camera's place and the point it looks at are the same on both sides), from the Sasebo shipyard between the Hario radio towers
and through the Hario Strait to the Oshima shipyard, about 15 minutes at 1x (with a turn round the Huis Ten Bosch tower, E037).

A track may carry `pois` (E037): points of interest passed on the way, `[lng, lat]` or `[lng, lat, alt]`. Without `look_at`, the gaze turns from the path ahead to a point as the camera comes within `pois_far_m` (default 700) and rests on it within `pois_near_m` (default 300), and goes back to the path as the point falls behind. A point may carry its own reach, `[lng, lat, alt, near_m, far_m]` (E053, compiled from a plan's standing subjects): it is let go sooner as it goes aside, and a gaze at points is never flatter than 83 degrees. `npm run shots:poi-tour -- <route.json> <out.json>` builds a tour from an ordered list of such points (`scripts/poi-tour.ts`; `?shots=sasebo-pois`: ten places of central Sasebo from the basemap's names, low and slow at each, high and fast between).

## Sharing the site (2026-11-29)

The page carries a link preview (`og:` and `twitter:` tags in `demo/index.html`: title, description, and `og.jpg`, a 1200 x 630 view
of Sasebo harbour taken from the demo and copied to `docs/og.jpg` by `npm run site`), and the left pane says in one line what it is,
with a link to the repository. A wide view such as `?view=tiles#map=7.77/33.042/129.482` loads the 67 z13 tiles of the tileset
(45 MB) at once: the first view of a shared link costs that much to each visitor and to stars.

