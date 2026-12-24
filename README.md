# Dorayaki

**Carry 3D Gaussian splats, made from point clouds, in ordinary z/x/y map
tiles — and draw them in MapLibre GL JS.**

An experiment, not a standard. [日本語の要約は下](#日本語)

**[Try it in your browser →](https://dwg7.unopengis.org/dorayaki/)** (needs
WebGL2). The entry page lists the places; each opens in the viewer.

- **[Nagasaki prefecture](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=nagasaki)**,
  all 7,997 sheets of Open Nagasaki's airborne laser points, color-matched across
  surveys, with camera tours: thirteen shipyards from Fukahori to Sasebo (Tour,
  then Play), and from the entry page Unzen and the whole prefecture. The same
  sheets are also published
  [on EqualTiles](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=nagasaki-equaltiles-a).
- **[Ueno to Akihabara](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=ueno-akiba)**
  from Tokyo's 23-ward airborne point cloud, and
  **[a movie over it](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=ueno-akiba&shots=radio-department)**
  (95 s, the radio department tour: a dive, a run along Chuo-dori, the radio
  buildings seen sideways). Add `&path=1` to see its path as the rails of a roller coaster.
- Beyond Japan: [Rotterdam](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=ahn-37hn1),
  [Hong Kong Central](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=hk-central) and
  [Bern](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=bern), each one map sheet.
- [New York Midtown](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=nyc-midtown),
  nine tiles of the city's 2017 airborne lidar, and the
  [same tiles on EqualTiles](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=nyc-midtown-equaltiles)
  (equal-area HEALPix tiles instead of Web Mercator tiles), each with a tour of 1st Avenue.
- The first tilesets: [Sasebo, 17 km2](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=sasebo),
  [the Kawazu loop bridge](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=kawazu),
  [a real point cloud at Numazu](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=numazu#map=20/35.13419/138.81596/0/60),
  and the synthetic [bridge with its underside](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=bridge) and
  [overhang](https://dwg7.unopengis.org/dorayaki/viewer.html?fixture=overhang).

Drag to pan, right-drag or Ctrl-drag to rotate and tilt. The camera is in
the URL, so you can share a view. Every place is an experiment with its own
credit and limits, shown with it.

## The idea

> Horizontal addressing uses tiles. Tile contents use surfels.

Map tiles address the world in two dimensions. Terrain in a tile is usually
a height field: one height per horizontal position. That cannot hold a
bridge and the road under it, a vertical wall, an overhang, or a tree
crown. Dorayaki keeps the familiar `z/x/y` addressing and puts a
three-dimensional distribution of splats inside each tile. Several splats
may share the same horizontal position at different heights and
orientations.

A splat is the primitive of 3D Gaussian Splatting: a position, three
scales, a rotation and a color. Here it is quantized into **12 bytes**
(Surfel Block version 6, the only version since 2026-11-27).

## What has been demonstrated

- **Round trip.** A Surfel Block (the tile's contents) encodes and decodes
  within stated quantization tolerances (`npm test`).
- **Not a height field.** The `bridge` and `overhang` fixtures hold
  multiple heights at the same x/y and render correctly from above and
  below.
- **Real data, small.** One mobile-mapping point cloud mesh
  (976,195 points, VIRTUAL SHIZUOKA, Numazu) becomes a 603 KB PMTiles
  archive in its default `coarse` form: **0.12×** the size of the same
  points as COPC. That is a coarse picture (one splat per 12 cm cell), not
  a lossless copy; finer profiles are 0.43× and 0.50× COPC. See
  [documents/datasets.md](documents/datasets.md) and
  [EXPERIMENTS.md](EXPERIMENTS.md).
- **Real data, large.** The Kawazu loop bridge and the valley below it: 476
  million points (mobile mapping and airborne laser, 1.08 km2, nine survey
  meshes) become an 83 MB PMTiles archive of 6.94 million splats (about 77 bytes
  per square metre), served from stars. The demo loads only the tiles in view.
  Vegetation is kept as coarse blobs; flat, evenly colored ground as large
  splats. See [documents/datasets.md](documents/datasets.md) and
  [documents/build.md](documents/build.md).
- **A wider area.** Around Sasebo Bay, 32 Open Nagasaki sheets of airborne
  laser points (CC BY 4.0; about 17 km2, 201 million points, about 10 points
  per square metre) become a 714 MB PMTiles archive with zooms 13 to 17,
  built tile by tile in about ten minutes on an 8 GB laptop. Below z17 a tile
  is capped in size (merged harder where the points are dense), so a view of
  the whole area loads 6 MB. See
  [documents/datasets.md](documents/datasets.md) and
  [documents/build.md](documents/build.md).
- **Smaller than point tiles.** For the same points, the archives are 1.5 to
  3 times smaller than 3D Tiles point tiles at Sasebo's density and 45 to 85
  times at Kawazu's, because they keep splats (occupied cells), not points;
  the individual points are given up. See
  [documents/datasets.md](documents/datasets.md).
- **A whole prefecture.** The Nagasaki tileset was built in stages by the same
  recipe (`build:tiled`, `produce:opennagasaki`) and covers all 7,997 sheets
  (110,114 tiles at z6 to z17), colors matched across surveys, served from stars (Martin on a Raspberry Pi). See [documents/datasets.md](documents/datasets.md)
  and [documents/operations.md](documents/operations.md).
- **Other countries and other kinds of data.** Rotterdam (AHN5, colored from
  aerial photos), Hong Kong Central (a LiDAR sheet colored by class), Bern
  (swissSURFACE3D colored from the orthophoto) and the Ueno to Akihabara stretch
  of Tokyo's 2024 point cloud were converted with the same code, one map sheet
  or a few at a time; the first three are served as PMTiles read straight from
  Source Cooperative. See [documents/world.md](documents/world.md).
- **Another tile grid.** The splats of New York Midtown are also carried on
  [EqualTiles](https://equaltiles.org/) (HEALPix faces as PMTiles with an `index.json`
  catalog; `equaltiles:build`): an experiment (E069 to E072 in [EXPERIMENTS.md](EXPERIMENTS.md)). New builds draw the tiles on the authalic latitude, as SPEC.md defines them.
- **Camera tours.** A tour is a camera as a function of time, written as a
  director plan or a shot script and compiled ahead of time, checked before
  it plays (speed, acceleration, turning, clearance over the ground). The
  camera is its own package, [michiyuki](https://github.com/dwg7/michiyuki);
  Dorayaki's tours are in `demo/plans/` and `demo/shots/`
  ([documents/director.md](documents/director.md),
  [documents/camera-api.md](documents/camera-api.md)).
- **Loading over a slow link.** Experiments E050 to E066 in
  [EXPERIMENTS.md](EXPERIMENTS.md) measured what a viewer shows while tiles
  are late (a queue by need, cancelling loads nobody wants, handing tiles over
  while the camera moves); some are URL flags, off by default.
- **Ordinary delivery.** The Numazu tiles are served from a normal HTTP tile
  endpoint ([TileJSON](https://stars.optgeo.org/dorayaki-numazu), backed by
  PMTiles) and drawn by a MapLibre GL JS custom layer, with pan, zoom,
  bearing and pitch.

## How it works

1. A point cloud is fitted with one Gaussian per voxel (`src/pointcloud/`);
   neighbouring voxels that are coplanar and alike in color are merged into
   larger splats.
2. Gaussians are assigned to the one tile containing their centre. Zoom
   levels below the maximum hold coarser aggregates; the level of detail is
   the ordinary tile zoom hierarchy. Large areas are built tile by tile
   (`build:tiled`): the points are scattered to their z17 tiles, each tile is
   built on its own grid, and the lower zooms are gathered from the pieces.
3. Each tile's splats are packed into a **Surfel Block** (`DSRF`, version 6, 12 bytes per splat)
   and wrapped in an **experimental MapLibre Tile frame**.
4. The browser fetches `z/x/y`, unwraps the frame, decodes the block, and
   draws instanced ellipses (round splats face the camera). On the larger
   tilesets it chooses tiles of several zooms by distance, covering the whole
   view within a byte and splat budget (40 MB, 4 million splats by default).

The three concerns are separable: the Surfel Block codec runs and is tested
without MapLibre; the frame wrapper skips unknown frames and rejects
malformed lengths; the renderer only sees decoded splats.

## Status and limits

Please read this before depending on anything here.

- **Not a specification.** The byte layout changes without notice and
  version numbers rise freely (it is at version 6; breaking changes are
  stated in the format document).
- **Not an MLT assignment.** Frame tags `0xD0` to `0xD3` are local, unassigned values
  chosen for the experiment (`0xD2` and `0xD3`, for inferred splats, are only proposed). The upstream MapLibre Tile implementation is
  unmodified.
- **Real datasets, mostly small.** Numazu (one mesh), Kawazu (nine meshes,
  1.08 km2), Sasebo (32 sheets), the Nagasaki prefecture tileset,
  Ueno to Akihabara (27 survey meshes, about 1.2 x 2.7 km), and one map
  sheet each of Rotterdam, Hong Kong and Bern. The colors of Hong Kong are
  placeholders by class; Bern's come from a photograph a year younger than
  the laser scan. None is for surveying or navigation.
- **Tile selection** follows the camera's distance under a budget (`?mixed=1`,
  the default of the larger places); on the others it follows the map zoom,
  so tilted views at close range there can pick the wrong detail.
- **A rendering form, not a survey product.** Positions are quantized (about
  1.6 cm at z17 in version 6) and merged further on flat ground; accuracy
  against ground truth has not been evaluated.
- **Frame time** was 16 to 17 ms (the display rate) at the Kawazu views
  tried on one Apple M1, which says little about weaker GPUs. On the real
  views of E064 (1 to 3.3 million splats, 1920 x 1080, M1) a frame took 11
  to 22 ms in the flat look and 16 to 40 ms in the soft look that is the
  default for real data. Browser decoding measured about 0.23 µs per splat on
  a warm 389,000-splat tile (E011, [datasets.md](documents/datasets.md)); a
  first, cold call on a small tile was about 3 µs (NOTES.md).
- **Mercator only** (the EqualTiles build is drawn on the Mercator map too): no globe. Terrain is needed for data far above sea
  level (the camera is otherwise relative to 0 m): the Kawazu demo turns it
  on by default (lowered by 2 m); elsewhere it is the `?terrain=1` flag. Heights are orthometric (標高); the geoid
  model is not recorded in the block.
- No compression beyond quantization, no spherical harmonics, no
  source-point storage.

Observed findings are logged in [NOTES.md](NOTES.md); measured experiments
in [EXPERIMENTS.md](EXPERIMENTS.md).

## Read more

| document | contents |
| --- | --- |
| [documents/format.md](documents/format.md) | Surfel Block version 6, the experimental MLT frames, the class plane, the provenance plane |
| [documents/build.md](documents/build.md) | building tilesets tile by tile (`build:tiled`): streaming fit, merging, lower zooms |
| [documents/demo.md](documents/demo.md) | the demo, URL flags, modules, the Pages site, the dark basemap, camera direction and tours |
| [documents/datasets.md](documents/datasets.md) | Numazu, Kawazu, Sasebo, Open Nagasaki: recipes, hosting, size and scale, against 3D Tiles |
| [documents/world.md](documents/world.md) | open point clouds beyond Japan: sources, terms, what was built (Rotterdam, Hong Kong, Bern, Tokyo) |
| [documents/operations.md](documents/operations.md) | the production runbook: downloads, stages, uploads |
| [documents/director.md](documents/director.md), [documents/camera-api.md](documents/camera-api.md) | tours: from intent to camerawork; the camera package michiyuki |
| [documents/rendering.md](documents/rendering.md), [documents/recording.md](documents/recording.md) | drawing splats as a continuous surface (a survey); recording ordinary use on a real machine |
| [documents/lineage.md](documents/lineage.md) | where surfels and splats come from (1985 to 2024) |
| [documents/decisions.md](documents/decisions.md) | decisions with reasons and open items |
| [AGENTS.md](AGENTS.md) | project goals and working method |

## Development

Node.js 22 or later.

```sh
npm install
npm run typecheck   # type-check src/, test/, scripts/ and demo/src/
npm test            # compile and run node --test
npm run build       # compile src/ into dist/
npm run demo        # generate tiles, bundle, serve the demo locally
```

`npm run demo` serves on 127.0.0.1:8000; details and the other scripts
(`site`, `build:tiled`, `produce:opennagasaki`, `measure:*`) are in
[documents/demo.md](documents/demo.md) and `AGENTS.md`.

Source layout: `src/surfel-block.ts` (codec), `src/mlt-frame.ts` (frame),
`src/pointcloud/` (point cloud → Gaussians → tiles, built tile by tile),
`src/fixtures/` (deterministic synthetic data), `demo/` (browser demo),
`test/`. The camera (plans, shots, the player, the tour checks) is the
package [michiyuki](https://github.com/dwg7/michiyuki), installed from a Git tag.

## 日本語

点群から作った 3D Gaussian Splatting のスプラットを、通常の z/x/y 地図タイルに
載せて MapLibre GL JS で描画する実験です。標準仕様ではありません。タイルの
住所は従来どおり2次元、中身は3次元のスプラットなので、橋とその下の道路、垂直面、
オーバーハング、樹冠のように、同じ水平位置に複数の高さがあるものも保持できます。
沼津の MMS 点群(976,195点)は、既定の `coarse` で 603 KB の PMTiles
(同じ点の COPC の 0.12 倍。粗い表現であり可逆ではありません)になります。
河津ループ橋と谷(1.08 km²、4.76 億点、航空レーザーと MMS)は、83 MB の PMTiles
(約 77 B/m²)で、stars から配信しています。佐世保湾周辺(オープンナガサキの航空レーザー
点群 32 図郭、約 17 km²、2.01 億点)は、ズーム 13〜17 の 714 MB の PMTiles で、
全域を見渡す表示でも 6 MB の読み込みで済みます。カメラツアーも再生できます。
同じ点を 3D Tiles の点タイルで持つより、佐世保の密度で 1.5〜3 倍、河津で 45〜85 倍
小さくなります(点そのものは保持しません)。表示範囲のタイルだけを読み込みます。
サイズの県全体への換算は、これらからの外挿です。
長崎県のタイルセットは県全域です(オープンナガサキの 7,997 図郭、ズーム 6〜17、事業ごとの
色の違いを揃えたもの)。深堀から佐世保まで 13 の造船所を巡るツアー(Tour から Play)と、
トップページから雲仙と県全域のツアーがあります。東京都の区部点群(2024年)から作った上野〜秋葉原もあり、
その上空を飛ぶムービー(95 秒、ラジオデパート)を再生できます。ロッテルダム、香港、ベルンは
それぞれ 1 図郭です。ニューヨークのミッドタウン(9 タイル)は、Web メルカトルのタイルと
EqualTiles(等面積の HEALPix タイル)の両方で載せた実験を公開しています。カメラは別のパッケージ [michiyuki](https://github.com/dwg7/michiyuki)
で、ツアーは再生前に速度・加速度・旋回・地面との間隔を検査します。タイルの到着が遅いときに
画面に何が出るかの実験(E050〜E066)もあります。
[ブラウザで試す](https://dwg7.unopengis.org/dorayaki/)。

## License

CC0 1.0 Universal. See `LICENSE`. One exception: `src/equaltiles/healpix.ts` is copied from
[EqualTiles](https://github.com/kenjiyoshidahome2026-bit/equaltiles) (MIT License, © 2026 Kenji Yoshida; see
`src/equaltiles/LICENSE.equaltiles`). The built viewer carries that notice.
