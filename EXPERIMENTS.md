# Experiments

One entry per experiment: the question, the baseline, what was measured,
what was observed, and the decision. `NOTES.md` stays the chronological
log; this file collects the measured comparisons. Fields that were not
measured say so. They are not left blank.

## E001: Naive 32-byte AoS surfels

### Question

Can a conventional z/x/y tile carry enough fully 3D surfels for an
interactive MapLibre proof of concept?

### Baseline

- float32 position
- float32 normal
- float32 radius
- uint8 RGBA
- no compression
- no quantization
- no intra-tile progression

Measured on Surfel Block v3. The record is unchanged from the original
32-byte layout. The v3 header (16 bytes, plus a 4-byte table holding one
level) is 8 bytes longer than v1's 12-byte header. A single-level table
means no intra-tile progression.

### Fixture

bridge: ground, deck, underside, two four-faced piers. The demo tile is at
Sapporo Station, z18/234000/96256, 111.7 m wide.

### Measurements

- surfel count: 432
- encoded bytes: 13,844 (Surfel Block); 13,877 as the served tile (MLT
  frames, including one synthetic unknown frame)
- decode time: 0.136 ms; encode 0.137 ms (median of 50 runs, Node
  v22.19.0, `npm run measure:codec`). Browser decode: not measured.
- GPU upload time: not measured. The demo now records it (`onAdd`,
  including `gl.finish()`); read it with `dorayaki.report()` in the
  page's console.
- frame time: not measured. The demo now measures it with
  `await dorayaki.measureFrames(120)`: median frame interval and median
  CPU time of the surfel layer's `render()`. GPU time is not measured.
- browser and hardware: codec timings from Node v22.19.0 on an Apple M1
  (8 cores, 8 GB, macOS 27.2.1). Browser figures are pending. The Claude
  browser pane was hidden during this session, and in that state MapLibre
  never fires `load`.

### Observation

- In earlier sessions the bridge rendered at its geographic position in
  Chromium (Claude desktop browser pane), with pan, zoom, bearing and
  pitch working. Deck, underside and piers stayed distinct, and the depth
  test held (NOTES.md, 2026-11-12).
- At this scale, size and codec time are not constraints: 14 KB and about
  0.14 ms.

### Decision

Retain the 32-byte AoS record as the baseline. Constraints first appear
with real point-cloud data (E002), not with synthetic fixtures.

### Follow-up (2026-11-15, Surfel Block v4)

The record is no longer the 32-byte disc: v4 stores a 16-byte quantized
splat (E004's baseline). The v3 numbers above remain the 32-byte baseline;
v3 is in git history (commit `f43af71` and later, until the v4 commit).

- bridge, v4: 432 splats, 6,948 B block (50.2 % of the v3 block), 6,981 B as
  the served tile. Node codec: encode 0.73 ms, decode 0.27 ms
  (`npm run measure:codec`, median of 50). Encode is slower than v3 because
  the quaternion encoder tries 8 rounding combinations per splat.
- Browser (Claude desktop browser pane, Chromium; GPU string `ANGLE (Apple,
  ANGLE Metal Renderer: Apple M1)`): fetch 17.8 ms, decode 2.2 ms (first
  call, cold JIT, includes MLT frame extraction), GPU upload 2.6 ms
  (program creation, buffer upload and `gl.finish()`), from
  `dorayaki.report()`.
- Frame time: still not measured. `dorayaki.measureFrames()` timed out after
  20 s: the pane reports `document.visibilityState = "hidden"`, so
  `requestAnimationFrame` does not run continuously, although single frames
  do render once the tab is fronted.

## E002: Omitting weakly supported surfels in maxzoom tiles

### Question

Can omitting weakly supported surfels in maxzoom tiles bring the Numazu
tile pyramid below the COPC of the same points, without opening holes in
coverage?

### Baseline

Surfel Block v3. z18 and z19 aggregated tiles. z20 maxzoom tiles hold the
finest Gaussians (1.53 cm voxels, z22 detail) in 3 nested refinement levels
(`documents/decisions.md`). Nothing omitted: z20 = 16,396,888
bytes, 3.16× COPC.

### Fixture

VIRTUAL SHIZUOKA MMS mesh 08NE2701 (Numazu; 976,195 points; CC BY), one
Gaussian per voxel. COPC reference: PDAL `writers.copc` with only
xyz+rgb kept, 5,183,226 bytes (5.31 B per point).

### Measurements

`npm run measure:omission`. Support = number of source points in a
finest Gaussian's voxel. Of 512,401 finest Gaussians, 321,545 (63 %) have
support 1; support 2: 80,074; 3: 40,711; 4: 27,580; 5: 17,368; 6: 9,507;
7: 8,380; 8 or more: 7,236.

| strategy | min support | kept | z20 bytes | × COPC | level-0 cells covered |
| --- | ---: | ---: | ---: | ---: | ---: |
| none | — | 512,401 | 16,396,888 | 3.16 | 100 % |
| (a) global: drop before ordering | 2 | 190,856 | 6,107,448 | 1.18 | 33.8 % |
| (a) global | 4 | 70,071 | 2,242,328 | 0.43 | 12.3 % |
| (b) last level only | 2 | 383,062 | 12,258,040 | 2.36 | 100 % |
| (b) last level only | 8 | 261,165 | 8,357,336 | 1.61 | 100 % |
| (c) all refinement levels, level 0 whole | 2 | 273,132 | 8,740,280 | 1.69 | 100 % |
| (c) | 4 | 164,804 | 5,273,784 | 1.02 | 100 % |
| **(c)** | **6** | **123,016** | **3,936,568** | **0.76** | **100 %** |
| (c) | 8 | 106,351 | 3,403,288 | 0.66 | 100 % |

With (c) at support 6, as built by `npm run demo:numazu`:

- z18: 244,502 B (7,639 Gaussians)
- z19: 959,702 B (29,989 Gaussians)
- z20: 3,936,637 B (levels 99,660 / 8,416 / 14,940)
- whole pyramid: 5,140,841 B, **0.99× COPC**

Decode time (Node, median of 50): z19 tile 5.8 ms (29,989 surfels); the
larger z20 tile 22.7 ms (92,313 surfels), about 0.25 µs per surfel. Browser
decode, GPU upload and frame time: not measured (see E001).

### Observation

- Most finest Gaussians stand on a single point. They carry no shape
  (NOTES.md 2026-11-13) and are the bulk of the bytes.
- (a) is effective for size but destroys coverage. Weak cells vanish at
  every level, so the z20 view gets holes.
- (b) keeps coverage but cannot go below levels 0–1 (1.59× COPC).
- (c) keeps every level-0 cell and thins only the added detail. At
  support 6 the whole pyramid is just under COPC.
- Level 0 of z20 (99,660 Gaussians, 3.19 MB at 32 bytes) is now the floor.
  Further reduction needs a smaller record (v4), not more omission.
- Decoding into one JS object per surfel costs about 0.25 µs per surfel.
  Decoding straight into GPU-ready typed arrays would avoid it.
- Not yet checked: how z21–z22 views look with the thinned refinement
  levels.

### Decision

Adopt (c) with minimum support 6 for the Numazu tileset. It is a
producer choice (`omitWeakRefinements` in `src/progressive.ts`); the wire
format does not change. The threshold is set by `DORAYAKI_MIN_SUPPORT`.
The tileset is distributed as one PMTiles archive (`dorayaki-numazu.pmtiles`,
5,141,899 B), to be hosted on stars, not committed to `docs/`.
Next: coarser Gaussians and a compact record (E003, v4), measured against
the same COPC reference.

Update (2026-11-15): E004 compared the thinned `fine` pyramid with coarser
ones in Surfel Block v4 and chose a single-level pyramid for the hosted
Numazu tileset. The omission rule stays available (`fine` profile).

Note (2026-11-14): these runs floored every Gaussian's scales at a quarter
voxel. E003 found that this erases the thin axis of planar voxels. Counts,
supports and bytes above do not depend on it; shape statistics do.

## E003: Coarser Gaussians, and what anisotropy buys

### Question

The maxzoom tiles reproduce the point cloud closely, but cost about 5 MB.
If surfels are produced more coarsely, how much smaller does the data get,
how much fidelity is lost, and does keeping the Gaussian's anisotropy (as
3DGS does) do better than the current circular disc?

### Baseline

One Gaussian per voxel; the current record collapses each Gaussian into a
circular disc (normal = shortest axis, radius = 2·sqrt(s_a·s_b)), 32 bytes.

### Fixture

VIRTUAL SHIZUOKA MMS mesh 08NE2701 (Numazu, 976,195 points). COPC reference
5,183,226 B (xyz+rgb).

### Measurements

`npm run measure:coarse`. Voxel = tile width / 512 at the zoom whose detail
it targets. For each Gaussian, the voxel's own points are tested against the
splat's shape:

- disc: a circle of radius 2·sqrt(s_a·s_b);
- ellipse: the in-plane 2σ ellipse, which has the same area (4π·s_a·s_b);
- both use the same thickness test, |distance along normal| <= 2 s_min.

"Plane residual" is the RMS distance of points from their Gaussian's plane.
Byte ratios use 32 B (current), and estimates of 12 B for a compact disc and
16 B for a compact ellipsoid (proposed records, not implemented).

| detail | voxel | Gaussians | points / G | flat | mean anisotropy | plane residual | disc coverage | ellipse coverage | 32 B × COPC | 12 B disc × COPC | 16 B ellipsoid × COPC |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| z21 | 3.1 cm | 259,440 | 3.8 | 28 % | 1.69 | 0.21 cm | 83.3 % | 91.4 % | 1.60 | 0.60 | 0.80 |
| z20 | 6.1 cm | 99,926 | 9.8 | 46 % | 1.76 | 0.36 cm | 87.3 % | 91.3 % | 0.62 | 0.23 | 0.31 |
| z19 | 12.2 cm | 30,057 | 32.5 | 51 % | 1.96 | 0.79 cm | 86.2 % | 88.9 % | 0.19 | 0.07 | 0.09 |
| z18 | 24.4 cm | 7,650 | 127.6 | 52 % | 2.60 | 1.75 cm | 85.6 % | 88.3 % | 0.05 | 0.02 | 0.02 |

Scales are floored at 1 mm, or at a quarter voxel only for voxels with
fewer than 3 points. A first run floored every voxel at a quarter voxel. It
showed 0 % flat Gaussians and anisotropy of about 1.15 at every size: the
floor had erased the thin axis.

### Observation

- Coarsening is effective for size: each zoom step down cuts the count by
  2.6–3.9×, and the plane residual stays about 6–7 % of the voxel size, so
  under a pixel at the zoom the voxel is meant for.
- Coarse voxels are more surface-like: the flat share rises from 28 % to
  52 % and anisotropy from 1.7 to 2.6. That is the shape a circular disc
  throws away.
- At equal area, the anisotropic ellipse covers more of its points than the
  disc at every size (+8.1, +4.0, +2.7 and +2.7 points). A 12 cm ellipse
  (16 B, 0.09× COPC) covers more (88.9 %) than a 6 cm disc (12 B, 0.23×
  COPC, 87.3 %) at about 40 % of the bytes.
- Coverage of a voxel's own points favours larger shapes; the plane
  residual is the counterweight. Rendering quality is not yet compared.
- The 2026-11-13 finding "finest Gaussians are round (0 % flat)" was partly
  this floor artefact. With the corrected floor, 4.6 % of the 1.53 cm
  Gaussians are flat; most of them still stand on 1–2 points.

### Decision

Pending hfu's direction. Proposed next step: v4 record = compact anisotropic
Gaussian (quantized position, 3 log scales, quantized rotation, RGBA8;
about 16 B). Then a Numazu pyramid whose maxzoom stops at coarser detail
(z19–z20 voxels instead of point-level), compared visually and by size
against the current tiles. The scale-floor fix is adopted now
(`degenerateScale` in `src/pointcloud/voxel-gaussians.ts`).

## E004: Coarser Numazu pyramids in Surfel Block v4

### Question

Surfel Block v4 (16-byte anisotropic splats) halves the size of the same
tiles. Producing the surfels more coarsely should shrink the data further:
by how much, and what does it cost in how the data looks?

### Baseline

Numazu mesh 08NE2701 as in E002, with the `fine` profile: z18 and z19
aggregated; z20 maxzoom with 3 nested levels (6.1, 3.1 and 1.5 cm cells),
refinement Gaussians with fewer than 6 points omitted. In v3 (32-byte
records) it was 5,141,899 B as PMTiles.

### Fixture

VIRTUAL SHIZUOKA MMS mesh 08NE2701 (Numazu, 976,195 points, CC BY). COPC
reference 5,183,226 B (xyz+rgb).

### Measurements

`DORAYAKI_NUMAZU_PROFILE=<name> npm run demo:numazu`. All use v4, 16-byte
records, gzip PMTiles directories.

| profile | pyramid | splats | tile bytes | PMTiles | × COPC | bytes per source point |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| v3 `fine` (reference) | z18, z19; z20 × 3 levels, support ≥ 6 | 160,644 | 5,140,841 | 5,141,899 | 0.99 | 5.27 |
| `fine` | the same, v4 | 160,644 | 2,570,600 | 2,571,701 | 0.50 | 2.63 |
| `medium` | z18, z19; z20 one level (6.1 cm) | 137,684 | 2,203,224 | 2,204,268 | 0.43 | 2.26 |
| `coarse` | z18; z19 one level (12.2 cm) | 37,628 | 602,188 | 603,132 | 0.12 | 0.62 |

Per zoom (splats / bytes): z18 7,639 / 122,294 in every profile; z19 29,989 /
479,894 in `fine` and `medium`; z20 `fine` 123,016 / 1,968,412, `medium`
100,056 / 1,601,036.

Visual comparison: one camera 9 m south of the data and 12 m above sea
level, pitch 80°, looking north (`?lod=22` forces the finest tile and level
choice; see Observation).

- `fine`: close up, the surfaces read as a sparse cloud of small dots about
  6 cm apart, with gaps;
- `medium`: continuous, overlapping 6 cm splats; roof tiles, walls and the
  tree crown read as surfaces and volumes;
- `coarse`: 12 cm discs, visibly separate at 9 m, but the structure (roof,
  walls, crown) is still readable.

### Observation

- v4 halves the `fine` pyramid (5.14 → 2.57 MB), as the record halves.
- Going coarser saves more: `medium` is 14 % smaller than `fine` and
  `coarse` is 77 % smaller. Stopping at z19 puts the whole pyramid at 12 %
  of the COPC.
- The 6 cm level at z20 is most of the bytes: 1.60 MB of the `medium`
  pyramid's 2.20 MB.
- The nested refinement levels did not help at close range. In the
  `fine` tile, level 0 holds one *finest* (1.5 cm) Gaussian per 6 cm cell,
  not a 6 cm Gaussian. The renderer widens the drawn splats only to cover
  the cell of the finest level it draws. When all three levels are drawn,
  that floor is 1.1 cm, and omitted refinements leave holes. The extra
  detail costs 19 % more bytes than `medium` and looks worse.
- The hypothesis this suggests, not tested: a level should carry
  Gaussians fitted at its own cell size, so that each prefix is a complete
  surface, instead of sampled fine Gaussians.
- At 9 m from the data the map zoom stayed about 19.8, so by default the
  demo would draw z19 there. `?lod=` was added to the demo to compare
  levels fairly. Distance-based selection is still not implemented.
- Fidelity of the sampling itself is in E003: plane residual 0.36 cm at
  6.1 cm and 0.79 cm at 12.2 cm, with the ellipse covering 91 % and 89 % of
  a voxel's own points.

### Decision

Direction from the repository owner (2026-11-15): host `coarse` as
`dorayaki-numazu.pmtiles` (603,132 B). Lead with how light it is (0.12 times
the COPC of the same points, 0.62 bytes per source point), and refine
according to need afterwards. `medium` (2,204,268 B,
`dorayaki-numazu-medium.pmtiles`) is the next step up when close-up quality
matters, and `fine` stays as a profile for reference and for datasets dense
enough to need progressive levels. The default profile of
`npm run demo:numazu` is therefore `coarse`.

## E005: Adaptive merging of voxel Gaussians (Kawazu MMS, 50 cm class)

### Question

A uniform 49 cm grid (`kawazu-50cm`: 318,817 splats at z17, 6.33 MB with
z16) spends the same number of splats on a flat road as on a tree crown.
Can the splat count at that size be cut, or the detail raised at the same
count, by merging neighbouring Gaussians that are nearly coplanar and of the
same color?

### Method

`src/pointcloud/adaptive.ts` (`adaptiveGaussians`) starts from the occupied
voxels of a streaming accumulator. For each merge level (cells double,
`size · 2^k`) the occupied children of a parent cell are combined exactly
(parallel-axis moments) and replaced by one Gaussian when (a) the smallest
standard deviation of the merged points is at most `thickness` and (b) every
child's mean color is within `color` of the merged mean, per channel.
A parent that fails blocks all larger ancestors, so sizes never overlap. The
result is a flat list of mixed-size Gaussians in one level, not an LOD.
Aggregated zooms (z16) are unchanged. Counts: `npm run measure:adaptive`;
tiles: `DORAYAKI_ADAPTIVE_*` with `npm run build:tileset`. Data: the Kawazu
MMS mesh 08OF4060 (196.6 M points).

### Measurements (splats at the maxzoom, share of the base voxel count)

Base 49 cm (318,875 voxels), 4 levels (up to 7.8 m cells):

| thickness | color 0.1 | color 0.3 | color off |
| ---: | ---: | ---: | ---: |
| 3 cm | 91 % | 88 % | 87 % |
| 5 cm | 89 % | 84 % | 83 % |
| 10 cm | 83 % | 75 % | 74 % |
| 20 cm | 68 % | 55 % | 52 % |

Base 24.5 cm (1,232,448 voxels), 5 levels (up to 7.8 m cells):

| thickness | color 0.1 | color 0.2 | color 0.3 | color off |
| ---: | ---: | ---: | ---: | ---: |
| 3 cm | 85 % | 82 % | 80 % | 79 % |
| 5 cm | 80 % | 76 % | 74 % | 72 % |
| 10 cm | 66 % | 59 % | 56 % | 53 % |
| 20 cm | 39 % | 25 % | 20 % | 15 % |

Tiles built and viewed (zoom 18.6, pitch 55, `?terrain=1`):

| set | base | thickness, color | splats at z17 | all tiles |
| --- | --- | --- | ---: | ---: |
| `kawazu-50cm` | 49 cm uniform | – | 318,817 | 6.33 MB |
| `kawazu-ad-t20-c20` | 24.5 cm adaptive | 20 cm, 0.2 | 311,871 | 6.22 MB |
| `kawazu-ad-t10-c20` | 24.5 cm adaptive | 10 cm, 0.2 | 725,736 | 12.84 MB |

### Observations

- With strict limits (5 cm) merging removes only 11 to 20 % of the
  splats: on this scene most 50 cm and 25 cm voxels are not flat to 5 cm
  (trees, railings, walls, MMS noise).
- A uniform 49 cm cell has a thickness of up to 14 cm (cell / sqrt(12)),
  so 20 cm is no looser than the uniform grid already is.
  At 20 cm / 0.2 from the 25 cm base, the count equals the uniform 50 cm
  set (311,871 against 318,817), while the picture shows more detail: the
  lane markings on the loop road are visible, which the uniform 50 cm set
  blurs. Judged by eye in one browser view; no image metric.
- 10 cm / 0.2 at 726k splats looks like the 25 cm set (1.23 M).
- The thickness limit is the dominant parameter; the color limit moves
  the count by 10 to 25 points of share, mostly at 20 cm.
- Browser load of these 6 MB sets was slow (tens of seconds) in this
  session; not measured or investigated.

### Oblique check, 20 cm / 0.2 (`kawazu-ad-t20-c20`) against `kawazu-50cm` and `kawazu-25cm`

Same views for each set, `?terrain=1`, in the browser pane; by eye, no image
metric. The camera cannot get closer to the ground than the terrain allows,
so the requested pitch 70 at zoom 20.4 was clamped to 64.

- Road, zoom 19.4, bearing -30, pitch 70: all three show the road and the
  yellow centre line. `kawazu-50cm` and the adaptive set both show a regular
  pattern of white gaps on the road (the quads' ellipses do not cover the
  cell corners); `kawazu-25cm` has fewer, smaller gaps. The adaptive set is
  not worse than the uniform 50 cm one here.
- Road close-up, zoom 20.5, bearing -30, pitch 60: the adaptive road is made
  of larger ellipses with diamond-shaped gaps and a centre line that reads
  as a nearly continuous line; the uniform 50 cm road is round discs with
  round gaps and a dotted centre line. The gaps in the adaptive set are
  larger and more angular.
- Under the loop and in the trees, zoom 19.8, bearing 120, pitch 72: the
  adaptive set shows large flat dark ellipses on shadowed ground and trunks
  in the foreground, where the uniform 50 cm set shows round discs and the
  25 cm set small ones. Shapes are recognisable in all three; the adaptive
  one looks smoother on trunks and blobbier on foliage.
- Not reached: a railing close-up and roof edges (no building in the views).
  The loop's deck edge was only seen from zoom 19.2 and farther.

Reading: at 20 cm, no failure that the uniform 50 cm set does not already
have was found in these four views, and the centre line improves. The gaps
between large ellipses are the visible cost. Whether it is a real regression
needs a metric or a larger set of views.

### Not yet shown

- Whether `thickness = 20 cm` creates visible errors on thin structures
  (railings, wires) or at roof edges: not reached by the views below.
- Behaviour on airborne laser data and on merged MMS + airborne data.
- Whether the renderer's overdraw at large merged splats costs frame time.
- A merge rule that adapts thickness to the cell size.
- Size effect of compressing the result (not tried).

## E006: Covering the gaps between splats (`?extent=`)

### Question

Oblique views of a road show a regular pattern of white gaps between splats
(E005). Does drawing every splat larger than its 2-sigma ellipse close them,
and at what factor?

### Method

The demo's shader scales every semi-axis by `u_extent` (`?extent=<factor>`;
round splats scale their radius). `dorayaki.holeFraction(rect)` reads the
canvas back inside a render event and returns the share of near-white pixels
(each of R, G, B above 235, the basemap's background) in a screen rectangle.
Sets: `kawazu-50cm` (uniform 49 cm) and `kawazu-ad-t20-c20` (E005). Views at
`?terrain=1`, centre of the loop road: `close` zoom 20.5, bearing -30,
pitch 60, rectangle (x 0.35 to 0.65, y 0.55 to 0.9 of the canvas); `close2`
zoom 20.3, bearing 150, pitch 50 and `close3` zoom 20.0, bearing 60, pitch 45,
both rectangle (0.3 to 0.7, 0.5 to 0.95). The pane was visible.

### Measurements (share of near-white pixels)

| view | extent | uniform 49 cm | adaptive |
| --- | ---: | ---: | ---: |
| close | 1.0 | 5.05 % | 5.42 % |
| close | 1.2 | 1.24 % | 1.67 % |
| close | 1.3 | 0.97 % | 1.37 % |
| close | 1.5 | 0.62 % | 0.88 % |
| close2 | 1.0 | 3.99 % | 4.44 % |
| close2 | 1.3 | 1.30 % | 1.49 % |
| close2 | 1.5 | 0.98 % | 1.11 % |
| close3 | 1.0 | 6.03 % | 4.20 % |
| close3 | 1.3 | 4.73 % | 2.07 % |
| close3 | 1.5 | 4.15 % | 1.65 % |

### Observations

- A factor of 1.2 removes about three quarters of the gaps in `close` and
  `close2`; 1.3 and 1.5 remove a little more. 1.22 is the factor at which a
  square lattice of 2-sigma ellipses of an evenly filled cell would just
  cover the cell's corners (build.md).
- In `close3` the rectangle contains foliage and sky, so a floor of real
  gaps remains; the direction is the same.
- In the screenshot at 1.3 the adaptive road is continuous and its centre
  line is one stripe. No view with thin structures (railings) was checked
  at 1.3; the factor also thickens them and widens overlaps at edges.
- The metric counts any near-white pixel, including real gaps and bright
  road paint; it is a relative measure between factors in one view, not a
  coverage measurement.

### Not yet shown

- The cost on thin structures and silhouettes.
- Whether the factor should depend on the splat (round discs, merged cells).
- A default: the flag is off (1.0).

## E007: Merging airborne (LP) and MMS data on the Kawazu mesh, and what a surface costs

### Question

The goal is areal data: mobile mapping (MMS) where the airborne survey is
shadowed, airborne laser elsewhere. Is the size of the merged tileset
realistic, and which points are worth keeping?

### Data and method

Mesh 08OF4060 (300 m x 400 m). MMS: 196,608,664 points. Airborne LP
("Ground" product, 2019): 14,551,545 points, 121 points/m2, of which
2,492,669 are class 2 (ground) and 12,058,876 class 1; z range per
1 m x 1 m cell has a median of 16 m. `npm run build:tileset` with several
LAS files merges them into the same voxels; `@c2` / `@first` filters choose
points. Uniform 49 cm cells, z16 + z17 (the 50 cm class); the adaptive rows
start from 24.5 cm cells with the E005 rule. Bytes per m2 use the 120,526
one-metre cells that hold airborne points.

Heights: on 1,119 cells where the LP surface is locally flat (z range under
0.5 m), LP minus MMS ground has median -0.175 m (quartiles -0.19, -0.14).

### Measurements

| set | z17 splats | all tiles | per m2 | largest z17 tile |
| --- | ---: | ---: | ---: | ---: |
| `kawazu-50cm` MMS only | 318,817 | 6.33 MB | 55.7 (box) | 3.51 MB |
| `kawazu-lp-c2-50cm` | 549,337 | 11.56 MB | 96 | 4.31 MB |
| `kawazu-lp-first-50cm` | 1,641,048 | 35.03 MB | 291 | 12.44 MB |
| `kawazu-lp-50cm` (all returns) | 3,367,215 | 70.10 MB | 582 | 25.92 MB |
| `kawazu-mix-c2-50cm` | 848,755 | 17.46 MB | 145 | 7.57 MB |
| `kawazu-mix-first-50cm` | 1,855,785 | 39.08 MB | 324 | 14.87 MB |
| `kawazu-mix-50cm` (all) | 3,546,675 | 73.42 MB | 609 | 27.94 MB |
| `kawazu-mix-c2-ad-t20` (24.5 cm base, 20 cm, 0.2) | 641,362 | 14.14 MB | 117 | 6.66 MB |
| `kawazu-mix-c2-ad-t10` (24.5 cm base, 10 cm, 0.2) | 1,134,654 | 22.03 MB | 183 | 12.25 MB |

Build times 7 s to 90 s on an Apple M1 (the adaptive builds 54 and 80 s);
the adaptive build of MMS + all returns was stopped after 13 minutes.

### Observations

- MMS plus airborne ground (`kawazu-mix-c2-50cm`) shows the hillside as a
  continuous surface around the road and the loop bridge (viewed once,
  zoom 17.3, pitch 50, `?extent=1.3`; no other check).
- The airborne "Ground" file is not ground only. Keeping every return makes a
  tile of 1.6 million splats (6.2 layers over the 262,144 columns) and 582
  bytes per m2, nine times the ground class. First returns halve that.
- Adding MMS to the airborne ground adds 5.9 MB, close to what MMS alone
  costs (6.3 MB): little overlap.
- Adaptive merging saves 19 % at a loose limit (14.14 against 17.46 MB) on
  this mixed set, and none at 10 cm in this encoding (22.03 MB, more than
  uniform 49 cm, because the base is 24.5 cm).
- Taking this mesh as a scale for a 7,800 km2 prefecture (it is a forested
  slope, which inflates counts): ground only about 0.75 TB, MMS + ground
  about 1.1 TB, first returns about 2.3 TB, all returns about 4.5 TB
  (datasets.md).

### Not yet shown

- First returns plus ground as a canopy shell, or a column rule (keep the
  highest and the lowest point per column).
- Adaptive merging on the canopy sets (memory and time of the merge).
- Whether airborne colors (taken from imagery?) look right next to the
  MMS colors; they were not compared.
- Any area other than this mesh; airborne data of a city or a plain.

## E008: Encoding low-hanging fruit, and what to do with vegetation

### Question

Before publishing a PMTiles archive: is there an easy gain in the encoding,
and can vegetation be kept at a much smaller size instead of dropping it?

### Encoding: how the tile bytes compress

The largest z17 tiles of two Kawazu sets (49 cm uniform MMS + airborne ground
class: 473,211 splats, 7.57 MB; MMS + all airborne returns with the E008
rules below: 395,810 splats, 6.33 MB). Compressed size as a share of the
stored tile, Node zlib gzip level 9, brotli quality 11:

| layout | uniform tile | merged tile |
| --- | ---: | ---: |
| whole records (version 4), gzip | 84.6 % | 89.7 % |
| whole records, brotli | 75.9 % | 83.0 % |
| byte planes (version 5), gzip | 63.6 % | 68.7 % |
| byte planes, brotli | 59.0 % | 65.3 % |
| Morton-sorted, byte planes, gzip / brotli | 62.9 % / 59.0 % | 68.3 % / 65.0 % |
| Morton-sorted, delta of x, y, z, byte planes, brotli | 60.1 % | 65.5 % |

Brotli compressed bytes by field (merged tile, 395,810 splats): x 436 kB,
y 460 kB, z 565 kB, three scales 259 + 258 + 267 kB, rotation 925 kB, color
and opacity 940 kB. Rotation and color are 44 % of the compressed bytes;
positions are about one byte each, close to noise at 16 bits.

- Transposing the records into byte planes is the low-hanging fruit: gzip
  leaves 69 to 64 % instead of 90 to 85 %, a 23 to 25 % saving, with the same
  fields and quantization. Adopted as Surfel Block version 5; version 4 is
  still decoded.
- Morton ordering and delta coding of the positions gave nothing on top: the
  records already come in a coherent (z, y, x) order from the voxel grid.
- gint (a 64-bit integer of coordinate, Morton index and a rendering rank,
  for line vertices) was read; it does not carry over as an encoding. Its
  Morton order did not help here (above); its rank is a zoom-dependent
  culling order, which would be a second mandatory level-of-detail mechanism
  next to the tile hierarchy, ruled out in AGENTS.md; its reclaimed low bits
  have no counterpart, since the coordinates are kept at 16 bits. The
  spare-bits idea (a bit of the record carrying intent) stays an open option.
- Not tried: lowering the precision of rotation (24 bits) and positions
  (16 bits); both are the largest compressed fields.

### Vegetation: voxels supported by few points

On the airborne data at 49 cm cells (3,366,967 voxels, all returns), as shares of
all voxels: sparse (fewer than 5 points) 67 %, planar 15 %, linear 1 %, round
11 %, other 6 %. Class 1 alone: 70, 12, 1, 11, 6 %; ground class alone: 64, 28,
2, 4, 2 %. (Shape from the eigenvalues of each voxel's covariance for n >= 5:
round if the smallest/largest standard deviation exceeds 0.5.)
Classification codes do not separate vegetation from structures
(the MMS has classes 2 to 5, the airborne class 1 holds canopy and
structures), so a rule on shape and support was tried instead of one on class.

`adaptiveGaussians` got a sparse rule (`sparseSupport`, E005 code): a parent is
also merged when every child has fewer than that many points, whatever the
thickness and color. Merging now applies to every zoom. LP = the airborne
data, all returns, 49 cm base, 3 merge levels (cells up to 3.9 m), thickness
20 cm, color 0.2; z16 + z17 tiles (the uniform all-returns set is 70.1 MB):

| sparse support | LP all returns | MMS + LP all returns |
| ---: | ---: | ---: |
| off (thickness and color rules only) | 36.0 MB | – |
| 6 | 29.9 MB | – |
| 12 | 23.3 MB | 26.8 MB |
| 24 | 16.5 MB | 20.0 MB |

(For reference: LP ground class only, uniform: 11.6 MB; MMS + LP ground,
uniform: 17.5 MB; MMS + LP all returns, uniform: 73.4 MB.)

### Observations

- MMS + LP all returns with support 24 is 20.0 MB, 27 % of the uniform
  all-returns set and 15 % more than ground-plus-MMS at uniform cells, so
  keeping the vegetation as coarse blobs costs about 2.5 MB on this mesh.
- Viewed at zoom 17.6 and 19 (`?extent=1.3`, terrain): the forest on the slope
  is a continuous canopy of blobs, the loop bridge, its piers and the road with
  its centre line are intact. Tree detail is gone; that is the intent.
- The z15 to z17 archive built with this recipe: 1,459,754 splats, 23.36 MB of
  tiles, 15.95 MB as a gzip-tile PMTiles archive.

### Decision

Keep vegetation, merged by the sparse rule (support 24), and gzip the tiles of
the archive. Dropping vegetation (ground only) would save a few MB more but the
canopy is what makes the scene read as a place.

### Not yet shown

- Whether support 24 is right elsewhere (a city, a plain, a dense forest at
  another density); the value is tied to 121 points/m2 and 49 cm cells.
- ~~Whether Martin serves gzip-compressed MLT tiles~~: it does not (Martin 1.14.0:
  `Format Mlt and compression Gzip are not yet supported`); the hosted archive has
  raw tiles (documents/datasets.md), so the gzip saving is not realised on stars yet.
- A measure of how much the canopy loses against the original points.

## E009: The Kawazu area widened to 3 x 3 meshes, and a sparse threshold that follows the zoom

### Question

Does the size per area stay put when the area grows, and what does a prefecture
cost at that rate? (hfu: if the size hits a wall, change the algorithm.)

### Data and method

Nine meshes of 300 m x 400 m, 08OF4050 to 08OF4072 (rows 5 to 7, columns 0 to 2,
900 m x 1,200 m = 1.08 km2). Airborne LP "Ground" (all returns) for all nine,
MMS for four (4050, 4060, 4070, 4071); 476,004,940 points in 13 files
(documents/build.md). Each mesh was built alone with the E008 recipe
(49 cm cells at z17, three merge levels, thickness 20 cm, color 0.2, sparse
threshold 24; z15 to z17) and the tilesets were joined by `npm run merge:tilesets`
(8 GB of RAM do not hold the voxels of nine meshes at once). Peak memory per mesh
build 1.23 GB, 20 to 50 s each, 269 s in all. Mesh seams are not reconciled.

### Measurements

Same threshold at every zoom (24):

| zoom | tiles | size | per m2 | median tile | largest tile | splats |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| z15 | 4 | 31.9 MB | 29.5 B | 15.55 MB | 16.15 MB | 1,992,374 |
| z16 | 12 | 89.3 MB | 82.7 B | 4.55 MB | 22.57 MB | 5,582,386 |
| z17 | 30 | 98.8 MB | 91.4 B | 3.59 MB | 7.17 MB | 6,172,195 |
| all | 46 | **220.0 MB** | **203.7 B** | | | 13,746,955 |

The zoom levels below z17 held almost as many splats as z17 (z16: 0.9 times,
z15: 0.32 times), not a quarter each. The sparse rule keeps a Gaussian that has
at least 24 points; a coarser cell holds more points, so fewer voxels qualify
for merging. The threshold was therefore multiplied by 4 for each zoom below the
maxzoom (z16: 96, z15: 384; `DORAYAKI_ADAPTIVE_SPARSE_SCALE=4`), since a cell
there has 4 times the area. On mesh 08OF4060 alone: scale 1: 23.36 MB; scale 2:
18.83 MB; scale 4: 15.19 MB (z15 3.32 to 0.78 MB, z16 8.81 to 3.18 MB, z17 11.23 MB
unchanged). Rebuilt for all nine meshes with scale 4:

| zoom | tiles | size | per m2 | median tile | largest tile | splats |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| z15 | 4 | 6.3 MB | 5.8 B | 2.88 MB | 3.35 MB | 391,166 |
| z16 | 12 | 27.0 MB | 25.0 B | 1.35 MB | 6.47 MB | 1,688,254 |
| z17 | 30 | 98.8 MB | 91.4 B | 3.59 MB | 7.17 MB | 6,172,195 |
| all | 46 | **132.0 MB** | **122.2 B** | | | 8,251,615 |

Per mesh (scale 4): 12.0 to 16.7 MB (scale 1: 20.9 to 27.3 MB). The PMTiles archive
with raw tiles is 132,030,481 bytes.

### Observations

- The size follows the area: about 25 MB per mesh before, about 15 MB per mesh
  after, with a spread of a factor 1.4 between meshes (a forested slope, a road
  corridor, a village in the valley); one mesh (4060) was 195 B/m2 against
  204 B/m2 for nine.
- Scaling the threshold with the zoom cuts the total by 40 %, the pyramid cost
  from 1.2 times the z17 size to 0.34 times, and the largest tile from
  22.6 MB to 7.2 MB.
- Viewed at zoom 16.35 and 16.63 (`?terrain=1`, `?extent=1.3`): the widened area
  is a continuous forested valley, the loop bridge stays readable in the z16
  tiles of scale 4; no mesh seam was seen in these views.
- Taken as a scale for the prefecture (7,800 km2, this slope as the model, which
  it is not): 122 B/m2 is about 0.95 TB with all three zooms and 91 B/m2, about
  0.71 TB, for z17 alone.
- Loading everything at once costs: the 46-tile, 8.25 million-splat set took
  fetch 0.8 s, decode 3.2 s, upload 2.1 s on an Apple M1 (local server). Only
  the z16 tiles (1.69 million splats) were drawn at the view above. Loading
  tiles on demand is needed at this size.

### Decision

Keep the E008 recipe with the sparse threshold multiplied by 4 per zoom step.
At this rate a prefecture is near the 1 TB the owner named; there is no wall
yet, and the next lever is z17 (91 B/m2), not the pyramid.

### Not yet shown

- Anything outside this valley: a town, a plain, an airborne-only area.
- How the mesh seams look in close views.
- Whether a threshold of 384 at z15 and 96 at z16 loses anything the eye
  misses at those zooms (compared in two views only).
- Tile-on-demand loading in the demo.

## E010: The terrain hides splats: how far is the DEM from the point cloud's ground?

### Question

With `?terrain=1` the MapLibre terrain mesh (stars' `mapterhorn-japan-bridge`
DEM) hides splats of the ground and of the villages where it lies above them
(white patches in the Kawazu area). Is the fix a large shift (hfu suggested about
10 m, lowering the terrain or raising the data), or a small one?

### Method

360 airborne ground points (class 2) were sampled over the nine meshes (about 40
per mesh, a fixed pseudo-random seed), converted to longitude and latitude, and
compared with `map.queryTerrainElevation` on the page (`kawazu-area`, zoom 15.7,
pitch 0, terrain on): DEM minus LP z. Then the DEM was lowered by 0, 1, 2, 3, 4
and 10 m through the raster-dem source (`encoding: "custom"` with Terrarium
factors and `baseShift`; MapLibre decodes red x redFactor + green x greenFactor +
blue x blueFactor minus baseShift, so a lower terrain needs a larger baseShift,
found by trying) and the share of near-white (background) pixels was read back in
two screen rectangles of the village view (zoom 17.2, bearing -30, pitch 60), the
village on the left and the road.

### Measurements

DEM minus LP ground (m): 5 % -0.86, 25 % -0.37, median -0.12, 75 % +0.12, 95 % +0.74,
maximum +2.40, mean -0.12. Share of points where the DEM is above the ground by
more than 0.5 m: 8.1 %; 1 m: 2.8 %; 2 m: 0.3 %; 5 m: 0 %. Below the ground by more
than 2 m: 0.6 %; 5 m: 0 %.

Near-white pixel share in the village view:

| terrain lowered by | village | road |
| ---: | ---: | ---: |
| 0 m | 0.18 % | 0.38 % |
| 1 m | 0.03 % | 0.04 % |
| 2 m | 0.02 % | 0.01 % |
| 3 m | 0.02 % | 0.01 % |

### Observations

- The DEM agrees with the airborne ground within about one metre for 97 % of the
  samples; it is never more than 2.4 m above it. A 10 m shift is far larger than
  the discrepancy and would lift the splats 10 m off the basemap's roads and
  rivers; 1 to 2 m removes the white patches. Lowering the terrain by 3 m made
  the village view show no patches (screenshot).
- Lowering the terrain and raising the data (`?dz=`) give the same relative offset.
  The terrain was lowered because the data then keeps its true orthometric heights
  and the hack sits in the DEM, whose only job is to hang the basemap on.
- A 2 m offset leaves the basemap (draped on the lowered terrain) 2 m below the
  data: not visible at map scale; not examined in close views.

### Decision

The demo lowers the DEM by 2 m by default (`?terrainshift=<m>`; 0 keeps the DEM as
it is). The samples are from one valley; other areas and a finer DEM may need a
different value.

### Not yet shown

- Other areas (a plain, a town) and the DEM tiles at zoom 16 and above (the zoom
  15.7 view used coarser tiles for some of the area).
- Whether a 2 m offset is visible between draped basemap lines and the splats in
  close, low-pitch views.

## E011: Instability when zooming out: JS memory, a lost WebGL context, and the per-zoom threshold

### Question

Zooming out made the demo unstable (the page seemed to be reset). Hypothesis (hfu):
the zooms below z17 load too many points, so they need a much coarser
simplification, perhaps ten times coarser per zoom step (forest is more than
two-dimensional) instead of four.

### Method

The nine-mesh set served locally (`?fixture=kawazu`; pane visible; Chromium of the
Claude desktop app on an Apple M1, 8 GB). The page jumped through zoom 17.5, 16.5, 16,
15.5, 15, 14 at pitch 60, waited until no tile was loading, and recorded the tiles and
splats held, `performance.memory.usedJSHeapSize`, the median frame interval over 15 to
20 frames and the number of `webglcontextlost` events. The context was also lost on
purpose (`WEBGL_lose_context.loseContext()`, then `restoreContext()`), which is what a
browser does when it reclaims GPU memory. The per-zoom threshold factor was tried on mesh
08OF4060 (4, 10, 16) and, for 10, on all nine meshes.

### Measurements before the change

| zoom | z drawn | tiles | splats | JS heap |
| --- | --- | ---: | ---: | ---: |
| 17.5 | z17 | 9 | 2,653,724 | 739 MB |
| 16.5, 16 | z16 | 9 | 1,612,076 | 1,025, 1,058 MB |
| 15.5 to 14 | z15 | 4 | 391,166 | 498 to 538 MB |

The frame interval was 16 to 17 ms at every zoom (the display's rate) and no context was
lost in normal use. After the simulated loss and restore, the `surfels` layer was no
longer in the style (124 layers, no `surfels`), no splat was drawn again and the
basemap rendered black.

### Observations

- The sets below z17 are smaller, not larger: 1.6 million splats at z16 and 0.39
  million at z15 against 2.65 million at z17. The hypothesis that low zooms load too many
  points is not supported by these counts.
- The heap held 739 MB at z17 for 2.65 million splats: the decoded `Splat` objects
  (about 280 bytes each) stayed in memory after the data had been uploaded. The peak was
  1,058 MB right after switching from z17 to z16, when the old set, its garbage and the
  new set coexisted. A tab limit (WebKit reloads a page that uses much memory) or an
  8 GB machine under other load would explain a reset.
- Loss of the WebGL context is not handled by MapLibre for a custom layer; it is a
  second plausible reset.

### The change

- A tile is turned into instance data (56 bytes per splat) when it is loaded and the
  Splat objects are dropped; the layer uploads that data and keeps nothing. Fresh load at
  zoom 17.5: 739 to 420 MB; over the zoom sequence the heap stayed at 229 to 383 MB.
- On `webglcontextrestored` the demo adds a new layer and `TileStreamer.reset()` makes
  the next update load the tiles again. After the simulated loss, 9 tiles and 1,612,076
  splats were drawn again after 1.9 s, with the basemap intact.

### The per-zoom threshold factor

Occupied voxels of the airborne cloud (all returns), uniform cells (E007): z16
1,013,689 against z17 3,367,215, a ratio of 0.30 per zoom step: a dimension of about 1.7,
below two, not above, at these cell sizes (the points are too sparse to fill a volume at
49 cm).
The sparse threshold is nevertheless worth raising for size and for load time. Mesh
08OF4060, z15 / z16 / z17 splats and total size:

| factor | z15 | z16 | z17 | total | z16 / z17 |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 48,452 | 198,878 | 702,139 | 15.19 MB | 0.28 |
| 10 | 15,854 | 102,341 | 702,139 | 13.13 MB | 0.15 |
| 16 | 10,405 | 76,969 | 702,139 | 12.63 MB | 0.11 |

Viewed at zoom 16.1 (pitch 67), factors 4 and 10 look the same (the loop bridge and
the forest). Nine meshes with factor 10 (`kawazu-v2`), against factor 4:

| zoom | factor 4 | factor 10 |
| --- | ---: | ---: |
| z15 | 6.3 MB, 391,166 splats | 1.4 MB, 84,477 |
| z16 | 27.0 MB, 1,688,254 | 10.9 MB, 678,826 |
| z17 | 98.8 MB, 6,172,195 | 98.8 MB, 6,172,195 |
| all | 132.0 MB (122 B/m2) | **111.0 MB (103 B/m2)** |

The largest z16 tile fell from 6.47 to 2.65 MB. At the showcase view
(`#map=16.63/34.790766/138.939214/128.7/67`) the page fetched 8 tiles, 26.9 MB before and
10.8 MB with factor 10 (676,201 splats drawn, 121 MB of JS heap).

### Decision

Keep the memory change and the context restore. Use factor 10 for the zooms below the
maxzoom (`DORAYAKI_ADAPTIVE_SPARSE_SCALE=10`). Prefecture scale at 103 B/m2: about
0.8 TB (an extrapolation from one valley).

### Not yet shown

- A crash was not reproduced: the instability itself is explained, not observed (no
  reload or context loss happened in normal use on this machine). hfu's browser and
  symptom were not examined.
- Zooms below 14: below z15 the demo draws the z15 tiles (four of them) at any zoom.
- GPU memory was estimated (56 bytes per splat, about 150 MB at z17), not measured.

## E012: a render-based measure of what coarser tiles lose

### Question
Every lossy choice (the per-zoom threshold factor, the sparse rule, a lower maxzoom) was
judged by eye. Can the difference between two tile sets, seen from a fixed camera, be
measured in Node without a browser?

### Method
`demo/src/cpu-render.ts` draws the splats of a set of tiles into an 800 x 600 image with a
depth buffer, from a map view (lng, lat, zoom, bearing, pitch) with MapLibre's camera model.
It is a proxy: flat color, no lighting, no opacity. `demo/src/image-metrics.ts` compares a
reference image with a candidate: `holes` (reference pixels the candidate leaves empty),
`extra` (the opposite), color error (`mae`, `psnr`) and depth difference over pixels both
cover. With `block` 4 both images are averaged over 4 x 4 pixels first, which ignores
pixel-level texture and compares the look at a coarser scale. `npm run measure:quality`
runs it. Tests: `test/cpu-render.test.ts` (a plane's color and depth, identical images,
holes, color and depth differences).

Here: mesh 08OF4060 built with threshold factors 4, 10 and 16 (`kawazu-s4`, `-s10`, `-s16`),
reference the z17 tiles (identical in the three builds), candidate their z16 or z15 tiles,
three views (the showcase view, z18.5 pitch 60, and a top view at z17.5). Time: about 3 s
per run.

### Measurements (view 1, the showcase view; block 4)

| candidate | splats | holes | mae (0-255) | psnr dB | depth median (m) |
| --- | ---: | ---: | ---: | ---: | ---: |
| factor 4, z16 | 198,878 | 0.35 % | 3.5 | 33.0 | 0.58 |
| factor 10, z16 | 102,341 | 0.62 % | 4.6 | 31.2 | 0.87 |
| factor 16, z16 | 76,969 | 0.81 % | 5.1 | 30.5 | 0.97 |
| factor 4, z15 | 48,452 | 0.80 % | 5.4 | 29.6 | 1.05 |
| factor 10, z15 | 15,854 | 2.39 % | 7.4 | 27.3 | 1.57 |
| factor 16, z15 | 10,405 | 4.18 % | 8.5 | 26.4 | 2.10 |

The other two views order the candidates the same way. At block 1 (pixel level) the
errors are larger (mae 7.6 to 13.5) and the order is the same.

### Observations
- The measure ranks the candidates as expected: more merging, higher error; z15 worse than
  z16. It separates what E011 judged "the same by eye": factor 10 at z16 costs about one
  grey level of mean error and 0.3 points of holes against factor 4, for half the splats.
- The reference is the finest tiles built (49 cm cells, merged), not the point cloud, so this
  measures the loss of going coarser in the pyramid, not the loss against the data.
- depthP95 (8 to 19 m) is dominated by canopy, where the two sets see different layers; use
  the median.
- Not yet checked: a threshold on these numbers that matches what a viewer calls
  "visibly different" (the images agree with the eye at factor 4 to 10, not tested beyond).

### Decision
Keep. It is the tool for B-2 to B-4 (sparse rule at z17, encoding changes that quantize more,
per-area maxzoom): change one thing, render, read the table.

## E013: 16-byte records on the GPU

### Question
The GPU held 56 bytes per splat (float attributes made from decoded Splat objects) although the
wire record is 16. Can the record go to the GPU as it is, with the vertex shader decoding it, and
look the same?

### Method
`packedSurfelBlock` (src/surfel-block.ts) returns a block's records as 16-byte records without
making Splat objects (version 5 planes are transposed; version 4 is copied). The layer uploads
them as one `uvec4` attribute per instance and a second program (`PACKED_VERTEX_SHADER` in
`demo/src/gpu-surfels.ts`) decodes position, scales, rotation (smallest three), axis order,
roundness and color as `splat-instances.ts` does. `?gpu=legacy` keeps the old path. Compared in
the browser (Chromium of the Claude desktop app, Apple M1) on the Kawazu archive from stars: the
canvas of the same camera, averaged over 25 x 25 blocks, in both modes.

### Measurements
| view | splats | mean block difference (0-255) | largest block difference |
| --- | ---: | ---: | ---: |
| zoom 16.63, bearing 128.7, pitch 67 | 676,201 | 0.001 | 0.02 |
| zoom 18.5, bearing -30, pitch 60 | 1,591,264 | 0.006 | 0.37 |

Loading the z17 view (6 tiles, 1,591,264 splats): decode 666 ms before, 47 ms after (no Splat
objects, no instance arrays); GPU upload 32 ms before, 15 ms after; buffers 89 MB before
(56 bytes), 25.5 MB after (16 bytes). The JS heap read 75 MB right after the load against 26 MB
for the old path, and 25 MB 20 seconds later (transient arrays not yet collected).

### Observations
- A first z18.5 comparison showed a large difference (mean 24.8). The camera had moved: MapLibre
  ended at zoom 18.44 in one run (the user also clicked in the page). With the camera at exactly
  zoom 18.5 / bearing -30 / pitch 60 in both runs, the difference is the one above. Compare
  camera values with the images.
- Ties in scale code and the roundness threshold (largest code minus smallest code at most 5,
  the same as a ratio below 1.5 in `splat-instances.ts`) are decided on the integer codes, so
  both paths choose the same axes.
- Block means do not prove equal pixels; no per-pixel comparison was made.

### Decision
Keep; packed is the default. `?gpu=legacy` stays as a comparison path for now.

## E014: staged first display

### Question
At the default Kawazu view (zoom 18.5, pitch 60) the map was empty until all six z17 tiles
(25.8 MB) had arrived. Can the view show something sooner?

### Method
`TileStreamer` (demo/src/tile-streamer.ts) takes `staged`: when nothing has been handed over yet
(page start, or after `reset`), it also loads the next coarser zoom's tiles of the same view and
hands them over when they are complete, if the target set is not there yet; the target set then
replaces them as before. Later zoom changes do not stage (the layer already shows a set).
`?staged=0` switches it off. `dorayaki.deliveries` records each handed-over set. Network times
were taken with `fetch` and a fresh query string (no HTTP cache) from this Mac to stars, all tiles
of a set in parallel.

### Measurements
| set | tiles | bytes | time to fetch all |
| --- | ---: | ---: | ---: |
| z16 (shown first) | 4 | 6,035,801 | 0.82 s |
| z17 (target) | 6 | 25,840,074 | 2.75 s |

On the page: z16 delivered, then z17 (`deliveries`: z16 4 tiles 6.0 MB, then z17 6 tiles 25.5 MB).
With the browser's HTTP cache warm both arrived within 0.1 s of each other (454 and 538 ms), so
the page's own timing does not show the gain; the two fetch times above do.

### Observations
- The first picture needs about a quarter of the bytes and about a third of the time of the
  target set on this connection; a slower connection widens the gap.
- The z16 picture is coarser, so the view changes when z17 replaces it (no fade).
- Staging asks for both sets at once, so the z17 fetch is not delayed (bandwidth is shared).

### Decision
Keep, on by default.

## E015: tiles of several zooms by distance (`?mixed=1`)

### Question
The demo draws the tiles of one zoom, the nearest nine in view. In a tilted view the far ground is
then empty (nine tiles do not reach it), and the one zoom is a compromise between near and far.
Can tiles of several zooms be drawn at once, each where the camera is close enough to deserve it,
within a bounded number of tiles?

### Method
`demo/src/mixed-selection.ts`: walk the tile pyramid from the coarsest zoom; keep a tile when the
part of it nearest to the camera would be drawn at a map zoom below the next zoom (the existing
floor rule, per tile instead of per map; `effectiveZoom` in `demo/src/camera.ts` is the zoom at
which a point is seen), when no finer zoom exists, or when any of the finer tiles replacing it is
missing; otherwise replace it by the finer tiles. The result is a partition (no tile covers another),
cut to the 24 tiles nearest the view centre. `TileStreamer` takes a `select` function for it (the
staged first delivery calls it with a coarser cap), the layer draws every tile it is given
(`drawAllTiles`), and the demo wires it to `?mixed=1`. The camera model of the software renderer was
moved to `camera.ts` and shared, with `visibleBounds(view)` (the ground the camera sees, cut at
20 km), so that `npm run measure:quality -- <dir> 17 mixed` can compare, from fixed cameras and
against the z17 tiles everywhere, what the demo draws now (the nearest nine tiles of the zoom picked
from the map zoom, among those in view), the same with all tiles of that zoom, and the mixed set.
Tileset: the nine-mesh Kawazu archive (factor 10; z15, z16 and z17), 800 x 600 renderings, block 4.

### Measurements (block 4; MB are the tile files' sizes)
| view | candidate | tiles | MB | holes | color error (0-255) |
| --- | --- | --- | ---: | ---: | ---: |
| zoom 16.63, pitch 67 (showcase) | mixed | z16:7 z17:2 | 20.3 | 0.4 % | 2.8 |
| | now (nearest 9) | z16:8 | 10.8 | 0.4 % | 3.7 |
| zoom 17.2, pitch 75 | mixed | z16:6 z17:8 | 44.3 | 0.3 % | 3.0 |
| | now (nearest 9) | z17:9 | 32.1 | **87 %** | 17.8 |
| zoom 16.2, pitch 80 | mixed | z15:1 z16:3 z17:4 | 18.8 | 0.07 % | 1.6 |
| | now (nearest 9) | z16:6 | 6.1 | 0.3 % | 4.0 |
| zoom 18.5, pitch 60 | mixed | z16:2 z17:3 | 17.8 | 0.06 % | 0.9 |
| | now (nearest 9) | z17:6 | 25.5 | 0 % | 0 |
| zoom 17.5, top-down | mixed | z16:2 z17:2 | 12.2 | 0.09 % | 1.2 |
| | now (nearest 9) | z17:4 | 16.2 | 0 % | 0 |

In the browser (`?fixture=kawazu-stars&mixed=1` at zoom 17.2, pitch 75, bearing 128.7): staged
delivery z16 8 tiles (10.8 MB), then 17 tiles (z17 12, z16 5; 65.7 MB, 4,103,361 splats, 66 MB
of GPU buffers at 16 bytes each); the far ridge and the loop bridge both drawn.

### Observations
- In a steeply tilted view at zoom 17.2 the nearest nine z17 tiles leave 87 % of the reference's
  pixels empty; the mixed set leaves 0.3 %, for 12 MB more. This is the case that motivated it.
- Near views (zoom 18.5, top-down) draw fewer bytes than now (17.8 vs 25.5 MB) because tiles at the
  edge of the view are taken from a coarser zoom, at 0.9 to 1.2 grey levels of color error.
- Views at zoom 16 to 16.6 cost 2 to 3 times the bytes of the single zoom, for a color error
  that is 25 to 60 % lower: the quality is bought with bytes.
- The simulated view 2 chose 14 tiles (44.3 MB); the browser chose 17 (65.7 MB): the real map's
  bounds are wider than `visibleBounds`, and the canvas is larger. The cost of a view depends on
  the screen; the cap is a tile count (24), not bytes, so the worst case is 24 z17 tiles, about
  85 MB on this archive.
- Not seen: seams between tiles of different zooms (no cracks noticed in one screenshot; not
  looked for), frame time with 4 million splats.

### Decision
Kept behind `?mixed=1`, not the default: the byte cost at ordinary views is higher than now, and
a byte budget (the selector knows tile counts, not sizes) is not designed. Next questions:
a byte-aware cap, and per-area maximum zoom (B-1), which this selector already handles
(a finer tile is used only where it exists).

## E016: where the bytes of a tile go, and which precision is free (in progress)

### Question
Tiles are 16 bytes per splat (98.8 MB for the 6.17 million z17 splats of the Kawazu archive). What can a better
encoding save, losslessly and with which precision reductions?

### Method
`npm run measure:encoding -- <dir> <zoom>`: per field, zero-order entropy (bits per splat, per tile; an adaptive entropy
coder would approach it) of the stored value and of simple transforms; gzip and brotli of the block as stored and with the
fields rearranged. `npm run measure:precision -- <dir> <zoom>`: requantize one field at a time, render original and
variant from three cameras with the software renderer (E012), compare (color error, PSNR, holes; block 4; worst of the
views). The tiles are stored in raster order (99.5 % of neighbours in row-then-column order).

### Measurements: bits per splat (Kawazu factor-10 archive, z17, 6,172,195 splats)
| field | stored | ideal after a transform |
| --- | ---: | ---: |
| position x, y (32) | 32 | row delta 1.2 + column delta 6.5 + sub-cell 7.0 + 7.0 |
| height (16) | 16 | delta to previous 7.9 |
| scales (24) | 24 | x 5.3, y - x 5.8, z - x 6.1 |
| rotation (24) | 24 | 0.0 + 6.3 + 6.1 + 6.0 |
| color (24) | 24 | r 6.8, g - r 4.8, b - r 5.8 |
| alpha (8) | 8 | 0 (always 242) |
| total | 128 (101.4 as stored bytes) | **82.3** |

gzip: 10.95 bytes per splat as stored (31 % less than 16), 10.50 rearranged (34 % less); brotli quality 9: 11.4 and 10.9.

Precision reductions (mesh 08OF4060, z17, 702,139 splats; color error in 0-255, worst of three views):
| change | bits saved | color error | PSNR dB |
| --- | ---: | ---: | ---: |
| position x, y 12 bits (from 16) | 8 | 1.0 | 41.4 |
| position 11 / 10 bits | 10 / 12 | 1.6 / 2.6 | 38.7 / 35.4 |
| height step 2 / 5 / 10 cm (from 4 mm) | 2.3 / 3.6 / 4.6 | 0.4 / 0.8 / 1.3 | 46.8 / 42.8 / 39.9 |
| scale 6 / 4 / 3 steps per octave (from 10) | 2.2 / 4.0 / 5.2 | 0.7 / 1.0 / 1.3 | 43.7 / 41.7 / 40.2 |
| rotation 5 / 4 / 3 bits per component (from 7) | 6 / 9 / 12 | 0.8 / 1.4 / 2.3 | 43.4 / 40.0 / 36.3 |
| color 6 / 5 / 4 bits per channel (from 8) | 6 / 9 / 12 | 0.6 / 1.3 / 2.6 | 49.1 / 44.0 / 38.0 |
No change produced more than 0.23 % holes.

### Observations
- The data is mostly forest: scale, rotation and color carry 5.3 to 6.3 bits each per field and are close to noise, so
  lossless modelling gains little (101 -> 82 bits at best, and gzip gets about the same).
- Raster order makes the cell gap small: the stored row and column cost 7.7 bits after deltas, and a single gap in raster
  order (not measured) should cost about 2.
- Together, position 12 bits (-8), height 2 cm (-2.3), scale 6 steps (-2.2), rotation 5 bits (-6), color 6 bits (-6) save about
  24 bits (a 96-bit, 12-byte record), if the errors add up like the worst single ones (not measured together).
- gzip is the only general compressor the browser decodes natively (DecompressionStream), and stars' Martin cannot read gzip
  MLT tiles (datasets.md), so the 31 to 34 % of gzip is not available yet.
- The alpha byte is constant (242) and the renderer ignores it. Class and return data in the LAS files: airborne LP has
  class 1 (unclassified, 90 %) and 2 (ground, 10 %), return numbers 1 to 5; MMS has 2 (ground 14 %), 3, 4, 5 (vegetation 86 %).

### Decision
Open. Not yet: a combined run of the reductions, the format change itself, the alpha question (hfu's idea: vegetation more
transparent, which would use the alpha byte instead of dropping it).

## E017: vegetation more transparent (hfu's idea)

### Question
Can vegetation be told from ground, and drawn more transparent, so that the ground and structures under a canopy show
through?

### Method
Data: class and return histograms (sampled) of the Kawazu LAS files: airborne LP 08OF4060: class 1 (unclassified) 90 %,
class 2 (ground) 10 %, return numbers 1 to 5; MMS 08OF4060: class 2 14 %, 3 (low vegetation) 23 %, 4 13 %, 5 50 %.
`VoxelAccumulator` keeps a vegetation weight sum per voxel (14 doubles per voxel instead of 13); `adaptiveGaussians` merges
it exactly; the Gaussian's opacity goes from 0.95 to `vegetationOpacity` with the share. The builder marks vegetation per
file: `@v3+4+5` (class) or `@vr` (more than one return). The shader draws the alpha as screen-door transparency
(interleaved gradient noise on the pixel; discarded pixels write no depth, so nothing needs sorting), switched by `?veg=1`;
opacities from 0.94 up count as opaque, so the default 0.95 is unchanged. Built: mesh 08OF4060, MMS with `@v3+4+5` and
LP with `@vr`, the recipe of the Kawazu archive, vegetation opacity 0.5: `kawazu-veg` (dev tileset; `kawazu-s10` is the same
mesh without it).

### Measurements
- Size: 13,127,290 bytes against 13,127,262 for `kawazu-s10`: no change (the alpha byte was already there).
- Alpha of the z17 splats (702,139): 88.3 % in [0.5, 0.625), 6.0 % in [0.625, 0.75), 3.1 % in [0.75, 0.875), 2.6 % opaque.
  So about nine tenths of this mesh's splats are mostly vegetation by these rules.
- Build 53 s, 0.32 GB peak.
- Tests: the opacity follows the share (all, none, half), and merging keeps the share of all points.

### Observations
- With `?veg=1` the vegetation is drawn as a dither pattern, visible at close range (zoom 18 and above) and finer at a
  distance; the road and the loop bridge stand out more than with opaque forest.
- Not judged: whether 0.5 is the right opacity, whether the dither is acceptable, whether the ground under the canopy
  shows (the browser view was being moved by hand while I looked, so no side-by-side of the same camera was taken).
  The software renderer of E012 ignores opacity, so there is no number yet.
- Classes by return count mark any multi-return pulse, so tree-like edges of buildings are vegetation by this rule; no
  check was made against the structures in the mesh.
- The alpha byte is now used, so the idea of dropping it in a tighter encoding (E016) becomes one or two bits.

### Decision
Abandoned and reverted (hfu, after looking at `kawazu-veg` against `kawazu-s10`: the transparency did not work as
hoped; no further reason was recorded, and none was measured). The code (vegetation share in the accumulator and the
merge, the `@v`/`@vr` filters, the screen-door shader, `?veg=1`) was removed again; this entry and the class and return
histograms above stay. The local build `demo/tiles/kawazu-veg` was deleted. If the idea returns: the classes in the data
make the vegetation share cheap to compute (E017 method), and what to try differently is the way transparency is drawn
(sorted blending instead of screen-door noise) and the opacity, neither of which was explored.
- The alpha byte stays unused and constant, so the note in E016 about dropping it applies again.

### E016 result: version 6 (12-byte records), 2026-11-16

Combined reductions (software renderer, block 4, worst of three views; mesh 08OF4060, z17): position 13 bits
(from 16), height 2 cm, scale 6 steps per octave, rotation 5 bits per component, color 6 bits per channel: color error
1.59 of 255, PSNR 40.0 dB, 0.07 % holes (position 12 bits instead of 13: 1.76, 39.1 dB). The scales of a z17 tile span
11 to 11.6 octaves (smallest 2^-10 m, the builder's floor), so a 7-bit code at 6 steps per octave (21 octaves) from the
block's smallest scale covers them.

Version 6 (documents/format.md): 96-bit records, x 13, y 13, z 14, three scales 7 bits each, rotation 17,
color 6 bits per channel; alpha moves to the header (one opacity per block); header 40 bytes. Opt-in
(`{ version: 6 }`, `DORAYAKI_BLOCK_VERSION=6`); reads 4, 5 and 6. The vertex shader decodes the record as uploaded
(a `uvec3` per instance), so the GPU holds 12 bytes per splat (it held 16, and 56 before E013).

| | version 5 | version 6 | ratio |
| --- | ---: | ---: | ---: |
| mesh 08OF4060 (11 tiles) | 13,127,262 B | 9,846,006 B | 0.750 |
| nine meshes (46 tiles, 6,935,498 splats): z15 | 1,351,910 | 1,014,034 | 0.750 |
| z16 | 10,862,055 | 8,146,845 | 0.750 |
| z17 | 98,757,239 | 74,068,696 | 0.750 |
| archive | 110,972,600 | 83,230,961 | 0.750 |
| per square metre (1.08 km2) | 103 B | 77 B | |
| largest tile | 7.17 MB | 5.38 MB | |

In the browser (Apple M1; mesh 08OF4060, zoom 18.5, bearing -30, pitch 60, 682,792 splats, same camera in both): the
25 x 25 block means of version 6 and version 5 differ by 0.63 of 255 on average (largest block 6.3; 81 of 1,875 blocks
by more than 2, scattered, with no brightness bias: -0.05), so the shader decoding agrees with the codec to within
the quantization.

### Observations
- Exactly 0.750: the record is 12/16 bytes and the header and level table are negligible; the saving does not depend
  on the data.
- Whole 12-byte records are less compressible than the version 5 planes: the 31 to 34 % of gzip measured above is
  not expected on top of this (not measured on version 6).
- Per-block `alpha` closes the door on per-splat opacity in this layout (E017 was abandoned, so nothing uses it).
- The entropy-coding route (about 82 bits at best, E016 table) was not taken: it needs a decoder with state per field and
  would not be uploaded to the GPU as it is.
- The nine-mesh build was run through `merge:tilesets`, which decodes and re-encodes the tiles it merges (the
  pyramid keeps one tile per address except at mesh seams), so tiles at seams were quantized twice.

### Decision
Version 6 is kept opt-in. The hosted Kawazu archive stays version 5 until hfu decides to replace it (a build
and upload as before; the TileJSON version parameter must change).

## E018: a softer, more Gaussian-splat-like look (`?look=soft`)

### Question
Splats are drawn as flat, opaque, hard-edged ellipses. Can they be drawn so that they look like Gaussian splats (soft
overlapping blobs), without sorting millions of splats per frame?

### Method
Two passes per frame over the same tiles (demo/src/surfel-layer.ts, gpu-surfels.ts): first an opaque pass of splats shrunk
by `coreScale` (default 0.8) that writes depth, then a pass of splats grown by `softScale` (default 1.4) with a Gaussian
falloff, `0.95 * exp(-falloff * r2)` over the quad (r2 = 1 at its edge), premultiplied alpha blending, depth test against
the cores, no depth write. Splats overlap their neighbours with soft edges, and nothing is sorted: the order dependence is
confined to the feathered rims. `?softcore=`, `?softscale=`, `?softfalloff=` change the three numbers. The default look is
unchanged (one opaque pass).

### Observations (looked at, one browser, Kawazu archive)
- First defaults (core 0.8, feathered 1.4, falloff 3.5): edges between splats melt into each other; the picture is slightly
  softer than the flat one and otherwise the same.
- A stronger setting (core 0.5, feathered 2, falloff 7) gave a soft, painterly foliage while the bridge and the road stayed
  legible, **but hfu saw a regular pattern of dark circles on flat ground** (a screenshot of fields and houses): the shrunken
  opaque cores left gaps between them, so only the semi-transparent feathered splats covered the gaps (the basemap shows
  through as a pale haze) and each core showed as a dot. Flat ground is where splats sit on a grid.
- Fix: the cores always cover the surface. The core is now the full extent (`coreScale` 1, as the flat look draws it, with the
  `?extent=` that covers gaps), and only the feathered splat is larger (1.8, falloff 6.5, a Gaussian over 3.6 sigma across).
  The same camera that showed the dots (zoom 17.67, bearing -30, pitch 60, lower-left ground below the bridge) shows none; a
  close forest view (zoom 19.4) and a mountain-side view (zoom 18.3) show none either. Not checked: hfu's exact view of the
  fields and houses (its coordinates were not given, and a search for it in the nine meshes did not find it).
- `?shade=<0..1>` scales the fixed Lambert shading (uniform `u_shade`, in all three vertex shaders): at 0 the colors are drawn as
  stored, lighter and closer to a photograph (the forest greener), as 3D Gaussian splatting does (it has no shading).
- Cost not measured (two draw calls per tile instead of one).
- Not done: a sorted, depth-correct blend (true splat compositing), which would need sorting per frame.

### Decision
Open: hfu to judge by eye (`?fixture=kawazu-stars&look=soft`, with `&shade=0`).

## E019: a button to take vegetation away; what bare ground looks like

### Question
hfu asked for a button that removes vegetation, to see what the ground looks like in the soft look (E018).

### Method
1. A guess from the splats alone (`demo/src/vegetation.ts`, a "hide vegetation (guess)" checkbox, `?hideveg=1`): the tile is cut
   into cells of 4 m; the ground of a cell is the lowest splat in it and its eight neighbours; a splat is vegetation when it is
   more than 2 m above that and round (largest scale below 1.5 times the smallest, as the shader's disc rule). Computed when a
   tile loads, one flag byte per splat, uploaded as an instanced attribute (`a_veg`), skipped in the vertex shader
   (`u_hide_veg`). Works with versions 5 and 6.
2. The real classification: the tileset builder already filters by LAS class. Mesh 08OF4060 built with `@c2` on both the MMS and
   the airborne file (class 2 is ground in both): `kawazu-ground`, version 6, same recipe.

### Measurements
- The guess flags 11.0 % of the z17 splats of the nine-mesh archive (10.8 % at z16). Without the shape test it would flag
  98.8 %: **the height test does not work on this terrain**: the lowest splat of a 12 m window on a 45 degree slope is 10 m below
  the others, so nearly everything is "above ground". Heights 1, 3 m and cells of 8 m change the share by 0.2 points: the shape
  test decides. Time: about 0.2 s per 1.2 million splats in Node.
- Bare ground (`@c2`): 52,570 z17 splats (7.5 % of 702,139), 806,679 bytes for the mesh against 13.1 MB.
- Seen in the browser (soft look, no shading, zoom 17.67, pitch 60): with the guess on, the forest loses its speckle but the
  canopy surface stays: it is round blobs that go, not the canopy. With `kawazu-ground` the trees are gone: the slopes, the
  road bed, the bridge piers and the stream bed show as bare earth, with white gaps where the ground splats are too sparse to
  cover (laser returns on the ground under dense canopy are few).

### Observations
- The splats alone do not tell vegetation from ground here; the classification of the point cloud does. The checkbox is kept as
  an honest, weak guess; for ground use the class.
- A ground-only archive of the whole 1.08 km2 would be about 7 to 10 MB (the mesh is 0.8 MB), small enough to host beside the
  full one. Not built.
- A real button needs the class in the tiles (a class code per splat: the alpha byte of version 5 is free for it; version 6
  has one opacity per block and no spare bits). It would serve the vivid-color and the false-color ideas as well (color by
  class). Not done.

### Decision
Open. The checkbox and the guess stay in the branch as an experiment; the next step, if hfu wants it, is the class per splat.

## E020: what would a class per splat cost in the tiles? (analysis)

### Question
A class for every splat (ground, vegetation, ...) would give a real "hide vegetation" button (E019), vivid colors by class and
false-color classification. How much of the size work (E016) would it cost?

### Method
No format change. The class goes through the existing pipeline in the opacity byte of version 5 (analysis only, behind
`DORAYAKI_CLASS_ALPHA=1`): the voxel accumulator takes optional class slots (point counts by class per voxel), the adaptive merge
sums them exactly, and a splat's opacity byte becomes `slot * 32 + round(share * 31)`: its dominant class and the share of its
points in it (purity). Slots: LAS class 0 to 5; 6 = class 1 on a pulse with several returns (the airborne files have only
classes 1 and 2, so canopy is told by multiple returns); 7 = other. Built with the Kawazu recipe: meshes 08OF4060 (MMS and
airborne), 08OF4062 and 08OF4050 (the latter two airborne; 4050 also has MMS). The tile sizes equal those without classes (13,127,264
bytes for 4060). `npm run measure:class -- <zoom> <dir>...` reads the tiles and reports the class mix, purity, entropies and coded
sizes. The price of freeing bits inside the 96-bit record comes from `npm run measure:precision` (software renderer, E012).

### Measurements
Class mix at z17 (2,127,206 splats): ground (2) 8.5 %; vegetation (3 to 5 from MMS 11.3 %, and 75.1 % unclassified airborne points
with several returns) 86.4 %; other 5.1 %. At z16 (257,565 splats): ground 13.5 %, vegetation 82.4 %; at z15 (34,545): 15.3 %, 82.6 %.
Purity (share of a splat's points in its dominant class): at least 0.9 for 76.9 % of the z17 splats, 63.0 % at z16, 47.4 % at z15
(merged splats mix classes).

Bits per splat to store the class (z17; z16 and z15 are within 0.1 of these except where noted):
| form | bits per splat |
| --- | ---: |
| ideal, 8 slots, no context (zero-order entropy) | 1.15 (z16 1.53, z15 1.84) |
| ideal, 8 slots, given the previous splat's class (raster order) | 0.82 (0.89, 1.12) |
| ideal, 3 groups (ground, vegetation, other), given the previous | 0.62 (0.58, 0.59) |
| ideal, ground or not, given the previous | 0.37 (0.38, 0.46) |
| 1 byte per splat, gzip per tile | 0.99 (1.04, 1.34) |
| 2 bits per splat (3 groups), gzip per tile | 0.71 (0.67, 0.72) |
| run lengths (varint), gzip per tile | 0.77 |
| 1 bit per splat (ground or not), gzip per tile | 0.39 (0.42, 0.56) |
| 2 bits packed, not compressed | 2 |
| 1 byte, not compressed | 8 |

Cost for the nine-mesh archive (6,935,498 splats; 83,230,962 bytes as version 6):
| way of storing the class | extra bytes | share of the archive |
| --- | ---: | ---: |
| nothing extra: take it from the version 5 opacity byte (keeps 16-byte records) | 0, but version 5 is 33 % larger than 6 | +33 % against version 6 |
| 1 byte per splat next to the 12-byte records | 6.94 MB | +8.3 % |
| 2 bits per splat packed | 1.73 MB | +2.1 % |
| fine class, byte plane, gzip per tile | 0.86 MB | +1.0 % |
| 3 groups, 2-bit plane, gzip per tile | 0.61 MB | +0.74 % |
| ground or not, 1-bit plane, gzip per tile | 0.34 MB | +0.41 % |
| 3 groups, ideal with context | 0.53 MB | +0.64 % |
| class bits inside the 96-bit record (no extra bytes) | 0 | 0; color error 1.59 -> 1.76 for 2 bits (position 12 bits), 1.82 for 3 bits (position 12 bits and height 4 cm), 1.93 (rotation 4 bits), 2.03 (color 5 bits); PSNR 40.0 -> 38.3 to 39.1 dB; holes 0.07 -> 0.07 to 0.10 % |

### Observations
- A class plane compresses very well because classes come in runs along the raster order (the previous splat's class cuts the
  entropy by about 30 %): about 0.4 to 1.0 bit per splat, 0.4 to 1.0 % of the archive. The expensive ways are the uncompressed
  ones (2 % for two bits, 8 % for a byte).
- Inside the record the class is free in bytes but costs picture quality: two bits cost 0.17 of 255 (11 % more color error),
  three bits 0.23 to 0.44, and the record is then fixed to 3 or 4 classes.
- The class plane has to be a separate unit to be cheap: the browser decodes gzip natively (`DecompressionStream`), so a gzip-ed plane
  inside the tile (a second MLT frame) is possible even though stars' Martin cannot read gzip tiles. A separate sidecar archive
  would cost the plain tiles nothing.
- How good the class is limits what a button can do: 75 % of the airborne splats are "several returns", which is vegetation but
  also the edges of structures; MMS classes 3 to 5 are a different (finer) vegetation scale from the airborne rule; only 5 % are
  "other", so bridges and buildings are not separated; at z15 only 47 % of the splats are 90 % pure. These matter more than the bytes.
- In the ground class the data is thin (8.5 % of the z17 splats, 7.5 % of the mesh's splats for `@c2`): the bare-ground picture
  has gaps under dense canopy (E019).

### Decision
Not a format change yet. The analysis says that the size penalty is small (about 0.4 to 1 % of the archive) if the class is a
gzip-ed plane beside the 12-byte records, and 2 to 8 % if it is stored plainly. The open design question is where the plane lives (a
second frame in the tile, or a sidecar archive) and what classes the build can really provide.

## E021: the class plane (design and first slice)

### Question
E020 found that a class per splat is cheap if it is a compressed plane beside the records. Where does the plane live, what is in it, and
does it make a real "hide vegetation" button and a false-color view possible?

### Decisions (documents/format.md)
- **A second frame in the same tile** (experimental tag 0xD1), not a sidecar archive: one request, the plane cannot get out of step with
  the block, nothing more to host (hfu wants few Kawazu archives on stars), and a reader that does not know it skips it. The cost
  is that every client downloads it (about 1 % of the archive).
- **Class codes are the ASPRS LAS codes** (the palette hfu named: "the standard colors of LAS point classes"), plus codes from 64 up
  for a build's own rules: 64 = vegetation inferred from several returns (the airborne files have no vegetation class).
- **One byte per splat, gzip-ed** (E020: 0.99 bit per splat at z17 against 0.71 for a 2-bit plane): simpler, any of 128 codes (codes 128 to 255 are reserved after the review), 0.25 %
  of the archive more than the tightest form. Purity is not stored.
- **Inflate on demand** in the browser (`DecompressionStream`), and the class is an instanced byte attribute on the GPU.
- The block does not change (versions 5 and 6 both work); the plane's count must equal the block's, else it is ignored.

### Built
`src/class-plane.ts` (encode, header validation, decode with an injected inflate), `extractClassPlanes` / `wrapClassPlane` in
`src/mlt-frame.ts`, 18 class slots in the voxel accumulator, `DORAYAKI_CLASS_PLANE=1` in `build:tileset`, planes joined in
`merge:tilesets`, and in the demo: a "hide vegetation" checkbox and `?hide=` codes, a "color: by class" select with a legend, a
vivid palette (`demo/src/class-palette.ts`); the GPU skips hidden classes with a 128-bit mask and colors from a 32-slot palette.
Tests (`test/class-plane.test.ts`): round trip with and without gzip, zero and one splat, short header, bad magic, version,
compression, length mismatches (both ways, and a gzip plane whose inflated size is not the count), the plane found in either order beside
an unknown frame, a tile without a plane, a truncated frame.

### Measurements
- Mesh 08OF4060 (MMS and airborne, version 6, 802,958 splats): 9,962,817 bytes with the plane against 9,846,006 without: **+116,811
  bytes, +1.19 %** (1.16 bits per splat; E020 had predicted 0.4 to 1 % from the airborne-heavy 3-mesh mix, and this mesh has the finer MMS
  vegetation classes).
- At zoom 17.67 in the browser (four z17 tiles, 682,792 splats): the legend of the classes in view (shares of splats): canopy 62.9 %, high
  vegetation 14.5 %, medium 8.6 %, ground 7.9 %, unclassified 4.9 %, low 1.2 %. With "color by class" (zoom 15.96, one z15 tile): high
  vegetation 35.4 %, canopy 32.0 %, medium 15.7 %, ground 11.2 %, low 3.6 %, unclassified 2.2 %.

### Observations
- Color by class works as a false-color view: ground orange, canopy teal, greens for the vegetation classes; the road shows as a
  lime ribbon (class 3) and the loop bridge area stands out from the forest.
- Hiding vegetation by the real class removes the forest and the **loop bridge with its road**: the bridge is classed as vegetation
  (MMS classes 3 to 5 on the road's surroundings, and the airborne several-returns rule on the structure's edges), and the road's white
  ribbon in the picture is the basemap showing through. The class quality limits the button, as E020 warned: the data has no
  building or bridge class.
- Inflating the planes of four z17 tiles and one z16 set (785,133 splats) took 305 ms in the browser, about 0.39 s per million splats, measured after the review fixes; a plane does not change what is drawn until it is used.

### Decision
Keep as a first slice behind the flags and the controls. Open: how to get a better class for the airborne data (E020), whether the
plane is built for the whole area and hosted, and the vivid-color idea (correcting colors by class).

### E021 follow-up: the whole area with class planes (2026-11-17)

Nine meshes, version 6, `DORAYAKI_CLASS_PLANE=1` (after the review fixes): 84,036,082 bytes against 83,230,961 without planes (+805,121 bytes, +0.97 %);
all 46 tiles have one plane with the block's count; the planes are 804,972 bytes (0.93 bits per splat; E020 predicted 0.4 to 1 % of the archive from three
meshes); the archive reads back byte-identical. Classes of the 6,935,498 splats: 64 (several returns) 78.6 %, ground 8.4 %, unclassified 6.0 %, high
vegetation 3.7 %, medium 2.9 %, low 0.5 %. Not hosted: see documents/datasets.md.

## E022: a tile-aligned parallel build (study)

### Question
Can the build be partitioned by output tile so that it runs in parallel without seams, and what does it cost? (hfu asked for a study of a
parallel build at tile boundaries.) Design: documents/build.md.

### Method
Reading the build (`scripts/build-tileset.ts`, `src/pointcloud/pyramid.ts`, `src/gaussian/to-surfels.ts` `placeGaussians`); the cost per mesh from
the manifests of the nine class-plane builds; `npm run measure:frame` (two neighbouring meshes, the real `placeGaussians`); and
`npm run prototype:tile-scatter` (scatter of one LAS file into z17 tile frames, accuracy against the exact conversion, one tile accumulated and merged).

### Measurements
- **A defect found in the present build: the same ground point is placed differently by neighbouring meshes.** The local frame of a mesh is
  east/north metres around its centre, which ignores the meridian convergence (grid north is 0.2496 degrees from true north at Kawazu). Mesh
  08OF4061 against 08OF4060 (400 m east): -0.408 m east, **-1.765 m north**. Mesh 08OF4050 against 08OF4060 (300 m north): +1.311 m east,
  **+1.056 m north**. Against the exact conversion, 4,000 points of 08OF4062: present frame 0.633 m mean, 1.624 m worst.
- The voxel size differs between rows of meshes: 0.490393, 0.490406, 0.490420 m at z17 (and 0.980799 / 0.980853 at z16, 1.961652 at z15: not
  exactly 2 and 4 times).
- Cost per mesh (nine meshes, 476 million points, 6 min 40 s in all; accumulate / total seconds, rss in GB): 08OF4050 15.8 / 46.9, 0.72; 4051 6.9 / 38.3,
  0.96; 4052 9.0 / 47.6, 0.72; 4060 33.1 / 60.5, 0.53; 4061 6.1 / 30.8, 0.62; 4062 8.1 / 46.6, 0.78; 4070 6.7 / 33.7, 0.75; 4071 16.8 / 46.2, 0.76; 4072 8.4 / 41.2,
  1.53. Accumulating the points is 111 s of 392 s (28 %); merge, placement and encoding 281 s (72 %), 25 to 39 s per mesh whatever the number of points.
- Tile-frame projection (affine from three exact conversions, anchored near the tile centre; tile chosen by a coarse frame on a 1 km grid then confirmed):
  mean error 0.77 mm, worst 2.17 mm over 4,000 sampled points of 18,206,201; 141 points were still outside their tile after three steps (0.0008 %).
- Scatter of that file: 7.3 s, 2.5 million points per second; 6 z17 tiles; the densest holds 8,131,001 points.
- Stage 2 on the first 3 million points of the densest tile (cell 49.04 cm): 1,056,986 voxels, accumulate 1.1 s, adaptive merge 3.3 s, 115,458 Gaussians,
  memory 0.35 -> 1.07 GB.

### Observations
- In a tile-aligned grid no adaptive merge group crosses a tile edge (512 cells per tile side, groups of 8), so a z17 tile's three zooms depend on its own points
  only: no halo and no seam. The z16 and z15 pieces join by position.
- The present build's cost is dominated by merge and encoding, which divide across tiles; the scatter pass costs about what the accumulation costs now.
- Estimated total CPU time stays about 100 hours per 1,000 km2; wall time divides by the cores.
- Not measured: a whole tile (only 3 of 8.1 million points), the gather, scatter disk size at scale, the effect on the DEM shift and on the demo's terrain lift.

### Decision
Study only. Recommended: build a `TileFrame` module and the tile-local build first (steps 1 and 2 in the design), because they also fix the 1.8 m jogs;
the orchestrator and the streaming archive writer come after. hfu to decide whether to go ahead.

### E022 follow-up: the TileFramer module (2026-11-17)

`src/geodesy/tile-frame.ts` (`TileFramer`, `fitAffine`, `planePointOfTileUnits`, `exactTileUnits`) with `test/tile-frame.test.ts` (nine tests; 237 in all):
the frame of a tile depends only on the tile (deterministic Newton start), a coarse 1 km frame chooses the tile, the tile's frame confirms it, a point
outside after three steps is clamped. Tests: the affine fit within 3 mm over 200 m; the tile centre found to better than a micrometre; 3,000 random points
around Kawazu within 5 mm of the exact conversion and in the tile the exact conversion gives (at most 3 disagreeing, all within 1 cm of an edge); the frames
of two tiles on either side of an edge within 5 mm; edge points assigned to exactly one tile and the same in any order of the points; a frame that never
accepts a point leads to a clamp, not a loss; z15 within 5 cm of z17 (its tile is 1 km wide); a zone XII point at the zone origin; the present flat frame
more than 0.5 m off over a mesh against under 5 mm for the tile frame; unknown zones and silly zooms refused.
`prototype:tile-scatter` now uses the module. Airborne 08OF4062 (18,206,201 points): 7.5 s, 2.43 million points per second; error 0.61 mm mean and 1.69 mm worst
over 4,000 exact checks (the flat frame: 0.633 m and 1.624 m); 69 points clamped (0.0004 %). First 20 million points of the MMS file 08OF4060: 6.0 s, 3.32 million
points per second, 3 z17 tiles, 57 points clamped.

### E022 step 2: the tile-local build function (2026-11-19)

`buildTilePieces` (`src/pointcloud/tile-build.ts`, `test/tile-build.test.ts`): the points of one z17 tile in the tile's frame (metres east and south of its
corner, height) in; the splats of that tile at z17 and its pieces of z16 and z15 out, in tile units of the target tiles. The voxel grid is the tile's
(width / 512; z16 and z15 cells exactly 2 and 4 times larger), the merge rule and the sparse scaling are those of `build-tileset.ts`. No file access, so it
can run in a worker. `splatOfGaussian` was lifted out of `placeGaussians` (same output). Tests: tiles and ranges of the pieces, two heights at one x/y both
kept, order of the points irrelevant, empty and one-point tiles, a class slot carried by `opacityOf`, bad arguments refused.

`npm run compare:tile-build -- <file.las> <zone> [x y]` runs it against the present build on the same points of one tile (the present path: a flat frame around
the file's centre; its Gaussians are carried back to plane coordinates and into the tile frame by `TileFramer`, which undoes the rotation). Airborne 08OF4062,
densest tile 17/116125/52009 (8,131,011 points), Kawazu recipe (thickness 0.2, color 0.2, 3 levels, sparse 24 x 10 per zoom):

| zoom | cell | new splats | present | new / present | distance to the nearest splat of the other build, median / p90 | mean color difference of nearest pairs (of 255) |
| --- | --- | --- | --- | --- | --- | --- |
| 17 | 49 cm | 323,031 | 323,389 | 0.999 | 35 / 72 cm | 7.8 |
| 16 | 98 cm | 27,403 | 27,474 | 0.997 | 100 / 179 cm | 4.8 |
| 15 | 196 cm | 2,929 | 3,033 | 0.966 | 132 / 385 cm | 3.0 (40 splats without a neighbor within 4 m) |

Mean colors per zoom agree to 0.1 of 255. Time (three zooms, one tile, one process): new 13.6 to 17.1 s, present 31.5 to 59.3 s on the same points (the present
path accumulates in a hash keyed by the flat frame; the two runs were on a machine that was also doing other work, so read the ratio as rough); memory 0.4 GB in
the process (the points are held as arrays).

Reading: the counts agree to within 0.3 % at z17 and z16 and 3.4 % at z15 (the sparse threshold of 2,400 points is sharp on a few cells), the colors agree, and
the distances are of the order of the cell size, which is what a different grid phase gives; no sign of a systematic shift or loss. What it does not show: that the
pieces look the same on screen (the E012 renderer comparison is not done), and the seam between tiles (the next step builds adjacent tiles). The same comparison
was run with no class slots; the class plane through this path is only tested on a synthetic case.

### E022 step 3: scatter, tile jobs, gather (2026-11-20 to 21)

`scripts/build-tiled.ts` (`npm run build:tiled`): the Kawazu recipe by tile. Scatter (one job per LAS file): each point through `TileFramer` into the shard file of its z17
tile, 16-byte records (`src/pointcloud/tile-shard.ts`); tile jobs (one per z17 tile, biggest first): shards in file order -> `buildTilePieces` -> the final z17 tile
(with class plane) and z16 / z15 pieces as JSON; gather: pieces joined by source tile order into the z16 and z15 tiles; archive in memory (the streaming writer is
step 4). Child processes of the same script, N at a time; finished files and tiles leave markers, so an interrupted run resumes (it did: the machine restarted in the middle
of the first full run, with scatter done and 5 of 30 tile jobs; the rerun finished the other 25). Run on the nine Kawazu meshes (13 LAS files, 476,004,940 points, version 6 blocks with class planes):

| | tiled build | present archive (cls6) |
| --- | --- | --- |
| tiles (z17 / z16 / z15) | 46 (30 / 12 / 4) | 46 (30 / 12 / 4) |
| splats z17 / z16 / z15 | 6,174,468 / 678,444 / 82,526 | 6,172,195 / 678,826 / 84,477 |
| PMTiles | 83,887,706 B | 84,036,082 B (-0.18 %) |

Shards 7,616,079,040 B (16 bytes per point); scatter 252 s of CPU in all (13 jobs, on a loaded machine); tile jobs peak 1.6 GB.

Tile stage, wall time, 30 tile jobs, same shards (8 GB machine, 8 cores, other applications running and swap already in use at idle):

| workers | seconds |
| --- | --- |
| 1 | 288 |
| 2 | 413 |
| 4 | 650 |
| 8 | 1,359 |

**More workers made it slower** on this machine: memory, not CPU, is the limit (up to 1.6 GB per job, 8 GB of RAM shared with other applications, 3.4 GB of swap in use). The result
is not a measure of the design's scaling; it needs a machine where N jobs fit in memory. What it does show: the output is **byte-identical for 1, 2, 4 and 8 workers** (all tile files; only the
metadata of the archive names the worker count), so the build does not depend on scheduling.

A bug found on the way: float32 shards round a value just under the tile width up to the width, which put a point in cell 512 and a splat at x = 1.0000000014 (the encoder refused it; 5
tiles of the northern row). Fixed by clamping to 0.1 mm inside the tile in scatter and again on reading (`a4b5107`); the 25 tiles finished before the fix were not rebuilt (the clamp changes only
points at the edge, and an affected tile would have failed to encode).

Seams: six cameras (four on mesh boundaries) compared by `measure:quality` between the present archive and the tiled one at z17: holes and extra 0.05 to 2.8 % of the pixels at full resolution, 0 to 0.7 % at 4 x 4 blocks;
mean absolute difference 3 to 10 of 255. The images look alike; a jog at a mesh boundary is not visible in forest, so this does **not yet show that the seam jogs are gone**; a view across a building or road on a boundary is the
test still to be made. Also not done: a run on an idle machine with enough memory, the streaming archive writer (step 4), re-measuring the DEM shift and the terrain lift on the new archive.

Seam measurement (2026-11-21; `npm run measure:seam -- <tileset dir>...`, `scripts/measure-seam.ts`): the z17 splats within 14 m of the four interior mesh edges of the 3 x 3 grid (E 40,400 and 40,800; N -133,800 and -134,100),
counted by distance from the edge (1 m bins) relative to the level 8 to 14 m away, and an overlap index (other splats within 0.25 m). Present archive (cls6): the two bins next to the edge hold 0.871 and
0.876 of the far density (the other bins within 0.94 to 1.02: a dip of about 12 % exactly at the seam, where a mesh-cut voxel is fitted from the points of one side only); the overlap index is 0.109 in the strip against 0.095 far.
Tiled archive: 0.990 and 0.983 in those bins (all bins 0.96 to 1.03), overlap 0.103 against 0.096. The seam that the mesh-by-mesh build leaves in the splat density is gone in the tiled build.
What this does not measure: the lateral jog itself (up to 1.8 m between neighbouring meshes, E022), only its signature in the density; a feature crossing a boundary (a building edge) compared directly is still not done.

### E022 step 4: the streaming archive writer, and the build at Sasebo scale (2026-11-23 to 25)
`src/pmtiles-file.ts` writes the PMTiles archive from the tile files one at a time (byte-identical to the in-memory writer, 6 tests), and `build:tiled` uses it.
Used at Sasebo (Open Nagasaki airborne laser, about 10 points/m2): 2 sheets 47 s, 8 sheets 104 s, 23 sheets 340 s, 32 sheets (201 million points) about 8 to 10 minutes, 3 workers,
one process at most about 1.2 GB. The first 32-sheet build ran out of disk: the z16/z15 pieces were JSON text (4.7 GB at 23 sheets); they are gzipped float64 now (the tiles of a
two-sheet build byte-identical), about a third of the size. Details: documents/datasets.md.

## E023: the merge recipe at 10 points/m2, and smaller lower zooms (2026-11-24)

### Question
The merge recipe was tuned on Kawazu (121 to 440 points/m2). Does a stricter one pay at Sasebo's 10 points/m2? And can the z15/z16 tiles be made smaller?

### Method
One sheet (`01JE3513`, 5.4 million points) built with `build:tiled` in five recipes and four lower-zoom variants; `measure:quality` against the unmerged build; the demo.

### Measurements
- Recipes (z17 splats, PMTiles): unmerged 4.88 M, 91.0 MB; hosted (levels 3, thickness 0.2, color 0.2) 1.75 M, 43.1 MB; thickness 0.05 / color 0.1 2.88 M, 62.4 MB (and three between).
- `measure:quality` did not separate the recipes (mean absolute difference 8.0 to 9.4, 13.9 to 14.7 and 21.1 to 22.6 in three views, order inconsistent).
- Lower zooms (new `DORAYAKI_ZOOM_CELL_SCALE`, `_THICKNESS_SCALE`, `_COLOR_SCALE`): a cell twice as large below z17 gave z15 26 % and z16 41 % of the tile bytes; stronger merging alone 57 % / 69 %;
  the sparse rule 73 % / 85 %; all three 20 % / 35 %.

### Observations
- In the demo the hosted recipe is smooth but flat (roofs, bare ground and cars melt into patches); thickness 0.05 keeps detail at 1.45 times the bytes. The software renderer does not see the difference.
- Only a coarser cell removes cells; merging joins them, so it cannot reach a quarter.

### Decision
Keep the hosted recipe at z17 (hfu: build wide first, then make it finer). Shrink the lower zooms: carried on in E024.

## E024: lower zooms at about a quarter, z14 and z13, and a view budget that covers the screen (2026-11-25)

### Question
hfu: a z15 or z16 tile should be about a quarter of its size, with z14 and z13 added for wider areas; a wide or tilted view must load the whole screen within 40 MB and 4 million splats.
"Size is the criterion, not the look."

### Method
`DORAYAKI_LOWER_ZOOMS=16,15,14,13` and a size target per lower-zoom tile (`DORAYAKI_ZOOM_TARGET_SPLATS`: a piece over its area's share is merged harder in steps,
thickness x s and color x sqrt(s), s = 1 to 64); compounding scales per zoom were tried first. In the viewer, `selectBudgetedTiles` (`?mixed=1`): the coarsest tiles that touch the view,
then the nearest refined first while the budget holds. Eight sheets, then 32.

### Measurements
- Eight sheets, cell scale 2 and targets 16:100000, 15:160000, 14:160000, 13:160000: z16 mean 0.55 MB, max 1.06 MB (24 %, 14 % of the hosted); z15 0.62 / 1.45 MB (22 %, 16 %).
  Compounding thickness x4 per zoom left z15 at 2 %; a target of 50,000 splats per tile held its cap but left the means at 6 % and 11 %.
- 32 sheets: PMTiles 1,234,118,714 B -> 713,970,031 B; z15 mean 5.48 -> 0.90 MB, z16 4.25 -> 0.61 MB; z14 0.54 MB, z13 0.30 MB.
- Viewer: a tilted view at zoom 16.3 filled to the far edge with 29 MB; the whole area at zoom 13.8 took 6.0 MB (63 MB before at zoom 15.2).

### Observations
- The cap acts as a maximum, so a target set at the wanted mean undershoots it; caps near a quarter of the old maximum gave means near a quarter.
- A bug found on 2026-11-26: `selectBudgetedTiles` kept a coarse tile whole when a child was missing, so near the data's edge the large z13/z14 tiles never refined. It now refines
  into the children that exist (in a pyramid built from the finest tiles a missing child has no points).

### Decision
Hosted on stars on 2026-11-25 (`?v=20261125b`); `?mixed=1` with the budget is Sasebo's default. z17 (86 % of the archive) is unchanged.

## E025: a smaller z17 for the prefecture (2026-11-27)

### Question
z17 is 90 % of the 168-sheet trial (4.59 GB; 1,847 z17 tiles, mean 2.23 MB, max 8.48 MB). At that rate the whole of Open Nagasaki (7,485 sheets, 1.6 TB of zips) would be about
330 GB. Which knob makes z17 smaller, at what build time?

### Method
Two new knobs in `build:tiled`: `DORAYAKI_Z17_CELL_SCALE` (the voxel edge at z17 itself, 2 = about 1 m instead of 0.5 m) and a z17 entry in `DORAYAKI_ZOOM_TARGET_SPLATS`
(`17:100000`: a z17 tile over the cap is merged harder in steps, as the lower zooms in E024). Four sheets of different size and character (`01JE2643` largest, `01JE3513` central
Sasebo, `01JE2421` median, `01JE5513` smallest), hosted recipe otherwise, z16 only below z17, three workers. Same view in the demo.

### Measurements (z17 only, 57 tiles; build time for the four sheets)

| variant | z17 total | mean | max | share of base | build |
| --- | ---: | ---: | ---: | ---: | ---: |
| base (hosted recipe) | 107.0 MB | 1.88 MB | 6.49 MB | 100 % | 68 s |
| cell 1 m | 73.9 MB | 1.30 MB | 4.55 MB | 69 % | 44 s |
| cap 175,000 | 54.5 MB | 0.96 MB | 1.99 MB | 51 % | 105 s |
| cap 100,000 | 38.7 MB | 0.68 MB | 1.19 MB | 36 % | 129 s |
| cap 60,000 | 24.8 MB | 0.44 MB | 0.72 MB | 23 % | 197 s |
| cell 1 m + cap 100,000 | 35.7 MB | 0.63 MB | 1.19 MB | 33 % | 51 s |

### Observations
- A coarser cell alone gives 69 %, not a quarter: much of z17 is already merged, and vertical and layered surfaces do not shrink with the horizontal cell.
- The cap reaches any size but costs build time (every step re-merges the tile). With the 1 m cell first, the same cap gives a little less than the cap alone at 40 % of its time.
- In the demo, cap 60,000 turns houses into blotches at zoom 17.6; cell 1 m + cap 100,000 keeps the town readable but merges the forest into large patches. Views were not pinned
  exactly (terrain moved the camera between loads), so this is a first look, not a comparison.

### Decision
hfu chose cell 1 m + cap 100,000 on 2026-11-28; `produce:opennagasaki` uses it (D21). It gives a third of the z17 bytes; the prefecture at roughly 120 GB instead of 330 GB, by arithmetic from the 168-sheet trial.

## E026: an error ceiling under the z17 size cap (2026-11-28)

### Question
D21 caps a z17 tile at 100,000 splats; a tile over the cap is re-merged with the merge thickness and color tolerance multiplied by s = 2, 4, ... 64 until it fits. With the
production thickness of 0.2 m and color tolerance of 0.2, s = 64 allows patches 12.8 m thick and any color, which may be why forest merged into large patches (E025).
The merge rule is already an error bound, as in a TIN; the cap undoes it where the data is dense. How far may the cap loosen it, and what does a ceiling cost in tile size?

### Method
`DORAYAKI_MERGE_MAX_SCALE` (`maxMergeScale` in `buildTilePieces`): the largest step the cap may take; a piece still over its share keeps that step's splats and is marked
`overTarget` in the tile's stats. The four sheets of E025, the D21 recipe, z16 only below z17, two workers at low priority beside the 01JE production. Variants: no cap,
ceiling 64 (D21 as it is), 16, 8, 4. Judged first by D22: the heaviest tile and what the viewer's budget (D15) can draw; then total size, the merge steps taken, build time,
and E012 picture differences against the no-cap build. Separately, the per-tile merge steps of the whole 01JE build are kept (`runs/nagasaki-01je.done/`) to see where in
the area the cap loosens the rule most.

### Measurements (four sheets; z17 57 tiles, z16 22 tiles)

| variant | z17 total | z17 max | z17 steps taken (tiles) | z16 total | z16 max | z16 steps taken (pieces) | over the cap | build |
| --- | ---: | ---: | --- | ---: | ---: | --- | ---: | ---: |
| no z17 cap | 73.9 MB | 4.55 MB | none | 9.5 MB | 0.87 MB | 1: 28, 2: 2, 4: 8, 8: 19 | 0 | 54 s |
| ceiling 64 (D21 as it is) | 35.7 MB | 1.19 MB | 1: 35, 2: 7, 4: 14, 8: 1 | 9.5 MB | 0.87 MB | 1: 28, 2: 2, 4: 8, 8: 19 | 0 | 63 s |
| ceiling 16 | 35.7 MB | 1.19 MB | same | 9.5 MB | 0.87 MB | same | 0 | 62 s |
| ceiling 8 | 35.7 MB | 1.19 MB | same | 9.5 MB | 0.87 MB | same | 0 | 64 s |
| ceiling 4 | 36.7 MB | 1.20 MB | 1: 35, 2: 7, 4: 15 | 17.6 MB | 2.48 MB | 1: 28, 2: 2, 4: 27 | z17 1, z16 19 | 68 s |

Pictures at z16 (E012, software renderer, the four z16 tiles where the cap took step 8, straight down and at pitch 55): ceiling 64 against ceiling 4, mean absolute
color difference 1.8 to 3.9 of 255 per pixel, PSNR 27 to 30 dB, holes 0.6 to 1.2 % (block 1); at 4 x 4 blocks 1.2 to 3.0 and 31 to 35 dB.

### Observations
- No tile took a step above 8 (thickness 1.6 m, color tolerance 0.57): the feared 12.8 m and any color never happened on these sheets, so ceilings of 8 and above change nothing.
- At z17 the cap is mild: 35 of 57 tiles keep the base rule, 14 take step 4, one step 8. A ceiling of 4 costs 1 MB (one tile goes 138 splats over).
- The loosening is at z16: 19 of 22 tiles' pieces needed step 8. A ceiling of 4 nearly doubles z16 (9.5 to 17.6 MB) and makes its heaviest tile 2.9 times heavier, which
  works against D22 (the lower zooms are what a wide view draws), for a picture difference of a few levels of 255.
- Four sheets only; the steps of the whole 01JE build are being kept to check this on about 9,000 tiles.

### Decision
No ceiling for now: D21 stays as it is. `DORAYAKI_MERGE_MAX_SCALE` stays as a measuring knob (default unchanged) and the tile stats now say when a piece is over its share.
To be revisited with the 01JE steps; the next lever on size is hfu's pruning by screen size, not a tighter error.

## E027: dropping splats that are too small for their zoom (2026-11-28)

### Question
hfu: splats whose long axis is too short could be dropped to save size, at least below the maximum zoom (zooming in makes it hard at z17). How small are the splats
on screen, by zoom, and what does dropping the small ones cost?

### Method
The four sheets of E025, the D21 recipe with all lower zooms (z17 35.7 MB, z16 9.5, z15 3.8, z14 1.0, z13 0.2). A splat's long axis is its 2-sigma diameter along
the largest scale (4 x that standard deviation); a pixel is the tile width / 512 at the tile's own zoom (the viewer shows a tile from its zoom to one zoom deeper).
First a copy of the tiles with the small splats removed (decoded, filtered, encoded again), compared with E012 against the full tiles at four views per zoom
(z16.5, z15.5, z14.5; straight down and at pitch 60); then `DORAYAKI_MIN_LONG_AXIS_PX` in `buildTilePieces`, built from the points.

### Measurements

| zoom | splats | long axis in px, p10 / p50 / p90 | under 1 px | under 2 px | under 4 px |
| --- | ---: | --- | ---: | ---: | ---: |
| 17 | 2,976,554 | 2.05 / 2.58 / 5.80 | 0.4 % | 4.2 % | 68.3 % |
| 16 | 788,508 | 2.05 / 2.58 / 5.79 | 0.8 % | 8.6 % | 73.7 % |
| 15 | 313,823 | 1.83 / 2.58 / 3.65 | 2.5 % | 11.8 % | 90.8 % |
| 14 | 79,361 | 1.63 / 2.30 / 2.90 | 3.8 % | 13.4 % | 95.3 % |
| 13 | 18,685 | 1.45 / 2.30 / 2.90 | 6.1 % | 17.2 % | 98.3 % |

The drawn area of the splats under 2 px is 0.4 to 3.7 % of the zoom's.

| dropped (z16 to z13 only) | fewer splats by zoom | z16 + z15 + z14 + z13 | holes | mean color difference | PSNR |
| --- | --- | ---: | ---: | ---: | ---: |
| under 2 px | 8.6 / 11.8 / 13.4 / 17.2 % | 14.4 -> 13.0 MB (-9.7 %) | 0.16 to 0.98 % | 0.10 to 0.92 of 255 | 31 to 42 dB |
| under 3 px | 66 / 83 / 91 / 96 % | | 12 to 54 % | 1.0 to 11 | 20 to 32 dB |

Built from the points with `DORAYAKI_MIN_LONG_AXIS_PX=16:2,15:2,14:2,13:2`: z16 712,488 splats (8.6 MB), z15 272,925 (3.3 MB), z14 67,788 (0.8 MB), z13 15,236
(0.2 MB), as the copy predicted; build time 67 s against about 60 s.

### Observations
- Almost nothing is under one pixel: the smallest splat is a single voxel, which the cell sizes make about 2 pixels at every zoom. Dropping what is under the
  pixel would gain nothing; dropping what is under the voxel gains 9 to 17 % of the lower zooms.
- Between 2 and 3 pixels is a cliff: at 3 the single voxels go, and the surfaces open.
- z17 is 71 % of the bytes, but the viewer shows it up to zoom 19, where its splats are 4 to 8 times larger; it is not pruned.

### Decision
D24 (proposed with this change, decided by merging it): `produce:opennagasaki` drops splats under 2 px at z16 to z13. The 01JE build running now does not have it.

## E028: can tile loading keep up with a tour? (2026-11-28, baseline)

### Question
hfu: tiles still fall behind the camerawork at times. Where, how much, and is it the link's rate or when requests start? First step of
the plan in documents/director.md: measure before changing anything.

### Method
- **In the browser** (`?measure=1`): every 250 ms the view's wanted tiles (the demo's own budgeted selection) against the tiles the layer
  holds, weighted by ground area: `cTarget` (held itself) and `cAny` (also a held ancestor, or held descendants); every fetch's start, end
  and bytes. The Sasebo tour (six shots, 58 s) on the hosted archive (`sasebo-stars`, `?v=20261125b`, the older z17 recipe), view
  632 x 817 px, Apple M1, from stars. Once with the browser's cache warm from earlier visits, once with `?cold=1` (every tile URL new to
  every cache: a first visit). The Open Nagasaki download was running on the same line meanwhile.
- **Without a browser** (`npm run measure:tour-demand`, the tour linter's first part): the tour sampled every 0.25 s with the player's
  timeline, the same selection at each sample, each tile's deadline the first time it is wanted, file sizes from the local copy of the
  same archive; three fetch policies on one simulated link (6 parallel requests, 0.15 s latency): on demand, 3 s ahead, every tile at
  the start in deadline order (full EDF). No terrain in Node (look-at height 0).

### Measurements

Linter at 632 x 817: 115 tiles, 131.4 MB for the tour (the browser fetched 116 tiles, 136.4 MB, in the cold run).

| shot | type | s | new tiles | MB | MB/s mean | MB wanted in its first second | cold run: `cTarget` mean / min | seconds under 0.95 |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: |
| 1 | hold | 4 | 14 | 15.9 | 3.97 | 15.9 | 0.35 / 0.11 | 4 |
| 2 | crane | 8 | 18 | 15.0 | 1.88 | 13.0 | 0.78 / 0.20 | 4 |
| 3 | traverse | 10 | 16 | 17.3 | 1.73 | 0 | 1.00 / 1.00 | 0 |
| 4 | orbit | 10 | 57 | 72.8 | 7.28 | 17.1 | 0.50 / 0.09 | 9 |
| 5 | track | 20 | 10 | 10.3 | 0.52 | 2.2 | 0.68 / 0.00 | 7 |
| 6 | dolly | 6 | 0 | 0 | 0 | 0 | 1.00 / 1.00 | 0 |

- Warm cache: `cTarget` 1.0 in every shot except a dip to 0.5 in the track; fetches 50 ms median.
- Cold: 2.4 MB/s from stars over the whole tour; a fetch took 7.5 s median (14.5 s at the 90th percentile, 18.2 s at most) because
  requests queued behind each other, about 0.14 MB/s each.
- Linter, wait before playing that leaves no tile late with full EDF: 24.9 s at 2.4 MB/s, 2.6 s at 8 MB/s; with 3 s look-ahead no wait
  helps below 16 MB/s (the requests start too late whatever the wait).

### Observations
- The lag is a first-visit problem: with the tiles cached the tour keeps up. On a first visit the link (2.4 MB/s here) is the limit,
  not when requests start: the tour wants 131 MB in 58 s.
- The orbit is the heaviest shot by far (73 MB in 10 s): circling at 400 m and 800 m radius brings new far tiles from every direction.
  The opening hold and the crane's first second are the other peaks (whole views of new tiles at once), as the cut hypothesis said.
- The linter's count agrees with the browser's within 4 % (131 against 136 MB), so it can judge a tour before it plays.
- The hosted Sasebo archive still has the older z17 (mean 1.9 MB a tile); with D21 and D24 the same tour would want roughly a third of
  the bytes (to be measured on the 01JE build, which covers this area).

### Decision
Baseline only. Next, E029: route-aware prefetch with a wait before playing and before cuts, judged by `cTarget` in a cold run and by the
bytes fetched but never shown. The orbit is also a candidate for the director's linter: a shot that wants 7 MB/s should be flagged.

## E029: fetch a tour's tiles along its known route (2026-11-28)

### Question
E028: on a first visit the Sasebo tour falls behind its tiles (`C_target` far below 1 in the opening, the crane, the orbit and the
track), and the link, not the moment requests start, is the limit. A tour's route is known before it plays: does fetching its tiles in
deadline order, and waiting before playing as long as the measured rate needs, keep it up?

### Method
`demo/src/tour-plan.ts`: before playing, the tour is sampled every 0.25 s with the player's timeline and the view's own budgeted
selection; each tile's deadline is the first time it is wanted (`planTour`). A scheduler every 100 ms keeps six requests in flight in
deadline order, at most 120 MB ahead of the camera (`nextRequests`); before playing it measures the rate of what has arrived and starts
when, counting the missing bytes in deadline order at that rate, every tile arrives in time, or after 30 s (`waitBeforePlaying`). The
tour's tiles are protected from the 64-tile cache's eviction while it plays (`TileStreamer.protect`). Default with `?mixed=1`;
`?route=0` keeps only the 1.5 and 3 s look-ahead. Measured as E028 (`?measure=1&cold=1`, `sasebo-stars`, 632 x 817 px, the Open
Nagasaki download still running on the same line), one run each, back to back.

### Measurements

| fetching | wait before playing | `C_target` tour mean | seconds under 0.95 | worst `C_target` | MB fetched | rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1.5 and 3 s ahead (`?route=0`) | 0 s | 0.494 | 40.8 | 0 (opening, crane, track, dolly) | 125.3 | 2.16 MB/s |
| route-aware (E029) | 13.6 s | **0.998** | **0.5** | 0.72 (orbit, a moment) | 137.0 | 2.87 MB/s |

Per shot with E029: hold, crane, traverse, track and dolly 1.000; orbit 0.990. Planned: 115 tiles, 138.8 MB (sizes partly guessed).
E028's cold run with the old fetching, earlier the same afternoon: tour mean about 0.73, 24 s under 0.95.

### Observations
- Knowing the route turns a 58 s tour that showed half its wanted detail into one that shows all of it, for a 13.6 s wait with
  "loading" before it starts. The linter of E028 predicted 25 s at 2.4 MB/s; the measured rate was higher (2.9 MB/s) and the wait
  rule counts only what is still missing.
- No extra bytes: 137 MB against 125 to 136 MB with the old fetching (the old way fetched some tiles it never got to show and missed
  others).
- The same run with the old fetching varies (0.49 here, about 0.73 in E028): the shared line's rate moves. One run each; the gap is
  far larger than that variation.
- Waits before cuts were not needed for this tour: the deadline order already brings a cut's tiles early.
- The wait is the cost. It grows with the tour's bytes over the link's rate; the new recipe (D21, D24) and a lighter orbit would cut it.

### Decision
Kept as the default for tours with `?mixed=1`. Next: the director's linter flags shots whose demand the link cannot meet (the orbit
here), and the same tour on the 01JE build (new recipe) to see the wait shrink.

### Addendum (same day): the tour on the production recipe

The 32 hosted Sasebo sheets rebuilt with `produce:opennagasaki` as it is in main (D21 + D24; 437 s, two workers, a rehearsal of the
production procedure): 359,202,276 B against 713,970,031 B (z17 263 against 599 MB; z16 to z13 9 to 18 % smaller). Hosted on stars as
`dorayaki-sasebo` (`?v=20261128a`, hfu allowed the replacement). The linter: the tour wants 89.5 MB instead of 131.4 MB (orbit 49 MB
instead of 73 MB); wait before playing at 2.4 MB/s 8.1 s instead of 24.9 s.

The first cold run waited 27.4 s: the plan's sizes were guesses made before any tile of the archive had arrived (1.5 MB a z17 tile,
from the older recipe). The wait now uses each tile's real size once it has arrived and the mean of its zoom so far otherwise.

| archive | wait before playing | `C_target` tour mean | seconds under 0.95 | MB fetched | rate |
| --- | ---: | ---: | ---: | ---: | ---: |
| older recipe (E029 above) | 13.6 s | 0.998 | 0.5 | 137.0 | 2.87 MB/s |
| production recipe, guessed sizes | 27.4 s | 1.000 | 0.25 | 92.1 | 1.55 MB/s |
| production recipe, sizes as they arrive | **7.6 s** | **1.000** | **0** | 90.6 | 2.10 MB/s |

With the production recipe and route-aware fetching the tour shows all the wanted detail on a first visit after 7.6 s (the linter said
8.1 s at 2.4 MB/s), on a line shared with the Open Nagasaki download.

## E030: a work area that grows, sheet by sheet (2026-11-28)

### Question
D26: the prefecture is built in one work area to which sheets are added as they arrive. When later sheets arrive, can the build redo only
the tiles they touch and still give exactly the tileset a single build of all the sheets would give?

### Method
A tile's marker now records the shard files it was built from (`sources`); before the tile jobs, a tile whose shard directory holds a
file not among them is stale (`isStale` in `src/pointcloud/tile-ledger.ts`; markers without `sources` fall back to modification times):
its marker, its z17 tile and its pieces of the lower zooms are removed and it is built again. The lower zooms are gathered from all pieces
on every run, as before. `produce:opennagasaki` with `INCREMENTAL=1` keeps the work area (`--keep`), and its codes file may only be
appended to (a sheet's index names its shard files). Check: four adjacent sheets (01JE3511, 3512, 3513, 3514, a 2 x 2 block), the
production recipe (D21 + D24), two workers; once all four at once, once the first two then all four into the same kept work area.

### Measurements

| build | time | tiles built again |
| --- | ---: | ---: |
| four at once | 63 s | |
| first two (kept) | 33 s | |
| then all four | 35 s | 9 (the ones on the seam between the two pairs) |

Same 93 tiles (z13 to z17), **all byte-identical** to the single build.

### Observations
- The seam rebuilds only the tiles both pairs reach; the lower zooms come out identical because the gather orders pieces by source tile.
- The second run gathers and writes the archive again for the whole area: that part grows with the prefecture (the 01JE build will tell how
  long it takes at that size).
- The 01JE production running today started before this change and removes its work area at the end. Its shards, scatter markers,
  pieces and tile markers are being kept as hard links outside it (`/Volumes/dorayaki/data/tiled-work/nagasaki-keep`, no extra space),
  so the prefecture's work area can start from 01JE without scattering 994 sheets again. Its old markers have no `sources`; the
  time fallback covers them.

### Decision
Kept: the growing build of D26. Next: start the prefecture's work area (`nagasaki`) from the kept 01JE area and add the sheets around
Nagasaki city (D27).

## E031: flight planning for a track (2026-11-28)

### Question
From drone flight planning (director.md): does a track whose corners are rounded and whose speed is planned from motion limits move more
gently, and does keeping a point of interest in view work, without hurting tile loading?

### Method
`npm run measure:flight` (`demo/src/flight-log.ts`): the tour's timeline sampled every 0.1 s; camera speed, acceleration, jerk, bearing
and pitch rates, lowest height, cuts (jumps over 200 m in 0.1 s). Three versions of the Sasebo tour's track (national route 35, 1.73 km,
66 points), the other shots unchanged:

- **A** as it is: 20 s, easeInOut, 60 m right, 80 m up, 120 m ahead.
- **B** `motion`: corners rounded 40 m, cruise 40 m/s, sideways 4 m/s², accel 2 m/s², heading 15 °/s (`demo/shots/sasebo-e031b.json`).
- **C** B plus `look_at` the tour's bay point (129.705 E, 33.170 N) (`sasebo-e031c.json`).

Tile coverage as E028/E029 (`?measure=1&cold=1`, the production-recipe Sasebo on stars, route-aware fetching), one run each.

### Measurements

Track shot (flight log; heights without terrain):

| | duration | speed max / mean | accel max | jerk max | bearing rate max | pitch rate max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 20 s | 255 / 80 m/s | 768 m/s² | 7,648 m/s³ | 49.7 °/s | 17.3 °/s |
| B | 68 s (planned) | 42 / 24 m/s | 25 m/s² | 270 m/s³ | 6.9 °/s | 2.1 °/s |
| C | 68 s (planned) | 42 / 24 m/s | 25 m/s² | 270 m/s³ | 1.0 °/s | 0 °/s |

Tour (first visit, stars): A (E029 addendum) 7.6 s wait, `C_target` 1.000, 90.6 MB; B 5.3 s wait, 0.999, 106 MB; C 11.8 s wait (259 tiles
planned instead of 138), track 0.996 but the closing dolly 0.41 (and the view after the tour as low).

### Observations
- B does what the brief hoped: no kinks at the corners, a turn rate under its 15 °/s limit, speeds a viewer can follow; the slower track
  needs no longer wait (the plan sees the tiles' deadlines move with it). The planned 68 s is long: the 2 m/s² ramps from rest take 20 s
  each; the limits are first guesses.
- The first plan stopped the camera almost dead: a mapped road centre line has metre-scale kinks, and curvature vertex by vertex saw
  hairpins. Curvature is now taken from the direction of travel smoothed over ±25 m, as the camera's side already was.
- C keeps the bay in view (bearing nearly still), but at 80 m over a point 1.5 km away the camera looks almost level (pitch near 85°).
  The next shot, a dolly that keeps the pitch, then brings the camera down to 12 m: the flight log flagged it before playing, and in the
  browser that low, level view wanted far more tiles than the line could bring. A point of interest needs framing limits (pitch, distance).
- Human judgement: hfu watched A, B and C in the browser: the track is clearly better with the planned motion (B).

### Playback rate (same day)
hfu: drone footage is often shown fast-forward, so the planned flight and the speed it is shown at should be two things. `motion.time_scale`
shows the planned flight that many times faster; the path and where the camera is at each fraction of the shot do not change.

| track | duration | speed max / mean | accel max | jerk max | bearing rate max | pitch rate max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 20 s | 255 / 80 m/s | 768 m/s² | 7,648 m/s³ | 49.7 °/s | 17.3 °/s |
| B 1x | 68 s | 42 / 24 m/s | 25 m/s² | 270 m/s³ | 6.9 °/s | 2.1 °/s |
| B 2x | 34 s | 83 / 47 m/s | 91 m/s² | 1,010 m/s³ | 13.8 °/s | 4.3 °/s |
| B 3x | 23 s | 125 / 71 m/s | 139 m/s² | 2,255 m/s³ | 20.5 °/s | 6.4 °/s |

Rates seen on screen scale with the playback rate (speed and turn rate by k, acceleration by k², jerk by k³), but the shape stays smooth:
B at 3x lasts about as long as A and still turns at less than half A's rate, with a hundredth of its jerk. 2x stays under the 15 °/s
guess. The linter predicts the same 8.1 s wait at 2.4 MB/s for every rate: the track wants only 7 MB of new tiles; the opening and the
orbit set the wait. Variants: `?shots=sasebo-e031b2x`, `?shots=sasebo-e031b3x`.

### Decision
The Sasebo tour's track now uses the planned motion at `time_scale` 1 (hfu: keep 1x for now; what matters is that a rate can be put on
it later). `motion`, `time_scale` and `look_at` stay optional fields of `track`; the flight log stays as a pre-play check. Next: a
framing rule for `look_at`; rates chosen per tour when wanted.


## E032: framing a point of interest on a track (2026-11-28)

### Question
E031 C kept the bay in view from a track 80 m up, but a point 1.5 to 3 km away laid the view almost flat (pitch 88°), and the next shot
(a dolly that keeps the pitch) came down to 12 m: tiles to the horizon. Can a framing rule keep the point in the frame without that?

### Method
Rule (`trackCamera`, shot-player.ts): the camera turns toward the point. A point nearer than the pitch limit `max_pitch_deg` allows
(default 65°) is the map's centre, as before. A farther one is kept `frame_place` of the way up the upper half of the frame (default 0.6;
the vertical field of view is 36.87°): the pitch stays at the limit, the centre moves toward the camera along the line to the point, and
the camera rises above `alt_m` only when the point would otherwise leave its place. The Sasebo tour with the C track (motion, the bay at
129.705 E 33.170 N): the old behaviour (emulated with `max_pitch_deg` 89.99, `frame_place` 1), **A** the defaults (`sasebo-e032a.json`;
`sasebo-e031c.json` now plays the same), **B** looser (70°, 0.9; `sasebo-e032b.json`); B of E031 (looking ahead, no point) for reference.
`npm run measure:flight`; `npm run measure:tour-demand` at 632 x 817, 2.4 MB/s, on the tile sizes of the production-recipe Sasebo
archive (`dorayaki-sasebo-d24.pmtiles`, 538 tiles, the one on stars).

### Measurements

| tour | track: lowest / steepest | dolly after it: lowest / steepest | tiles, MB for the tour | track: new tiles, MB | dolly: new tiles, MB | wait (full EDF) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| E031 B (looks ahead) | 80 m / 62° | 81 m / 59° | 115, 89.5 | 10, 7.0 | 0 | 8.1 s |
| old C | 80 m / 88° | 12 m / 87° | 240, 149.2 | 45, 13.1 | 90, 53.5 | 8.6 s |
| A (65°, 0.6) | 403 m / 65° | 106 m / 65° | 122, 88.7 | 17, 6.1 | 0 | 8.1 s |
| B (70°, 0.9) | 97 m / 70° | 86 m / 70° | 135, 99.9 | 30, 17.3 | 0 | 11.5 s |

Speeds, accelerations and the bearing rate (1.0 °/s) of the track are unchanged by the rule. The closing dolly of old C reached 1,377 m/s
(it closes from a very long, flat distance); A and B 590 and 17 m/s.

### Observations
- Keeping a far point in the frame at a moderate pitch means height: about a quarter of the distance at 65° and 0.6 (A rises to 400 to
  760 m over a 1.5 to 3 km point), about a sixteenth at 70° and 0.9 (B stays near its 80 m). The rule makes that trade explicit.
- Both rules halve old C's tiles (240 to 122 or 135) and remove the dolly's 90-tile burst; A is as cheap as looking ahead.
- In the browser (A, stars, first visit): the bay stays in the upper frame along the road, tiles keep up (screens at 42 s and 96 s).
- Human judgement: hfu watched A and B in the browser and chose B (low, nearer the road).

### Decision
`max_pitch_deg` and `frame_place` stay optional fields of `track` with `look_at`; the defaults are now B's, 70° and 0.9 (hfu,
2026-11-28; `sasebo-e032a.json` writes A's values out, `sasebo-e031c.json` now plays as B). Still a proposal for tours: the Sasebo tour
itself keeps looking ahead.

## E033: bringing survey projects to one color (2026-11-29)

### Question
On the first prefecture stage (01JE), the Saikai and the Higashisonogi-Kawatana-Hasami projects look blue and bright next to the
Sasebo-Saza project. A decoding error, or a real difference? If real, which correction brings them together best?

### Diagnosis
All three projects are LAS 1.2, point format 2, 16-bit color, every point unclassified (class 1). The colors themselves differ: medians
of one sheet each (16-bit) R/G/B 16.7k/20.8k/18.2k (Sasebo), 21.8k/29.8k/33.4k (Saikai), 23.1k/30.1k/30.3k (Higashisonogi). A real
difference of the projects' imagery (hfu: haze comes in easily from a helicopter), so a correction, not a fix. The project of a sheet is
the directory of its path in the Open Nagasaki index.

### Small trial (four corrections)
Two seams where projects meet: a, Kawatana north (01JE7721 to 7724, Sasebo against Higashisonogi, on land); b, Hario strait
(01JE8522, 8611, 7544, Saikai against Sasebo, across about 150 m of water). About 500,000 points per sheet, height above the lowest
point within 15 m for classes, GSI seamless photo z17 (126 tiles) as the outside reference. `scripts/e033-color-trial/`.
Reference: the Sasebo-Saza project (hfu).

| correction | a: seam dE (all) | b: seam dE ground | b: seam dE all | dE to the photo, other project (a / b) |
| --- | ---: | ---: | ---: | ---: |
| M0 none | 15.5 | 18.1 | 21.0 | 23.4 / 12.6 |
| M1 Reinhard, whole project | 3.2 | 6.5 | 2.3 | 11.4 / 17.7 |
| M2 Reinhard per height class | 2.7 | 0.6 | 2.3 | 17.9 / 14.9 |
| M3 Reinhard on the seam band | 1.3 | 6.6 | 0.9 | 17.6 / 18.5 |
| M4 affine to the GSI photo | 18.7 | 2.7 | 4.5 | 6.9 / 8.3 |

- The statistical corrections (M1 to M3) take the seam from 15 to 21 down to 1 to 3. M3 is best at the seam it was fitted on but
  needs the projects to touch; M2 is best on the ground.
- The GSI photo has its own unevenness (hfu's warning): bluish at Hario (Sasebo's own points differ from it by 15.7 there, by 3.2 at
  Kawatana, where it seems to share the imagery), with a seam of its own at Kawatana; fitting ground points to it flattens the canopy.
  Not a reference.

### Built (M2, baked in at scatter)
`npm run color:stats` over 01JE (12 sheets per project): Lab means ground / raised: Sasebo-Saza 52.4 -2.2 4.1 / 31.8 -5.6 3.1;
Higashisonogi 66.0 -2.7 -2.9 / 50.7 -6.4 -6.0; Saikai 55.5 -2.8 -6.6 / 45.6 -6.0 -8.9; Hirado-Matsuura 58.7 -1.4 1.5 / 47.0 -5.1 2.0.
The other projects are brighter (L +14 to +19 in the canopy) and bluer (b* negative against Sasebo's positive). `build:tiled` with
`DORAYAKI_COLOR_MATCH` on the seven trial sheets: in the demo the blue cast is gone on both seams and the matched sides read as the
same land as Sasebo's (`data/color-trial/e033-ab.png`, not in Git). The scatter reads each LAS twice and converts every color through Lab:
33 s instead of 12 s for these seven sheets (4 workers).

### Decision
Kept: M2 baked in at scatter, Sasebo-Saza as the reference (hfu, 2026-11-29: "それが勇気だよ"). The prefecture work area is built with one
table throughout; the table grows with the projects (computed again when a new project arrives; the projects already built keep theirs
unless rebuilt). Open: thresholds of the height classes; whether the reference's own sheets vary (not corrected).

## E034: high ground and the tile selection (2026-11-29)

### Question
hfu: over high ground the finer zooms do not appear (`?fixture=nagasaki#map=15.61/33.187457/129.802893/119.8/52`). Why, and what is the
right fix?

### Diagnosis and change
The selection (E024 budget, `selectBudgetedTiles`) measured every tile at the view centre's ground height. In hfu's view the centre is
at 344 m, the tiles' terrain spans 300 to 664 m: a ridge above the centre is nearer the camera than the rule thought. `View.groundAt`
(the terrain, when it is on) now gives each tile's sample points (nine per tile) their own ground height; `?ground=centre` keeps the old
rule. The tour plan passes its ground too. Test: a ridge 300 m above the centre is refined, the valley is not.

### Measurements (the dev demo, stars, 1,300 x 817 px view)
| view | rule | tiles by zoom | MB |
| --- | --- | --- | ---: |
| hfu's mountain view, zoom 15.61, pitch 52 | centre height | z14 1, z15 7, z16 11, z17 2 | 14.8 |
| same | own ground (E034) | z14 1, z15 7, z16 11, z17 2 | 14.8 |
| Sasebo harbour (ground 1 m), same zoom, pitch, bearing | either | z15 7, z16 9, z17 4 | 17.6 |
| hfu's mountain view at zoom 16.6 | own ground | z16 10, z17 8 | 11.7 |

- MapLibre's scale at the view centre matches the camera model on high ground (screen-horizontal 100 m: 0.778 px/m against 0.764
  predicted for zoom 15.61), and the map zooms in freely there: the map zoom means the same camera distance on high ground.
- E034 lifts a ridge tile's effective zoom by 0.2 to 0.3 in this view (300 m above the centre, about 1.5 km away), too little to cross
  a zoom here: the selection does not change. The rule is still the right one (it matters nearer the ground and in steeper relief).
- At the same zoom the mountain gets nearly the zooms the harbour gets, yet it looks much coarser, and stays coarse at zoom 16.6 with
  z17 tiles in front: the forest's z17 tiles hold about 60,000 splats each (0.9 per m², under the 100,000 cap), their canopy merged into
  large splats. The coarse look is the representation of forest, not the choice of zoom.

### Decision
E034 kept (the selection is now right on relief; no cost where the ground is even). The visible problem moves to the builder: how
forest canopy is merged at z17 and below (hfu's idea of parameters by landscape; E035).

## E035: forest under the size cap (2026-11-29)

### Question
E034 left the forest's coarse look to the builder. What makes the canopy coarse, and what does a finer canopy cost?

### Diagnosis
The kept 01JE work area's tile markers: a forest z17 tile of hfu's mountain (112795/52714) has 894,667 points in 292,385 voxels; to fit
the 100,000-splat share of D21 it was merged at step 4 (merge thickness and color tolerance loosened 4 and 2 times, E025/E026), leaving
60,625 splats. A town tile at the harbour (112766/52724): 87,572 voxels, step 1, 36,870 splats. The cap binds in forest (a rough canopy
fills many 1 m voxels), and the loosened rule merges the canopy into large blobs.

### Method
A 4 x 4 block of forest z17 tiles (112794 to 112797, 52713 to 52716) rebuilt from the kept shards (hard links, no LAS read) with the
production recipe and with `DORAYAKI_MERGE_MAX_SCALE` 2 and 1 (the E026 ceiling on the loosening), viewed in the demo at zoom 16.8 from
hfu's camera.

| ceiling | z17 MB (16 tiles) | z17 splats per tile | z16 MB (6 tiles) | z15 MB (4 tiles) |
| --- | ---: | ---: | ---: | ---: |
| none (production, up to 64) | 11.1 | about 58,000 | 2.0 | 0.9 |
| 2 | 28.9 | about 150,000 | 11.7 | 2.7 |
| 1 | 40.6 | about 211,000 | 12.8 | 2.8 |

### Observations
- With ceiling 2 the canopy reads as trees (crowns, shadows between them) instead of blobs; ceiling 1 is finer still.
- The cost is large where forest is: z17 x2.6 (ceiling 2) and x3.7 (ceiling 1); the ceiling applies to every zoom, so z16 grows x6. Most
  of Nagasaki prefecture is forest, so a prefecture built with ceiling 2 everywhere would be much larger than D21's estimate.
- With ceiling 1 the local dev server (single-threaded Python) reset connections on the 2.5 MB tiles; only 3 of 15 loaded. Not a
  property of the data, but a reminder that tile size is also a serving cost.

### z17 only (hfu chose, same day)
`DORAYAKI_MERGE_MAX_SCALE` now also takes a list by zoom (`17:2`; a zoom not listed keeps 64). On the forest block: z17 27.6 MB as with
ceiling 2 everywhere, z13 to z16 exactly the production sizes (1.9, 0.9, 0.3, 0.1 MB). Prefecture estimate: 48 random z17 tiles of 01JE
rebuilt from the kept shards: 32.3 MB in production, 71.7 MB with `17:2` (x2.22; per tile median x2.2, half of the tiles grew by more
than 10 %, the rest not at all). For 01JE that is z17 6.9 GB -> about 15.3 GB, the archive 9.3 GB -> about 17.7 GB.

### Decision
`17:2` is the forest's remedy at z17: canopy as trees where the camera is close, the lower zooms as before. Whether the production
recipe takes it (about x1.9 the archive) is hfu's call.

## E036: waypoints joined: the shipyards tour (2026-11-29)

### Question
hfu asked for camerawork that looks slowly at the Sasebo and Oshima shipyards, built as well-designed waypoints joined together, passing
between the Hario radio towers on the way, with straits (and bridges) as possible waypoints. Can the six primitives and the planned track
(E031) make one continuous flight of that kind?

### Method
- Subjects located in the data: the Sasebo yard by eye; the three Hario towers as splat columns in the 01JE z17 tiles (tops about 194 m
  above sea level, about 300 m apart, as published); the Hario Strait narrows and the two Saikai bridges from GSI's annotations and
  geocoder; the Oshima yard by eye.
- Three planned tracks: A circles the Sasebo yard looking at it; B is the transit, looking 600 m ahead along its path; C circles the Oshima
  yard looking at it. A joint is continuous when the camera's place and the point it looks at are the same on both sides: A ends 600 m
  from the yard on B's line, B's path passes the yard at its 600 m point, B ends 600 m before the Oshima yard where C starts.
- B's heights: the highest splat within 60 m of the path, every 50 m, from the z17 tiles; the camera kept at least 35 m above it (the
  towers excepted: the line passes about 130 m from each), about 50 m above the bridges. A new `speeds_mps` (one limit per waypoint)
  slows B at the towers, the strait and the quay and lets it fly at up to 150 m/s high over the bay and Saikai.
- The waypoints come from a short generator (`scripts/shots/shipyards.py`); `npm run measure:flight` and the demo checked the result.

### Observations
- `measure:flight`: no cuts; at the joints the camera stops (a planned track starts and ends at rest) and moves on without a jump once the
  generator used the player's own metres (a 0.33 % difference between the two had left a 2 m step) and kept the height level around the
  joint (the corner rounding blends heights).
- In the demo the towers rise ahead and pass on both sides; the strait shows the bridges behind as the camera turns over Saikai.
- The tour is long: 26 km, about 11 minutes at 1x. Its tile plan (E029) is 3,102 tiles and 3.08 GB. Keeping the whole plan from
  eviction filled the streamer: from about 8 minutes on, the view kept drawing an earlier place's tiles and the Oshima yard did not
  appear. Keeping only the tiles still wanted, up to the 120 MB ahead that are fetched anyway (`keptTiles`), fixed it.
- The land south-east of the narrows has no data yet (the Saikai project is still downloading); the route turns away from it.

### Decision
Kept as a worked example of waypoints joined (`?shots=shipyards`); the length (11 minutes) is hfu's call (the rate menu plays it 2x to
8x). The tour-loading change is kept for every tour.

## E037: points of interest from the basemap's names: a tour that visits them, and a benchmark (2026-11-29)

### Question
hfu: use the places the basemap names (now drawn in front of the splats) to make the camerawork richer: come in a little on a place
on the way, then go on to the next; where there is nothing to see, climb and speed up. Then make it a benchmark. Can one track do this
without cuts, and what does it cost in turning and loading?

### Method
- The names of things: GSI's optimized vector tiles (Anno, z16) for central Sasebo by `scripts/shots/pois.mjs` (243 names; at z16 the
  codes differ from z14: 800 town names, 885 schools, 887 post offices ...). Ten landmarks chosen and ordered by hand
  (`scripts/shots/sasebo-pois.route.json`: the station, up the town to the city hall, Yumihari-dake, the shipyard, round the
  harbour, Tenjin-yama, Eboshi-dake).
- Player: a track's `pois` (E037, proposed). Without `look_at`, the gaze turns from the path ahead to the points in reach (weight 0 at
  `pois_far_m`, 1 at `pois_near_m`, falling again as a point goes behind the camera, from 100 to 155 degrees off ahead), by direction
  and distance as seen from the camera; `[lng, lat, alt]` aims at a height (a tower's middle).
- Generator `npm run shots:poi-tour` (`scripts/poi-tour.ts`): one planned track passing 250 m to the right of each point, low there
  (80 m above the highest splat within 150 m, 25 m/s), a high and fast waypoint (250 m above, 90 m/s) in the middle of legs over
  1.2 km, climbing no faster than 0.18 (a steeper climb put the gaze above the camera), every segment at least 45 m above the splats
  (raised where not); heights from the hosted tileset's z17 tiles over HTTP. Then a crane up.
- The shipyards tour (E036) got a turn round the Huis Ten Bosch tower (hfu): the Domtoren found as a splat column (top 109.6 m, ground
  0.5 m) at 129.786030, 33.084524; eight waypoints clockwise at 250 m, the gaze on its middle (55 m), over a 158 m hill of east Hario
  first; the same track, so no new joint.

### Observations
- `demo/shots/sasebo-pois.json`: 490 s, 17 waypoints (6 high), no cuts; bearing at most 37.8 degrees per second (at each pass, when
  the gaze comes back to the path; above the 15 of the director memo), pitch rate at most 28 degrees per second. The first version
  spun the camera (184 degrees per second): blending the two places along a straight line put the gaze under the camera, and two
  places closer than about twice the reach shared the gaze with its centre between them; blending by direction, letting the gaze go
  behind, and a reach of 300 to 480 m fixed it.
- Shipyards with the tower turn: 875 s (was 649), no cuts, bearing at most 16.9 degrees per second; in the demo the tower stays in the
  middle of the frame all the way round.

### Decision
Kept as proposed: `pois`, the generator and the two tours. The benchmark: `npm run measure:flight` on `demo/shots/sasebo-pois.json`
(bearing at most 37.8 deg/s, 490 s, no cuts) and the E028 tile demand of the same tour, to compare later changes against.


## E038: vertical lines under the splats; the shipyards tour at the hotel and the cranes (2026-11-29)

### Question
hfu, after the whole shipyards tour: (1) lines sometimes hang straight down from the basemap's lines below the splats; what are they?
(2) Add a pan along the front of Hotel Okura JR Huis Ten Bosch, before the turn round the tower. (3) At Oshima the inland sheds are the
centre now; the cranes on the sea side look better: dolly round those.

### Method and observations
- (1) Reproduced at a low pitch over Sasebo harbour with terrain on; gone with `?terrain=0`; no splat explains them (the longest vertical
  needles in the z14 and z15 tiles are 2-sigma 8 m, dark green trunks). They are MapLibre's terrain skirts: walls hung from each terrain
  tile's edges, textured with the edge's pixels; the basemap is faded (not opaque), and where a road or a coastline crosses a tile edge
  the skirt shows as a vertical line. MapLibre 6.16's `terrainSkirtLength: "none"` removes them; no cracks were seen in the same view
  nor over the hills at z14 (the splats cover the terrain). Off by default; `?skirts=1` restores them.
- (2) The hotel from OpenStreetMap (129.7939, 33.0896) and the splats: a block 150 m east-west, towers to 74 m above sea level; its
  front is the south face with the two towers, across a canal. A first pan west to east followed by a right turn over the strait made
  the gaze flip by 170 degrees in 0.1 s: the gaze looks `lead_m` (600 m) along the path, the path turned back south within that, and
  the point it looked at came opposite the hotel, where the blend by angle (E037) turns the gaze nearly 180 degrees one way or the
  other. Player: a point of interest now also loses its weight when it is 145 to 165 degrees off that gaze (the same smooth release);
  releasing it from 100 degrees instead took the hotel out of its own pan. Route: east to west instead (high round the back of the
  hotel, down to 55 m over the strait, the pan at 12 to 14 m/s 155 m south of the front, on west), then a full anticlockwise turn round
  the tower entering and leaving on its north side, toward the Hario towers.
- (3) The cranes from the splats: gantry and jib cranes 85 to 115 m tall along the east quay (129.628 to 129.634); the old centre
  (129.6285, 33.0511) was 400 m inland. The new centre is the middle of the crane line (129.6320, 33.0490); B comes in from the
  south-east straight at it at 90 to 100 m (the last 1.1 km in line, so the corner rounding does not move the joint), and C circles the
  sea side anticlockwise from south-east to north at 100 m, below the crane tops, closing in from 600 to 420 m. The joint matches to
  0.4 m once B's last camera is 3 m lower (C stands on the ground under J and looks at the ground at O); C's pitch limit is 84 degrees
  (100 m up, 600 m out is 80.5).
- `measure:flight` on the new tour: 953 s (was 875), no cuts, bearing at most 14.1 degrees per second (was 16.9), and every second at
  least 36 m above the highest splat within 40 m of the point under the camera (z17 tiles). The E037 benchmark is unchanged (37.8
  deg/s, 490 s). In the demo the hotel's front fills the frame face on, and the cranes stand along the quay ahead and then round the
  camera.

### Decision
Kept: skirts off by default, the release by the angle from the gaze, and the tour.

## E039: a calmer gaze, and a video of the tour with every tile (2026-11-29)

### Question
hfu: the points-of-interest benchmark turns at up to 37.8 degrees per second against a comfort limit of 15, and some passes do make
one queasy; fix it and raise the tours' level, then make a sped-up video with no missing tiles, about a minute, for LinkedIn.

### Method and observations
- Where it turned: at each pass the gaze went to the place at about 14 degrees per second and came back to the path in about 4 s
  (up to 35 degrees per second): as the camera leaves a place, speeding away, the place goes behind (the release by angle) and out of
  reach (300 to 480 m, kept narrow so that two near places do not share the gaze, E037) at the same time.
- Player: what points of interest do to a planned track's gaze (the angle it turns by, the change in range and height) is now worked
  out in advance every 0.25 s and smoothed in time (a Gaussian of 3 s), so the gaze turns to a place and back no faster than that;
  the width shrinks to nothing at the track's ends, so the joints keep their exact gaze. `measure:flight`: the benchmark's bearing
  rate 37.8 -> 13.5 degrees per second, pitch rate 28.1 -> 7.2, acceleration 410 -> 44 m/s2; the shipyards tour 14.1 -> 10.2, its
  joints unchanged. The cost: at a pass the gaze reaches about 70 degrees off the path instead of 100 (the place stays in frame).
- The video. A whole tour does not make a calm minute: the shipyards tour turns 1,820 degrees in all and its ground flow sums to 290
  radians, 30 degrees and 4.8 radians per second if played in 60 s. So: seven clips of chosen ranges (the Sasebo yard, the hotel's
  front, the Domtoren, the Hario towers, the strait and the bridges, the Oshima cranes, the crane up), each played faster where little
  happens and slower in turns (`npm run video:plan`: rate 3x to 28x, the video's bearing at most 24 to 42 degrees per second per
  clip), joined by 0.5 s cross-fades with a title, the place names, the attribution and the source
  (`scripts/shots/shipyards-video.py`).
- No missing tiles: the demo's `?render=` (`frame-render.ts`) renders frame by frame, each frame waiting until the splat streamer has
  handed over the whole set the view wants and the map's sources are loaded, at a fixed 1920 x 1080 whatever the window, and POSTs
  the canvas to a local receiver (`npm run video:frames`).
- The first full render (1,677 frames, none taken incomplete) still had frames whose near hills were missing: a scan of
  every frame's brightness found the jumps, and the frames showed the basemap where the hill should be (Hario, frames 98 and 141
  of the towers' clip; the same with terrain off). The tile selection takes the ground the screen shows from a plane at the centre's
  height; over a hill 60 to 90 m high near the camera the bottom of the screen shows ground much nearer, and that strip of tiles was
  outside the bounds. `visibleBounds` now also follows each bottom ray down to the ground (the terrain, 25 m steps) plus a margin (80 m, below), and the
  streamer takes the union with the map's bounds. Fixed in those frames; with the live budget (40 MB) the larger area left the near
  ground coarse in some frames and fine in the next, so the render uses a budget of 250 MB and 25 million splats (consistent in
  those frames; 120 MB was not).
- Render speed: with that budget a frame first took 4 to 5.5 s. Following every ray to 20 km on the terrain (thousands of queries
  a view) is now limited to the bottom edge's rays; while a frame waits the splat layer is hidden (the page had been busy 80 % of the
  time drawing 25 million splats on each tile's arrival, 0.2 s a draw), it is drawn once for the capture, the streamer hands over
  only whole sets, and the tiles 10 frames on are fetched meanwhile: about 0.7 s a frame once the tiles are warm.
  The live demo keeps 40 MB: coarser near ground over hills, but no hole.
- After all that, one more near hill was missing in two frames (the towers' clip, 153 and 154): the terrain at the zoom shown is coarse
  and its hilltop lies well under the splats (and the trees on them), so a ray came within 40 m of it only beyond the near ground. The
  margin is 80 m now, and the streamer chooses again when terrain tiles arrive (right after a move the terrain under the camera may not
  be there yet). The towers' clip was rendered again with it: only those two frames changed.
- The render needs the page in view: the Browser pane hidden, the page drew only while a script ran in it (about 0.5 frames per
  second instead of 1.6).

### Decision
Kept: the time smoothing in the player, `video:plan`, `video:frames`, `?render=` and the shipyards video recipe (documents/demo.md).

## E040: data volume of the forest at z17, and the lower zooms (2026-11-29)

### Question
hfu: should Dorayaki build lower zooms such as z8? And was spending data on the forest (D29, `17:2`) sound, judged by the statistics:
can the design carry on to the whole prefecture?

### Measurements
Every tile of the two 01JE archives (994 sheets, about 745 km2), from their PMTiles directories:

| | before (color matched, D28) | after (`17:2`, D29) |
| --- | --- | --- |
| z13 to z16 | 2.21 GB (67, 232, 748, 2,655 tiles) | the same, tile for tile |
| z17 (9,899 tiles) | 6.89 GB; median 0.73 MB, max 1.20 MB | 15.93 GB; median 1.49 MB, p90 2.91, p99 4.47, max 5.95 MB |
| archive | 9.10 GB | 18.14 GB (E035 estimated 17.7) |

- Two kinds of z17 tile: 3,949 (40 %) did not change (built-up land and sea, under the cap already); 5,950 (60 %, the forest) grew x2
  to x4 (4,052 x2 to 3, 1,450 x3 to 4, 448 over x4). The half of the tiles that grew most carry 91 % of the 9.0 GB growth.
- A per-tile cap on z17 (bytes cut from the tiles over it): 4.0 MB -1 % (204 tiles), 3.0 MB -4 % (881), 2.5 MB -8 % (1,743),
  2.0 MB -15 % (3,125).
- The prefecture: Open Nagasaki's index lists 7,824 point-cloud sheets, 7.9 times 01JE. In proportion: about 143 GB with `17:2`, 72 GB
  without (more forest and islands outside 01JE: likely above that); the tile phase about 44 h (01JE: 20,231 s), the work directory
  peak about 460 GB (01JE: 58 GB) on the 2 TB SSD with 1.3 TB free.
- The coarsest zoom is z13. The view from afar over 01JE (the share link, zoom 7.8) loads all 67 z13 tiles, 45 MB; over the prefecture
  it would be about 530 tiles and 350 MB. With z12 to z6 under the same per-tile cap each zoom has a quarter of the tiles of the one
  above: about 0.15 GB for the prefecture, and a view from afar draws a few dozen tiles (15 to 30 MB).

### Reading
- The viewer's budget (40 MB a view) bounds what a visitor loads whatever the archive holds: the larger forest tiles shrink the area
  drawn at z17 to about a kilometre round the camera, which is where canopy detail is seen. Smoothness (D22, first) is not at stake;
  the cost is storage (D22, second) and the weight of single tiles (a 6 MB tile is slow to arrive and takes a large share of a budget).
- The forest's z17 detail is kept (hfu re-approved D29) with a cap of 2.0 MB a tile (D31); and the pyramid goes down to z6 (D30), which
  keeps the client an ordinary web map.

### Implementation and test
- D31: `DORAYAKI_MAX_TILE_BYTES=17:2000000` (converted to splats: the block's header and 32 bytes of frame off, 12 bytes a splat); a z17
  tile over it keeps its largest splats by area (`keepLargest`, src/pointcloud/pyramid.ts), after the merge (17:2) has done what it may.
  On E035's forest block (4 x 4 z17 tiles rebuilt from copies of their shards with the production recipe): 28.2 -> 25.1 MB (-11 %), the
  largest tile 2.95 -> 2.00 MB; `measure:quality` from three close views (zoom 17.6 to 18.8): holes 0.03 to 0.18 %, MAE 0.10 to 0.16,
  PSNR 42 to 50 dB; side by side the two cannot be told apart.
- D30: `DORAYAKI_PYRAMID_ZOOMS=12,11,10,9,8,7,6` (`DORAYAKI_PYRAMID_TARGET_SPLATS`, default 160000): at gather, each tile below the
  lowest built zoom is made from its four children's splats as written (`mergeChildren`): the children's splats as weighted Gaussians
  (area x opacity) merged by moments in a 256 x 256 grid of cubes over the tile (about 2 pixels a cell at the tile's own zoom; coarser
  only if over the target). From the 01JE z13 tiles: z12 23 tiles 10.8 MB, z11 8 tiles 2.5 MB, z10 4 tiles 0.6 MB, z9 to z6 under
  0.3 MB together; 11 s in all. In the demo (a local tileset of these with minzoom 6): the share link's view (zoom 7.8) loads one z7
  tile of 10 kB (was all 67 z13 tiles, 45 MB) and shows the area in its colors; at zoom 10.4, six z11 tiles, 1.5 MB, like an aerial
  photograph.
- Both are in `produce:opennagasaki` now; the next production run carries them.

### Decision
D30 (z6 to z17) and D31 (z17 at most 2.0 MB a tile) in the production recipe. Entropy coding (E016 estimated about 82 bits a splat
against 96) to be tried next.

## E041: entropy coding, how much there is to gain (2026-11-29)

### Question
hfu: try entropy coding (E016 estimated about 82 bits a splat against 96). And the trade: coding moves work to the client, where today
the tile's 12-byte records go to the GPU as they are and the vertex shader unpacks the bits; does the bandwidth saved outweigh that?

### Measurements
`npm run measure:entropy -- /Volumes/dorayaki/out/nagasaki/17 200`: 200 z17 tiles of the 01JE 17:2 build, 27.3 million splats,
lossless against version 6:

| coding | bits a splat | | decoded by |
| --- | ---: | ---: | --- |
| version 6 as it is | 96.0 | | the GPU (as now) |
| deflate of the block (what HTTP gzip would do) | 83.4 | -13 % | the browser, natively, if the server compresses |
| brotli of the block | 78.5 | -18 % | the browser, natively, if the server compresses |
| columns (Morton order, deltas) + deflate | 61.1 | -36 % | a worker: inflate (native) and repack into 12-byte records |
| columns + brotli | 54.3 | -43 % | a worker, and brotli in JavaScript where the browser has no decoder for it |

By column (brotli): x, y 9.8; z 11.9; scales 11.7; rotation 12.3; color 8.6 bits a splat.

- Today the tiles cross Cloudflare uncompressed (no Content-Encoding on a tile from stars).
- Transfer of a 1.6 MB tile: 0.64 s at 20 Mbps, 0.13 s at 100 Mbps; a third off saves 0.21 s and 0.04 s. Unpacking and repacking in a
  worker is expected at tens of milliseconds a tile (not measured in a browser yet), more on a phone. The render of E039 was held by
  the GPU and the main thread, not by bandwidth: for smoothness (D22, first) the gain is modest; for storage (D22, second) it is a third
  of the prefecture's 143 GB.

### Reading
- HTTP compression costs the client nothing (the browser inflates natively, the code does not change) and takes 13 to 18 % off the
  transfer, not the storage. It needs only a server setting (Cloudflare compresses by content type).
- A column format with deflate takes 36 % off both transfer and storage, at the price of a decode step in a worker. Worth a prototype
  (version 7) only with the decode time measured in a browser, on a phone-class CPU too, against the time the transfer saves.

### How Martin and Cloudflare handle compression (read from the source and the docs, 2026-11-29)
hfu set the column format aside and asked how the two servers handle compression. What stars sends today: a vector tile (bvmap, MVT
stored gzip in its PMTiles) goes out with `Content-Encoding: gzip` as stored; a Dorayaki tile (`application/vnd.maplibre-tile`) goes out
uncompressed even when the browser accepts gzip and brotli (the catalog lists no `content_encoding` for it).
- Martin (main branch; the version that added MLT not confirmed): a PMTiles source whose tile type is not MVT and whose tile compression
  is not none is refused when it is loaded (`crates/martin-core/src/tiles/pmtiles/source.rs`, `from_backend`: "Format ... and compression
  ... are not yet supported"). That is why gzip MLT tiles could not be served (AGENTS.md: `DORAYAKI_TILE_COMPRESSION`, "Martin 1.14 cannot read gzip MLT tiles"). MLT is an "internal" encoding for Martin, like
  PNG: never compressed on the fly, no `Content-Encoding`. On-the-fly compression (gzip, brotli, zstd by Accept-Encoding;
  `preferred_encoding` only breaks ties) is for uncompressed MVT and JSON only; stored gzip or brotli MVT goes out as stored, or decoded for a
  client that does not take it. The MLT docs advise against heavy compression on MLT.
- Cloudflare (developers.cloudflare.com, Speed > Content compression; Compression Rules): compresses to the visitor by content type;
  `application/x-protobuf` is in the default list, `application/vnd.maplibre-tile` is not. Compression Rules (all plans, Free: 10 rules) match
  the response's media type and choose algorithms (Free compresses with Zstandard by default); that a rule can add a type outside the default
  list is how the page reads, not stated outright. An origin response already in gzip or brotli is passed through when the visitor takes it.
  Not compressed: 206 responses and responses with `cache-control: no-transform`.

So, for MLT tiles today: stored compression (smaller archive too) needs Martin to accept compressed MLT in PMTiles (a change upstream, or
a fork); transfer compression needs only a Cloudflare Compression Rule for `application/vnd.maplibre-tile` (the edge compresses, the
browser inflates natively, nothing changes in Dorayaki), about 13 to 18 % off the transfer and nothing off the storage.

### Decision
The column format is set aside (hfu, 2026-11-29). Transfer compression by a Cloudflare Compression Rule for
`application/vnd.maplibre-tile` on stars (hfu, the same day); stored compression is not pursued now (it needs Martin to take compressed MLT).
Set by hfu the same evening (Compression Rules: host stars.optgeo.org and media type `application/vnd.maplibre-tile`, "Enable Zstandard",
which falls back to Brotli, then Gzip). Checked with tiles fetched under each Accept-Encoding (a query parameter added, so not from the cache):

| tile | identity | zstd | br | gzip |
| --- | ---: | ---: | ---: | ---: |
| 17/112770/52714 | 1,813,794 | 1,608,155 (-11.3 %) | 1,600,292 (-11.8 %) | 1,545,318 (-14.8 %) |
| 17/112795/52714 (forest) | 1,859,862 | 1,580,114 (-15.0 %) | 1,584,905 (-14.8 %) | 1,527,987 (-17.8 %) |
| 17/112766/52730 | 747,150 | 656,172 (-12.2 %) | 653,496 (-12.5 %) | 628,968 (-15.8 %) |
| 16/56383/26357 | 870,846 | 827,869 (-4.9 %) | 826,094 (-5.1 %) | 805,168 (-7.5 %) |
| 14/14095/6589 | 1,391,190 | 1,339,022 (-3.8 %) | 1,327,988 (-4.5 %) | 1,295,493 (-6.9 %) |

Every tile carries `Content-Encoding` now, and the demo draws them as before (the browser inflates). At the edge gzip packs these tiles 2
to 3 points better than Zstandard and Brotli (Cloudflare compresses fast, not hard), and gzip is the cheapest to inflate; Chrome sends
`zstd` in its Accept-Encoding, so it gets Zstandard as the rule stands. Preferring gzip (the rule's custom order: Gzip first) would take
the most off. hfu set the custom order Gzip, Brotli, Zstandard, Default the same evening; a request with Chrome's Accept-Encoding
(`gzip, deflate, br, zstd`) now gets gzip: 17/112770/52714 1,548,303 bytes, 17/112795/52714 1,530,619, 14/14095/6589 1,299,886
(about -15 % at z17, -7 % at z14). Copies already in Cloudflare's cache in another encoding go out of it within 4 hours (max-age 14400).

## E042: the ground, measured (2026-11-29)

### Question
hfu: settle the ground. Three demo workarounds lean on MapLibre's terrain or stand in for it: `terrainLift` (9 m per zoom below 15,
capped at 40 m, tuned by eye at Kawazu only), the camera clearance, and the 80 m near-ground margin of the tile selection (E039), with
a ground function written out separately in each consumer. Measure the terrain over Nagasaki, derive the lift from it, replace the
margin with a measured value without losing completeness, and give every consumer one ground. If the DEM itself is the problem, stop.

### Method
- Which terrain MapLibre draws: in the browser (MapLibre GL JS 6.16.0, the demo's `raster-dem`, tileSize 512), the terrain's tile
  manager at map zooms 11.5 to 18 held DEM tiles of zoom floor(Z) - 1 (its `deltaZoom` is 1; the DEM's maxzoom is 16). So every map zoom
  in [Z, Z + 1) has the same terrain, read bilinearly from the DEM of zoom Z - 1; zoom 16.6, the reference of NOTES.md 2026-11-16,
  reads DEM zoom 15.
- Samples (`npm run terrain:samples`): z17 tiles picked at random (seed 42) inside the archive's bounds, decoded, gridded in 2 m cells;
  each sampled cell gives its lowest splat (the data's ground; a roof where nothing below it returned) and its highest. Nagasaki: the
  hosted `dorayaki-nagasaki` archive (local copy), 300 tiles, 6,000 cells, 5,831 on land. Kawazu: `dorayaki-kawazu` (tile-aligned
  build), all 30 of its z17 tiles, 1,800 cells.
- `python3 scripts/measure-terrain.py`: the DEM tiles (stars' `mapterhorn-japan-bridge`, Terrarium WebP) read bilinearly at each
  sample, lowered by the demo's fixed 2 m; percentiles over the land samples (DEM z16 above 0.5 m).

### Measurements
The DEM against the data (DEM z16 - 2 m - lowest splat of the cell):

| | p1 | p5 | p50 | p95 | p99 | p99.9 | max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Nagasaki | -18.1 | -11.8 | -2.2 | -1.3 | -0.2 | +1.7 | +6.2 |
| Kawazu | -22.4 | -15.2 | -2.1 | -1.3 | -0.8 | +0.2 | +0.3 |

The DEM follows the data's ground: the median is the 2 m lowering; the long negative tail is cells whose lowest splat is a roof or a
canopy. Above the data by more than the 2 m in 0.5 % of Nagasaki's cells (up to 6 m; ground that changed since the DEM, or splats
under a structure). **The DEM is not the problem; its smoothing at low zoom is.**

terrain(Z) - terrain(16.6), metres (land samples; the measurement asked for, as NOTES.md recorded it at Kawazu):

| map zoom | DEM | Nagasaki p1 | p5 | p50 | p95 | p99 | p99.9 | Kawazu p1 | p50 | p99 | p99.9 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8.x | z7 | -67.1 | -41.2 | +0.5 | +33.0 | +53.7 | +68.1 | -101.3 | -0.5 | +106.1 | +114.2 |
| 9.x | z8 | -37.3 | -25.2 | -0.2 | +20.0 | +31.5 | +44.9 | -61.5 | +2.8 | +49.3 | +56.8 |
| 10.x | z9 | -23.0 | -15.6 | -0.3 | +12.0 | +19.3 | +27.7 | -32.6 | +1.4 | +30.8 | +40.4 |
| 11.x | z10 | -13.8 | -9.0 | -0.1 | +7.2 | +10.9 | +15.1 | -16.2 | +0.7 | +13.9 | +18.2 |
| 12.x | z11 | -7.3 | -4.3 | -0.1 | +3.9 | +5.9 | +7.9 | -6.8 | +0.1 | +6.3 | +9.1 |
| 13.x | z12 | -3.2 | -1.8 | 0.0 | +1.7 | +2.7 | +3.7 | -3.2 | 0.0 | +2.8 | +4.9 |
| 14.x | z13 | -1.4 | -0.8 | 0.0 | +0.8 | +1.3 | +2.2 | -1.3 | 0.0 | +1.3 | +2.3 |
| 15.x | z14 | -0.6 | -0.3 | 0.0 | +0.3 | +0.6 | +1.0 | -0.5 | 0.0 | +0.8 | +1.1 |

Kawazu at 12.x: -12.2 to +10.0 m over 1,800 samples, against -11.7 to +13.7 m over 64 in NOTES.md: the same terrain.

What the lift has to cover is the terrain above the data's ground, terrain(Z) - lowest splat. Its 99.9th percentile, in metres and in
pixels of the band's lowest zoom (512 px tiles):

| map zoom | Nagasaki m | px | Kawazu m | px |
| --- | ---: | ---: | ---: | ---: |
| 8.x | 65.1 | 0.25 | 111.2 | 0.44 |
| 9.x | 42.2 | 0.33 | 53.8 | 0.43 |
| 10.x | 24.2 | 0.38 | 38.3 | 0.61 |
| 11.x | 12.7 | 0.40 | 17.0 | 0.54 |
| 12.x | 6.3 | 0.39 | 7.9 | 0.50 |
| 13.x | 3.2 | 0.41 | 4.0 | 0.51 |
| 14.x | 2.0 | 0.51 | 1.3 | 0.32 |

In metres the need doubles each zoom down; in pixels it is nearly constant (the DEM's pixel is two map pixels at every zoom). Kawazu
(steeper) needs 1.1 to 1.8 times Nagasaki below zoom 12.

The data above the terrain the view sees (highest splat of a cell - terrain(Z), all cells, map zooms 12 to 17): Nagasaki p99 27 to
28 m, p99.9 33 to 34 m, max 83 m; Kawazu p99 32 to 33 m, p99.9 40 to 42 m, max 63 m.

Tour completeness (E029's `?measure=1`, the 58 s Sasebo tour on the hosted Nagasaki tileset, 632 x 817 px, `C_target` while the tour
plays):

| margin | plan | first run (tiles from the network) | second run (warm) |
| --- | --- | ---: | ---: |
| 80 m (E039) | 177 tiles, 212.6 MB | 0.765 (cold), 0.828 | **1.000** (0 s under 0.95) |
| 85 m (E042) | 177 tiles, 212.6 MB | 0.378 (cold) | **1.000** (0 s under 0.95) |

main's own bundle, the same tour: 0.996. The first runs depend on the shared line (the Nagasaki city download was running on it) far
more than on the margin; once the tiles were in the browser's cache both margins kept every wanted tile.

The lift, rendered (frame renderer, 1920 x 1080, every tile in; four views over the hills east of Sasebo: zoom 12.4 from above and at
pitch 55, 11.4 from above, 13.6 at pitch 60), pixels differing from the old rule's frame by more than 40 grey levels:

| | 12.4 above | 12.4 pitch 55 | 11.4 above | 13.6 pitch 60 |
| --- | ---: | ---: | ---: | ---: |
| lift 0 | 9.1 % | 11.5 % | 6.7 % | 13.7 % |
| 0.6 px | 3.9 % | 8.5 % | 2.0 % | 11.4 % |
| 1.2 px | 2.0 % | 5.5 % | 0.3 % | 8.6 % |

Without a lift the basemap shows through the data in dark patches (the holes of 2026-11-16). At 1.2 px the densest difference from
the old rule (a 240 px square at 3x) shows no hole: which of two overlapping splats is in front differs. In the tilted views most of
the difference is parallax: the old rule lifted 22 m (zoom 12.4) and moved everything on screen.

Also seen: in every tour run the streamer fetched the same 217 tiles about 3,700 times (main: 218 tiles, 4,044 times; 3.1 to 3.4 GB,
most from the browser's cache): a loop of eviction and fetching while the tour plays, not while the view is still. Not from this
change; not fixed here (E043 fixed it).

### Decision (D32, approved by hfu on 2026-11-30)
- The lift is **1.2 px of the current zoom** (`terrainLift(zoom, lat)`; `?lift=<px>`), continuous in the zoom, no cap, no cut-off at
  zoom 15. It covers the 99.9th percentile need of every measured band in both regions at the bottom of each band (1.2 px there), and
  at its top (0.6 px of the band's own pixels) every band but Kawazu's 10.x (0.61 px), where it covers the 99.5th. **One global rule
  serves both regions**: the need in pixels is nearly the same; in metres it is not, which is why a rule in metres per zoom had to be
  tuned per region. The old rule lifted 2 px at zoom 12.5 (22.5 m; 13.6 m now).
- The near-ground margin is **85 m**: the highest data above the terrain measured (83 m), not a percentile; E039's hole came from cutting
  at 40 m, which is the 99.9th percentile here.
- One ground (`demo/src/ground.ts`) for the tile selection, the tour's plan, the shot player, the frame renderer and the camera clearance.
- Open: with pitch, MapLibre draws the far terrain from coarser DEM tiles than the centre's, and the lift is one value for the view;
  lifting each splat by its own distance (in the shader) would follow the terrain's level of detail. And the fetch loop above.

## E043: a tour fetched its tiles over and over; each tile once (2026-11-29)

### Question
While a tour plays with `?mixed=1`, the streamer fetched the same tiles again and again (E042: 217 tiles about 3,700 times over the
Sasebo tour, 3.1 to 3.4 GB, most from the browser's cache); a still view did not. Why, and can a tour fetch each tile once?

### Cause
Two holes between E029's route scheduler and the streamer's cache (`cache: 64`), each making a fetch loop:

1. `nextRequests` walked the whole plan in deadline order and asked again for every tile not held, including tiles the camera had
   passed long ago. `keptTiles` no longer protected those, so the cache dropped one as soon as it arrived (beyond 64 tiles the oldest
   unprotected go) and the next tick, 100 ms later, asked for it again: 6 loads in flight, all the time, for tiles nobody wanted.
2. Protected tiles counted against the 64. A tour protecting more than 64 tiles (the window ahead holds 120 MB) left no room at all, so
   a tile the 1.5 and 3 s look-ahead (`prefetchViews`) fetched outside the plan was dropped on arrival and fetched again by the next
   look-ahead, half a second later.

The progressive hand-over and `refresh` on the DEM's `sourcedata` were not involved: they ask for the view's own set, which is held.

### Change
- `nextRequests` skips a tile last wanted more than `behind` seconds ago (2 s, the window `keptTiles` keeps).
- The cache counts only unprotected tiles: `cache` tiles are kept beside the protected ones, the oldest unprotected going first.
- Tests: `nextRequests` leaves a tile the tour is done with; the scheduler run against a real streamer (200 tiles, cache 64, 6 in
  flight, the 100 ms tick) fetches each tile once (it fetched them again and again before); a prefetched tile stays beside more
  protected tiles than the cache holds.

### Measurement
The Sasebo tour (`/demo/?fixture=nagasaki&measure=1&shots=sasebo`; now 146 s, its track played at `time_scale` 1) on the hosted Nagasaki
tileset, 632 x 817 px, browser cache warm, `dorayaki.e028`:

| | fetches | tiles | most fetches of one tile | bytes fetched | `C_target` mean / min while playing | seconds under 0.95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| main | 8,427 | 212 | 386 | 6.98 GB | 1.000 / 0.758 | 0.25 |
| `nextRequests` only | 233 (after 72 s) | 212 | 5 | | 1.000 / 1.000 | 0 |
| both | **212** | 212 | **1** | 0.19 GB | **1.000 / 1.000** | 0 |

The plan: 184 tiles, 206 MB; the 28 tiles beyond it are the look-ahead's. A first visit (tiles from the network) was not measured here.

### Decision
Keep both. A tour fetches each tile once.

## E044: Director plan v0 and the whole tour linter (2026-11-30)

### Question
director.md's Translation step 1: can a tour be compiled from a plan (purpose, subject, framing in screen terms, motion, timing) and
checked before it plays, so that a plan that fails is never shipped? First the linter had to be complete (clearance and data edge beside
E028's tile demand), and every existing tour had to go through it.

### Step 1: the linter
`npm run lint:tour` (the same command as `measure:tour-demand`, extended; frame checks in `demo/src/tour-lint.ts`, no DOM):

- every 0.1 s of the player's own timeline the camera is placed as MapLibre places it (`cameraModel`);
- **clearance**: the camera's height above the ground under it, the ground being the demo's (`groundOf`, D32) over MapLibre's terrain
  as E042 found it (`scripts/dem-terrain.ts`: the DEM tile of zoom min(16, floor(Z) - 1), bilinear, lowered 2 m; far points read at
  the coarser zoom MapLibre draws them at, `effectiveZoom`). Below 0 m an error, below 15 m a warning (the demo's `?clearance=`
  would lower the pitch while playing), unknown ground a warning (not safe);
- **data edge**: the look-at point on land without data is an error; less than half of the frame's land with data is a warning (a 9 x 7
  grid of screen rays, within 20 km). Data is a z17 tile of the tileset. The sea is not missing data (no splats on water): points whose
  finest DEM is at most 0.5 m above sea level are left out and counted apart. The first version counted the sea as missing data: 7
  look-at errors on shipyards, 8 of their 9 points at DEM 0 m.

Every tour in `demo/shots` on the Nagasaki tileset's tiles, 1280 x 800, 2.4 MB/s:

| tour | duration | tiles wanted | lowest clearance | errors / warnings | full-EDF wait |
| --- | ---: | ---: | ---: | ---: | ---: |
| sasebo | 145.6 s | 299 (269.3 MB) | 54.6 m | 0 / 0 | 84.4 s |
| sasebo-e031b, b2x, b3x | 105.9, 71.9, 60.6 s | 292 (263.3 MB) | 58.9 to 59.0 m | 0 / 0 | 84.6 s |
| sasebo-e031c, e032b | 105.9 s | 303 (269.6 MB) | 123.2 m | 0 / 0 | 88.4 s |
| sasebo-e032a | 105.9 s | 308 (268.9 MB) | 123.2 m | 0 / 0 | 86.2 s |
| sasebo-pois | 490.1 s | 1,428 (1,274.3 MB) | 87.8 m | 0 / 2 (0.2 s each) | 104.2 s |
| shipyards | 953.2 s | 3,529 (3,420.7 MB) | 54.7 m | **2** / 9 | > 600 s |

No tour came near the ground. The stop condition of the brief fired on shipyards: for 651.6 to 654.6 s and 659.6 to 664.8 s the camera
looked at land without data near 33.05 N 129.76 E. The cause is a hole in the data, not the tour's height: in the 01JE tileset five z17
tiles over land have no splats, three on the Hario side of the wide strait (112776/52769 to 52771, hills to 48 m) and two on the Saikai
side east of the narrows (112780/52773 and 52774, to 39 m). The leg from the narrows (N1) to E1 crossed the Saikai hole, and the gaze,
600 m ahead, rested on it. Whether these sheets are missing from Open Nagasaki itself was not checked.

hfu chose to fix shipyards first. E1 moved from 129.7625, 33.0484 to 129.7680, 33.0470, over the sea south-east of the hole; the leg
now passes its north-east corner over the water. Shipyards then: 969.2 s (16 s longer), 3,703 tiles (3,751.0 MB), lowest clearance
54.7 m, **0 errors**, 9 warnings: the Hario hole in the frame (43 % of the land with data, 620 to 623 s), a moment over the bay
(0 %, 171.4 to 172.6 s, not looked into) and the turn after the new E1 (0 to 10 %, 678 to 688 s, the camera looking at the sea with
only the hole as land in the frame). The linter does not yet say how many rays met land, so a 0 % of a few rays reads like a 0 % of many.

### Step 2: Director plan v0
`demo/src/director-plan.ts` (no DOM) and `npm run plan:compile`. A plan is pure data (`demo/plans/sasebo-harbour.json`):

- `subjects`: a name and a footprint ring given by hand (a scene index comes later), optionally a look-at point (default: the centroid);
- `beats`: `purpose` (words, copied to the shot's `intent`), `subject`, `framing` (`fill`: the share of the frame the footprint takes,
  the larger of width and height; `pitch_deg`, default 70, framing B; `from`: `"sea"` or a bearing), `motion` (`hold` or `dolly`),
  `timing` (`duration_s`; a dolly's is planned);
- `defaults`: pitch, side and `max_ground_flow` (0.5 per second).

The compiler solves each framing into metres: the distance by bisection on the zoom until the projected footprint (`cameraModel`, the
same camera as the linter's) has the asked fill; `from: "sea"` tries every bearing 5 degrees apart, each with its own distance, keeps
those whose camera stands over the sea, and takes the middle of the longest run of bearings whose line of sight is the most sea (not
bearing + 180, director.md). One subject seen from one side keeps one bearing for the whole plan; a dolly keeps the bearing and pitch of
the beat before it. Its duration is the shortest that keeps the ground flow (speed over height, director.md's comfort limit) under the
limit with the player's easeInOut: T = 3 |ln(d1/d0)| / (0.5 cos pitch). Diagnostics name the plan's layer (subject, framing, motion,
timing). With `--lint <tileset dir>` the compiled script goes through the linter and is written only if the linter passes.

A first try limited the dolly's rate of scale (d'/d) to 0.5 per second instead: 2.8 s, a peak of 890.7 m/s, 1.4 per second of ground
flow at 70 degrees. The flight log showed it; the document's measure (speed over height) is what is used.

"Show Sasebo harbour from the sea", the harbour's footprint by hand (the inner harbour and its quays from Shinminato to Tategami), three
beats (hold the whole harbour at fill 0.9 for 6 s, dolly in to fill 1.8, hold 5 s), as first compiled with the look-at at the
footprint's centroid (candidate A below):

| beat | bearing | range | height | camera | duration |
| --- | ---: | ---: | ---: | --- | ---: |
| hold, fill 0.9 | 5 | 2,400 m | 821 m | 129.71483, 33.13629 (sea) | 6 s |
| dolly to fill 1.8 | 5 | 1,519 m | 520 m | 129.71560, 33.14369 (sea) | 8.1 s (planned) |
| hold, fill 1.8 | 5 | 1,519 m | 520 m | the same | 5 s |

The linter passed it (0 errors, 0 warnings), so it was written. A plan aimed at the Saikai hole
(look-at 129.7600, 33.0488) compiled (the camera over the sea at bearing 285) and was refused by the linter (the look-at on land without
data for all 4 s): nothing written.

### Step 3: against the hand-written shipyards tour

| | shipyards (by hand, E036 to E038, after E1) | sasebo-harbour (compiled, B) |
| --- | ---: | ---: |
| camera path | about 39.8 km (41.1 m/s mean) | 0.73 km |
| duration | 969.2 s | 16.1 s |
| tiles wanted | 3,703 (3,751.0 MB, 3.9 MB/s) | 97 (59.8 MB, 3.7 MB/s; 39.6 MB in the first second, a cut) |
| full-EDF wait at 2.4 MB/s | > 600 s | 19.8 s |
| lowest clearance | 54.7 m | 754.5 m |
| peak speed, acceleration, bearing rate (flight log) | 208.1 m/s, 55.1 m/s2, 10.2 deg/s | 418.5 m/s, 362.7 m/s2, 0 deg/s |
| linter | 0 errors, 9 warnings | 0 / 0 |
| written | waypoints, heights and speeds by hand, in a Python generator | 3 beats; distances, bearing, duration solved |

The two are not the same kind of tour: shipyards is a long flight on tracks; the plan is one subject held and approached. What the
comparison shows is that the compiled plan states its intent in screen terms and gets its metres, side and speed from the data and the
limits, while every number of shipyards was chosen by hand and checked by looking. The dolly's peak speed and acceleration are higher
than any of shipyards' because the camera is high (the ground flow, not the speed, is what is limited).

### Rendered candidates (the visual choice)
Rendered in the demo at the compiled views (`data/e044/harbour-candidates.jpg`, not in the repository): with the look-at at the
footprint's centroid (A, as compiled), the centroid lies on the water, so the frame is mostly water, the quays in its top third, and at
fill 1.8 the city leaves the frame. With the look-at on the north quays (B, 129.7200, 33.1610, given in the plan's `look_at`), the same
fills put the quays and the town in the middle of the frame and the Tategami yard on the right (bearing 10, 2,934 and 2,206 m, dolly
5.1 s). A footprint that is mostly water frames the water: the look-at of a harbour belongs on its quays.

hfu chose B (2026-11-30). The plan now gives the look-at by hand (`look_at` of the subject; a rule for it waits for the scene index:
the land's centroid of a harbour, whose quays surround the water, lies on the water too). Recompiled and linted
(`demo/shots/sasebo-harbour.json`): 16.1 s, 97 tiles (59.8 MB), full-EDF wait at 2.4 MB/s 19.8 s, lowest clearance 754.5 m, 0 errors,
0 warnings, at least 94 % of the frame's land with data; the dolly's peak ground flow about 0.48 per second (418.5 m/s at about
870 m). The quay point itself counts as sea in the linter (its DEM is at most 0.5 m above sea level).

| beat | bearing | range | height | camera | duration |
| --- | ---: | ---: | ---: | --- | ---: |
| hold, fill 0.9 | 10 | 2,934 m | 1,003 m | 129.71486, 33.13661 (sea) | 6 s |
| dolly to fill 1.8 | 10 | 2,206 m | 754 m | 129.71614, 33.14266 (sea) | 5.1 s (planned) |
| hold, fill 1.8 | 10 | 2,206 m | 754 m | the same | 5 s |

### Not done
- The render mode (`?render=`, E039) stalls before the first frame on this branch and on main's site; not diagnosed. The stills above
  were taken in the normal demo.
- The scene index, revisions in words and the language model (out of scope).

### Decision (proposed: D33)
The plan's shape above, and: a plan that fails the linter is not shipped (`plan:compile --lint` writes nothing then).
## E045: adding a stage, tried on Nagayo alone (2026-11-30)

### Question
D26 grows the prefecture tileset `dorayaki-nagasaki` stage by stage in one work area; D28 brings every survey project to the
Sasebo-Saza colors. Before the large Nagasaki-city stage (695 sheets), does the whole procedure of adding a stage work end to end on
the small Nagayo stage (29 sheets, the project `nagayo-chou`): the color statistics of a new project, a build with the production
recipe and color matching, and the addition to the 01JE work area? What does it cost at Nagasaki city's size?

### Color statistics of a new project
- `npm run color:stats` over the whole index would sample every project whose zips are on disk (Nagasaki city, Isahaya-Omura,
  Togitsu and Tsushima by now) and could resample the 01JE projects. New `--extend <table.json>`: the projects of that table are kept
  as they are (byte for byte; checked: all four 01JE projects and all 994 sheet entries equal) and only the missing ones are sampled;
  `--projects nagayo-chou` limits it to the new project.
- The sampler takes sheets of 20 to 300 MB of LAS. Nagayo (2022 survey, about 20 points/m2, twice 01JE's density) has 6 of its 29
  sheets in that range, all on the project's edge: ground L 77.3, raised 49.2. With `--max-mb 500` (27 sheets eligible, 12 sampled
  across the project): ground L a b 66.1 -5.1 -1.6, raised 50.3 -6.3 -5.7, all 51.5 -6.2 -5.3; 74 s. The edge sample would have
  darkened the ground 11 L too much; the run with 500 MB is the table used (`color-match-01je-nagayo.json`). Nagasaki city has the
  same density (165 of 695 sheets under 300 MB, 582 under 500 MB): use `--max-mb 500` there too.
- **Bug found**: the builder looked up a sheet's project by the LAS file name without `.las`. Nagayo, Nagasaki city and Togitsu name
  their files `01ke5811_org.las`, Hirado-Matsuura `01JE0011_org.las`, so those sheets were never matched; nothing warned. This is why
  the two Hirado-Matsuura sheets of 01JE were "left as they are" (their scatter records `colorProject: null`), not missing statistics.
  `sheetCode` now takes the leading map sheet code in capitals (test added). The two 01JE sheets stay unmatched in the work area until
  rebuilt; a rescatter writes the same shard names, so their tiles must be marked stale by hand (remove their `done` markers).

### Builds (aalto, Apple M1, 8 GB; 3 workers; work area and output on the external SSD)
Production recipe of `produce:opennagasaki` (D21, D24, D29, D30, D31). Nagayo: 29 sheets, 464 M points, LAS 11 GB unzipped.

| build | scatter | tile jobs | gather (with z12 to z6) | total | archive |
| --- | ---: | ---: | ---: | ---: | ---: |
| Nagayo alone, matched | 219 s | 427 s | 22 s | 675 s | 446,911,432 B |
| Nagayo alone, not matched | 72 s | 417 s | 21 s | 517 s | 446,685,706 B |
| 01JE work area + Nagayo (INCREMENTAL=1, matched) | 266 s (unzip from the HDD included) | 361 s | 624 s | 1,490 s | 18,601,670,254 B |

- Nagayo tiles: z17 346 (368 MB, mean 1.06, max 2.00 MB), z16 102 (49 MB), z15 31 (22 MB), z14 12, z13 5, z12 to z6 11 tiles.
  Scatter records: all 29 sheets `colorProject: nagayo-chou, colorMatched: true`.
- The addition: a copy-on-write clone of the 01JE work area (`cp -cR`, 22 s, no space; the production area `nagasaki` and
  `out/nagasaki` were only read) and of its z17 tiles, the codes file appended with Nagayo's 29 codes. No 01JE tile was found stale
  (no D26 line); only Nagayo's 346 tile jobs ran. Every Nagayo tile z13 to z17 is byte-identical to the alone build, every 01JE tile z13
  to z16 to the hosted build: 14,145 tiles (z6 to z17), z17 10,245 tiles 16.30 GB.
- The gather is not incremental: it re-encodes every lower-zoom tile from all pieces and builds the pyramid on every run (624 s here),
  and the archive is written whole (about 4 min for 18.6 GB).

### Colors
Mean Lab of splat colors (area weighted) over z16 tiles:

| | L | a | b | dE to 01JE |
| --- | ---: | ---: | ---: | ---: |
| 01JE, all 232 z14 tiles | 30.0 | -5.3 | 2.0 | |
| 01JE, central Sasebo (58 z16 tiles) | 30.1 | -5.0 | 2.4 | 0.5 |
| Nagayo, matched (102 z16 tiles) | 30.8 | -5.7 | 2.9 | 1.3 |
| Nagayo, not matched | 48.6 | -6.7 | -5.7 | 20.2 |

In the demo (same camera, zoom 15.6, pitch 55) unmatched Nagayo is white and blue, like an overexposed, hazy photograph. Matched, it
has the dark greens and grey roofs of Sasebo; from afar (zoom 9.4, z9 tiles) it sits beside Saikai and Sasebo in the same tone.
Screenshots: `/Volumes/dorayaki/data/e045/view-*.jpg` (not in Git). Nagayo does not touch 01JE, so **no seam between stages could be
checked**; the next stage (Nagasaki city) borders Nagayo and is from the same 2022 survey (`data/20220330/`).

### What adding a stage needs, and costs at Nagasaki city's size
Works as designed: append the stage's codes to the codes file, `color:stats --extend` for the new project, run
`produce:opennagasaki` with `INCREMENTAL=1` in the same work area. Missing or open:
1. **Recipe drift**: the ledger records each tile's shard files, not the recipe. The 01JE z17 tiles in the work area predate D31 (no
   2.0 MB cap: max 5.95 MB), Nagayo's have it; after a recipe change the old tiles stay as they were unless their `done` markers are
   removed (01JE's tile phase: about 5.5 h).
2. The lower zooms and the pyramid are rebuilt whole on every run (624 s at 01JE plus Nagayo, growing with the area); the archive is
   rewritten and uploaded whole.
3. In `INCREMENTAL=1` the inputs listed in the manifest are `<code>.las`, not the real `_org` names (cosmetic; the scatter records hold
   the real path).

Arithmetic for Nagasaki city (220 GB of LAS, 01JE 215 GB; at Nagayo's points per GB about 11.9 G points, 01JE 12.0 G): scatter about
1.5 to 2 h (01JE matched 5,233 s), tile jobs about 4.5 to 5.5 h (01JE 15,814 to 20,231 s), gather and archive about 30 to 40 min,
work area +190 GB of shards (01JE 192 GB), archive about 35 GB. Uploading the whole archive is then 1.7 to 4 h at the rates seen
(9.1 GB in 26 min, 9.3 GB in 73 min): the largest cost of each addition after the tile jobs.

### Decision
None by this experiment; the procedure is proven up to the archive (nothing uploaded). Kept in the code: `color:stats --extend
--projects --min-mb --max-mb`, the `sheetCode` fix, and the report of `produce:opennagasaki` now lists z6 to z12. Open for hfu: rebuild
01JE's z17 under D31 (and the two Hirado-Matsuura sheets) before or with the Nagasaki-city stage.

## E046: the shipyards tour as a director plan: orbit, travel, crane (2026-11-30)

### Question
director.md's next step after E044 (hfu, 2026-11-30): mature the camera planning on the established shipyards tour before the scene
index. Can the hand-made shipyards tour (demo/shots/shipyards.json, E036 to E038: three joined tracks and a crane) be written as a
director plan, compiled, and come out at least as good by the linter and the flight log? And which vocabulary does it need? hfu asked for
a tour that uses the vocabulary richly (moving from subject to subject, orbiting, travelling along a route), reached by many loops of
prototype and measurement.

### What was added
Director plan v1 (`demo/src/director-plan.ts`), on top of E044's hold and dolly:

- `orbit` (`sweep_deg`, positive clockwise): round the subject at the framing's height and stand-off. The start side is explicit
  (`from`), or the side a travel arrives from, or set so the orbit ends looking out along the next travel's first leg, or over the sea.
  When a travel follows, the sweep changes by the least angle that ends the orbit facing the way out. After a hold, dolly or crane on the
  same subject it starts where that beat left the camera. The speed is planned: `max_bearing_rate_dps` (default 3 degrees per second).
- `travel` (`via` places, `look_on_the_way`): from the orbit before to the orbit after, through named `places`. A place may fix the
  camera's height (`height_m`), slow the pace (`max_ground_flow`), or be gone `round` once. Other heights are the highest DEM ground on the
  legs either side plus `clearance_m` (default 100 m); the speed at each point is the ground-flow limit times the height over the
  ground. The joints are computed: the travel starts where the orbit before ended and ends where the orbit after starts.
- `crane` (`framing.height_m`): rise or sink over the subject, its duration from the ground-flow limit as a dolly's is.
- A hold without a fill rests where the beat before left the camera.
- `framing.fill_by: "width"`: fill measured by the frame's width only (below).

The player (`demo/src/shot-player.ts`) gained two things:

- a track's `lead_end_m` (the look-ahead changes linearly from `lead_m`, so a travel can join two orbits of different radii);
- a track's `look_at.alt` (the look-at height from the script, so both sides of a joint take their heights from one source).

It also lost a defect: the offset that points of interest put on the gaze now fades out over a track's first and last 3 s.

### Loops (each measured with `npm run lint:tour` over the 01JE tileset and `npm run measure:flight`; data in `data/e046/`)

1. **i1, the hand tour reproduced**: orbit, travel (with the tower as a round inside it), orbit, crane. The fills were calibrated to the
   hand radii (600 m, 420 m). The joints came out at the hand tour's points to the metre.
   - Two findings. First, at a low oblique view (pitch 80 to 85 degrees) the frame-height share of a footprint is set by its near edge
     and hardly follows the distance: for the Oshima yard, fill 2.6 to 3.4 moved the range only from 805 m to 733 m. Fill by width
     follows it (fill 0.5 to 1.5: range 1,909 m to 823 m), hence `fill_by: "width"`.
   - Second, the Oshima subject is the line of cranes, not the whole yard: with the yard's footprint the cranes needed fill 4.5.
   - Second defect: a joint jumped (acceleration 728 m/s², jerk 14,541 against the hand's 55 and 1,040). The orbit took its height over
     the DEM under the camera, the travel over the subject (-12 m at the Oshima quay). Fixed with path heights at the subject's ground and
     `look_at.alt`.
   - The camera still ended 7 m high: the player's corner rounding blends heights across a vertex even where the corner is straight.
     Fixed by a point 1 m before the joint at the joint's height (i1b: acceleration 34 m/s²).
2. **i2, the tower as a subject** (travel, orbit, travel). Three joint defects found and fixed in turn:
   - the hotel, a point of interest still in reach as the travel ended, pulled its last look-at 290 m off the tower (look-at 2,901 m/s);
     fixed in the player, the gaze offset fading out at both ends;
   - the tower orbit started on the side facing the way out, and the travel overshot and turned back (bearing 48, then 432 degrees per
     second). Fixed: an orbit after a travel starts on the side it arrives from, and the look-ahead goes from one orbit's radius to the
     next's (`lead_end_m`) instead of forcing every orbit to the first one's radius;
   - a full turn ending away from the exit put a corner at the tower, rounded off, and the next travel's first look-at landed 14 m off (a
     2 degree jump). Fixed: the sweep ends facing the way out (-360 became -338).
3. **i3, the vocabulary at full**: hold and dolly on the Sasebo yard from the sea, the orbit on from there (-291 degrees, the long way),
   travel, the tower orbit, travel, the Oshima orbit, a hold, the crane, a hold. Ten shots, no cut. Stills from the frame renderer at nine
   moments (`data/e046/stills-i3.jpg`, the live 40 MB budget):
   - the beats read as meant; the Sasebo and Oshima orbits and the hotel pan are the strongest;
   - weaker: between the Hario towers the camera is low over coarse land splats, and on the arrival at Oshima the cranes sit at the top
     edge of the frame.
   - All 8 linter warnings were one place, the 01JE data hole east of the Saikai bridges (NOTES.md, 2026-11-30), looked at during the right
     turn there.
4. **i4, the route past the hole**: i3 without the detour east of the bridges and the turn (straight from the narrows over Saikai). This
   is `demo/plans/shipyards.json`, compiled through the linter gate (D33, proposed) into `demo/shots/shipyards-plan.json`.

| Tour | Shots | Duration | Tiles (MB) | Lowest clearance | Linter | Bearing max | Accel max | Jerk max |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hand (shipyards.json) | 4 | 969 s | 3,703 (3,751) | 54.7 m | 0 errors, 9 warnings | 10.2 deg/s | 55.1 m/s² | 1,040 m/s³ |
| i1 (reproduction) | 4 | 1,042 s | 3,773 (3,855) | 54.7 m | 0, 8 | 10.4 | 727.8 (joint) | 14,541 |
| i1b (joint fixed) | 4 | 1,042 s | 3,778 (3,862) | 54.7 m | 0, 8 | 10.4 | 41.7 | 761 |
| i2 (tower as a subject) | 6 | 1,064 s | 3,605 (3,669) | 54.7 m | 0, 10 | 14.0 | 42.0 | 761 |
| i3 (full vocabulary) | 10 | 1,110 s | 3,743 (3,792) | 54.7 m | 0, 8 | 14.0 | 48.6 | 912 |
| i4 (past the hole) | 10 | 1,078 s | 3,568 (3,658) | 54.7 m | 0, 0 | 14.0 | 48.6 | 912 |

The lowest clearance, 54.7 m, is the hotel pan's 55 m, given by hand in both. Flight-log peaks of i2 to i4 are after their fixes; a
full-EDF fetch on an 8 MB/s link needs about 6.5 s of waiting before playing for every one of them.

### What it shows
- The hand tour's shape needed three motions (orbit, travel, crane) and the joints between them; with those the plan reproduces it and
  the compiler, not the author, keeps every joint continuous (tests: camera height within 0.5 m and bearing within 1 degree across each
  joint, also with the subject's ground away from the ground under the camera).
- Every defect found was at a joint, and each was invisible in the plan: heights from two sources, corner rounding across a joint, a
  point of interest in reach at the end of a track, an orbit starting on the far side of its arrival. Five fixes went into the compiler
  and two into the player; the flight log found them all (acceleration, look-at speed, bearing rate), the linter none.
- The heights the compiler chose (DEM ground plus 100 m) gave the same lowest clearance as the hand tour; only the hotel pan, the gap
  between the Hario towers and the strait keep heights by hand (intent: low). Structures are not in the DEM: the Hario towers (194 m)
  were cleared by the hand-given 125 m path between them, not by the rule.
- The linter's data edge now steers the route: one change of route removed every warning.
- Not measured: whether i4 looks better than the hand tour in motion (a video of both), and the comfort of 14 degrees per second at the
  hotel (under the 15 of director.md, above the hand's 10.2).

### Decision
Proposed, not decided: the shipyards tour is kept as a plan (`demo/plans/shipyards.json`), its compiled script beside the hand one
(`demo/shots/shipyards-plan.json`, `?fixture=nagasaki&shots=shipyards-plan`). The hand tour stays the default until hfu has seen both.
Kept in the code: orbit, travel, crane, the continuing hold, `fill_by`, `lead_end_m`, `look_at.alt`, the gaze offset's fade at the ends.
Next: the weak moments the stills showed (the Hario towers, the arrival at Oshima) as framing rules rather than hand heights; then
revisions in words (director.md step 3) on this plan.

## E047: one AHN tile end to end, and UTM zones in the builder (2026-11-30)

### Question
documents/world.md ranked "one AHN tile from GeoTiles, end to end" first among sources outside Japan: the densest colored national source (AHN5
re-published by GeoTiles, TU Delft, with RGB from aerial photos). Can it go through the unchanged builder with only a CRS addition, and what
does a dense, colored, foreign city cost and look like? (hfu's go-ahead for the download, 2026-11-30.)

### Change: UTM zones (commit 2df72ae)
`src/geodesy/transverse-mercator.ts`: the Gauss–Krüger inverse of `jprcs.ts` with origin, scale factor and false origin as parameters; a JPRCS
zone (1 to 19) is one preset, a UTM zone (`utm31n`, `utm55s`) another. `TileFramer` and `build:tiled` take either as `<zone>`. Tested against
PROJ (cs2cs, EPSG:25831 and EPSG:32755) to 1e-8 degrees; a framer test places 200 UTM points in their z17 tiles to under 5 mm. JPRCS output is
unchanged (same arithmetic). Other CRSs go to UTM in a PDAL step first; Dorayaki reads no CRS from the file.

### Input
GeoTiles AHN5 sub-tile `37HN1_09` (Rotterdam: Kop van Zuid, the Erasmus Bridge, the Maas), `https://geotiles.citg.tudelft.nl/AHN5_T/37HN1_09.LAZ`,
176,232,768 B (Content-Length matched), LAZ 1.4 point format 8, RD New + NAP; 1,040 x 1,290 m (1.34 km², 25 m overlap included), 22,215,059
points (16.6 points/m² including the river), classes 1: 5,961,731, 2: 9,996,141, 6: 5,704,826, 9: 18,527, 26: 533,834.
Downloaded at about 120 KB/s (about 11 minutes). Files under `/Volumes/dorayaki/data/world/ahn5-37HN1_09/` (not in Git).

- **Found: GeoTiles' RGB is 0 to 255 in the 16-bit fields** (Red 24 to 255, mean 127). The builder takes the top 8 bits (`r16 >> 8`), so every
  splat would have been black. The PDAL step multiplies by 256 (`filters.assign`). Any source must have its color range checked before a build,
  like 3DEP's constant color (world.md).
- PDAL 2.10.2: `readers.las` -> `filters.reprojection` to EPSG:25831+5709 (UTM 31N, NAP kept) -> `filters.assign` (RGB x 256) -> `writers.las` 1.2
  point format 3, 1 mm scale: 33 s, 755,312,491 B.

### Build (aalto, 4 workers, the production recipe of `produce:opennagasaki`: D21, D24, D29, D30, D31; no color matching)
`npm run build:tiled -- ahn-rotterdam utm31n data/world/ahn5-37HN1_09/37HN1_09-utm31n.las --workers 4`: **27 s** wall, 478 MB peak RSS,
103 points clamped at tile edges (of 22.2 M). Archive `dorayaki-ahn-rotterdam.pmtiles` 32,572,970 B.

| zoom | tiles | splats | bytes |
| ---: | ---: | ---: | ---: |
| 17 | 48 | 1,882,189 | 22,590,009 |
| 16 | 20 | 576,431 | 6,918,731 |
| 15 | 6 | 187,989 | 2,256,336 |
| 14 | 2 | 50,954 | 611,604 |
| 13 | 1 | 12,049 | 144,666 |
| 12 to 6 | 7 | 4,078 | 49,475 |

- z17: 11.8 points a splat; the largest tile 1.17 MB, none near the D31 cap (2.0 MB). The 24 z17 tiles with all eight neighbours present
  average 0.57 MB (521 B to 1.17 MB; the river has almost no points). The z17 tile here is 188.6 m on a side (52°N).
- Per km² of the sub-tile: z17 16.8 MB, all zooms 24.3 MB (1.44 times z17; 01JE's 1.14 is over a much wider area, where edge tiles weigh less).

### Look (the demo, `?fixture=ahn-rotterdam`, a local entry in `EXTERNAL_TILESETS`)
- In position and in 3D: the Kop van Zuid towers stand with their facades as walls; the Erasmus Bridge shows its deck, the pylon, the stay
  cables and the bascule span over open water. Screenshots `/Volumes/dorayaki/data/world/e047/view-{towers,bridge,facade}.jpg` (not in Git).
- Facades close up are rows of separate discs, one per scan line, with dark gaps between them: the sides of tall buildings are sampled far more
  thinly than roofs and ground by a nadir scan.
- Colors are pale, white and cyan, like unmatched Nagayo in E045 ("an overexposed, hazy photograph"). Walls carry the color painted from a
  nadir photo. Neither color matching nor a look change was tried.
- No basemap features were visible behind the data in these views; not looked into.

### Decision
Retain the UTM zones: they took a foreign source through the builder with no other code change, in 27 s for 1.34 km². The source check
(color range) belongs in the PDAL step of each source, not in the builder. Not decided: how to color foreign sources (matching to a reference,
as E033, or a look per tileset), and whether facades need anything beyond what the scan gives. Nothing is hosted.

### The whole sheet 37HN1 (2026-12-03, hfu: a CPU-heavy run while agent credit is short)
All 25 GeoTiles sub-tiles `37HN1_01` to `_25` (6.1 GB of LAZ, one at a time, resumable, each checked against Content-Length: about 1 hour,
against about 120 KB/s on 11-30). The sub-tiles overlap (their headers reach 20 m past a 1,000 x 1,250 m cell), so PDAL crops each to its
cell (`filters.range`, half open, in RD New) before the same steps as above: 25 files, 24 GB of LAS, about 20 minutes. 739,076,836 points
over 31.25 km² (5 x 6.25 km of cells, water included).

`build:tiled -- ahn-37hn1 utm31n <25 files> --workers 3`: **758 s** wall, 1.40 GB peak RSS, 949 z17 tile jobs, archive **912,013,061 B**.

| zoom | tiles | splats | bytes |
| ---: | ---: | ---: | ---: |
| 17 | 949 | 57,205,278 | 686,537,315 |
| 16 | 258 | 12,132,980 | 145,615,876 |
| 15 | 69 | 4,960,464 | 59,530,948 |
| 14 | 20 | 1,270,052 | 15,242,184 |
| 13 to 6 | 16 | 422,208 | 5,067,741 |

- 12.9 points a z17 splat. The 812 z17 tiles with all eight neighbours average 0.79 MB (median 0.83); 14 tiles reach the D31 cap (2.0 MB).
- 22.0 MB/km² at z17 and 29.2 MB/km² for all zooms (1.33 times z17), above the single sub-tile's 16.8 and 24.3. At 29 MB/km² the
  Netherlands' land (about 34,000 km²) would be about 1.0 TB (arithmetic; this sheet is a city with a river, not farmland).
- In the demo (`?fixture=ahn-37hn1`, local) the centre of Rotterdam shows in 3D across the Maas, with the same pale colors
  (`/Volumes/dorayaki/data/world/e047/view-37hn1.jpg`). Seams between the cropped cells were not looked for closely. Nothing is hosted.

## E048: one Hong Kong LiDAR sheet end to end, colored by class (2026-11-30)

### Question
documents/world.md proposed one CEDD 2020 sheet as the point-cloud arm of ghk (hfu, 2026-11-30): does Hong Kong go through the builder with
nothing beyond E047's UTM zones, and what does a dense high-rise sheet look like?

### Getting the data (hfu by hand; the CAPTCHA and the acceptance of the terms are hfu's)
The CEDD Spatial Data Portal (`sdportal.cedd.gov.hk`): user type "Other Non-Government/ Private Party", CAPTCHA, sheet `11-SW-8B` (Central:
the IFC towers, the Central piers, the waterfront roads), product 2020 > LAS > All Data (282.79 MB listed), the portal's terms accepted
(documents/world.md has them). The order (`POST /webapi/submit`) returns an id and the page downloads `/webapi/download/download-<id>.zip`.
In the app's built-in browser pane two orders produced no file, and the link then answered 410 Gone; in Brave the third order downloaded:
`lidar-11-SW-8B.zip` 126,352,345 B, holding the LAS (296,528,447 B), the survey's metadata (HTML) and the terms (PDF).
Files under `/Volumes/dorayaki/data/world/hk-11-SW-8B/` (not in Git).

### The file
`11SW8B(e833n816,e834n816).las`: LAS 1.4, **point format 6 (no RGB)**, 0.01 m scale, TerraScan, **no CRS record** (global encoding 0). 9,884,269
points over 833,750 to 834,500 E, 816,200 to 816,782.71 N (HK 1980 Grid; the sheet is 750 x 600 m, the data stops at the harbour), heights -2.28
to 421.68 m (HKPD; Two IFC is about 412 m). About 22 points/m² over the 0.44 km² with data. Classes: 1 unclassified 1,926,906; 2 ground 2,480,867;
3 low vegetation 5,286; 4 medium vegetation 511,185; 5 high vegetation 189,297; 6 building 4,770,728 (no class 9 in "All Data", although the
portal lists a Water file of 8.99 MB). The metadata states ±0.1 m vertical on flat open terrain, ±0.3 m horizontal (95 %), HK 1980 Grid and
HKPD with a project-specific geoid model; contractor Ambit Geospatial Solution Limited, contract GE/2018/37.

### Conversion and build
PDAL: `readers.las` with `override_srs` EPSG:2326 -> `filters.reprojection` to EPSG:32650 (WGS 84 / UTM 50N; PROJ's Helmert, stated at 1 m)
-> `filters.assign`: `Z - 1.23` (HKPD to about mean sea level) and **a color per class** (ground tan, vegetation greens by height, building
light grey, unclassified grey) -> LAS 1.2 point format 3: 13 s. The sheet's south-west corner comes out at 22.284685°N 114.152441°E (cs2cs agrees),
in Central beside the IFC.
`npm run build:tiled -- hk-central utm50n …` with the recipe of E047: **11 s**, 329 MB peak RSS, archive 5,597,837 B.
z17: 10 tiles, 326,371 splats (30 points a splat: one color per class lets far more merge than photo colors, E047's 11.8), 3,917,231 B, the
largest tile 988 KB. z16 91,021 splats (1.09 MB), z15 36,158, z14 9,590, z13 2,204, z12 to z6 851.

### Look (`?fixture=hk-central`, a local entry)
- With terrain off (`?terrain=0`): Two IFC stands with its floors as horizontal bands, the podium and its gardens, the elevated walkways and
  the waterfront roads, the trees in three greens. Screenshot `/Volumes/dorayaki/data/world/e048/view-ifc-terrain-off.jpg`.
- **With the demo's default terrain (on for this tileset), the ground, roads and podiums disappear; only the towers above them show**
  (`view-terrain-on.jpg`). MapLibre's terrain (stars' `mapterhorn-japan-bridge` DEM, lowered 2 m) stands above the data's ground here, more than
  the 2 m lowering and the 1.23 m datum shift together. In Rotterdam (E047) the ground showed with terrain on. Which DEM the source serves outside
  Japan, and whether it is a surface model with buildings in it, was not checked.

### The terrain, measured (hfu: Mapterhorn is the standard, but a better DEM is welcome where one is needed)
The demo's DEM (`stars.optgeo.org/mapterhorn-japan-bridge`) answers **204 for every tile from z8 to z16 outside Japan**, at Central and at
Rotterdam alike; it has the global fallback only to z7. MapLibre's terrain then stretches the deepest tile it has (z7, about 600 m a pixel),
which in Central averages the harbour with the hills toward The Peak. Upstream Mapterhorn (`tiles.mapterhorn.com`, the standard) has Central
to z12 and Rotterdam to z14. The DEM against the data's ground (about 5,000 ground points, class 2, of each sheet; the nearest DEM pixel,
not shifted):

| site | DEM | DEM minus ground, median (p5, p95) | ground points more than 2 m under the DEM (hidden by the demo's 2 m lowering) |
| --- | --- | --- | ---: |
| Central | japan-bridge (z7) | +9.5 m (-1.9, +36.5) | 87 % |
| Central | upstream Mapterhorn z12 (30 m; a surface model, buildings included) | +6.7 m (+0.3, +40.7) | 83 % |
| Rotterdam | japan-bridge (z7) | -0.2 m (-1.5, +0.8) | 0 % |
| Rotterdam | upstream Mapterhorn z14 | 0.0 m (-0.2, +0.1) | 0 % |

So **switching to upstream Mapterhorn would fix nothing in Central** (it would sharpen Rotterdam, which already worked). Central needs a ground
model of its own: CEDD's 2020 DTM (0.5 m, the same survey) or this LiDAR's ground class, made into Terrarium tiles. Measured with sips decoding the WebP
tiles; the script is not in the repository.

**The ground model (hfu: yes).** The sheet's ground class (2,480,867 points) rasterized by PDAL in EPSG:3857 at 1 m (`writers.gdal`, mean,
radius 1 m: 50 % of the 811 x 451 cells had ground), gaps under buildings filled by `gdal_fillnodata -md 300 -si 2` (0 to 16 m after the fill,
mean 3.6 m), then `scripts/ground-dem.py` (new): 512 px Terrarium PNG tiles of z8 to z16 that touch the raster, bilinear, 0 m outside it:
12 tiles, 396 KB, under `demo/tiles/hk-central-dem/` (not in Git). The demo takes a tileset's own DEM with `?dem=<tile template>` and
`?demmaxzoom=` (new; `TILESET_DEFAULTS` gives them to `hk-central`, with terrain on again). In the demo the ground, gardens, roads and towers
show with terrain on (`view-own-ground-terrain.jpg`); MapLibre fetched the z13 to z16 DEM tiles. The DEM equals the data's ground by
construction (minus the demo's 2 m lowering), so it was not measured again. Its limits: one sheet, the harbour at 0 m and the hills
outside the sheet flat at 0 m; the filled footprints are interpolated, not surveyed.

**CEDD's 2020 DTM against that ground model (2026-12-01, hfu downloading in Brave).** The ordering portal offers, per sheet, 2020 >
RASTER-DTM as ERS, GeoTIFF or PIX; the GeoTIFF of `11-SW-8B` is listed at 7.50 MB (the zip 3,933,487 B; the LAS of the same sheet 282.79 MB).
`11SW8B(e833n816,e834n816).tif`: float32, 1,500 x 1,200 cells of 0.5 m (the whole 750 x 600 m sheet), HK 1980 Grid, HKPD, nodata -9999 over
the sea (58 % of cells have a value), -2.18 to 17.79 m. Warped to EPSG:3857 at 1 m (bilinear), lowered 1.23 m, compared cell by cell with the
ground model above:

| cells | n | DTM minus ground model: median (p5, p95) | more than 0.5 m apart |
| --- | ---: | --- | ---: |
| with ground points (measured in both) | 181,862 | 0.00 m (-0.07, +0.06) | 1 % |
| filled under buildings by `gdal_fillnodata` | 123,683 | +0.01 m (-0.34, +0.24) | 6 % |

They are the same ground: the DTM is CEDD's own ground model of the same survey. What it adds: the whole sheet to its edges (our raster
ended where the ground points ended), the sea as nodata rather than extrapolated, interpolation done by the producer, and **38 times
fewer bytes than the LAS** for the purpose (a Hong Kong-wide ground model from DTM sheets alone would be a few GB, not hundreds; arithmetic,
not measured). `scripts/ground-dem.py` turned it into 18 Terrarium tiles (372 KB) under `demo/tiles/hk-central-dtm/`; it is now
`hk-central`'s default `?dem=` (`view-cedd-dtm-terrain.jpg`: the same view as with the LiDAR ground model). The Lands Department's DTM in
CSDI (`landsd_rcd_1638158088368_93806`: 5 m, ±5 m, from 2015 photogrammetry, with vegetation and elevated roads in it) was found too; its
download links answered 403 to a script, and it is not a ground model.

### Decision
Retain: Hong Kong needs no builder change beyond E047; the CRS (EPSG:2326, International 1924, HK 1980 datum) and the height datum are one PDAL
step. Class colors are a stopgap that shows geometry; real color needs an orthophoto (the Lands Department's imagery and its terms: not
checked). Open: the demo's terrain outside Japan (D32's ground) hides data in Central; the tilesets outside Japan were viewed with
`?terrain=0`. Nothing is hosted; the portal's terms (attribution to the Government, its intellectual property, an indemnity) are recorded in
world.md for when ghk decides on hosting.

## E050: tile loads that pile up: a cap, a queue by need, and cancelling loads nobody wants (2026-12-01)

### Question
hfu saw the demo with several hundred tile loads on their way that had not arrived; then the page is slow and the origin (Martin behind
a Cloudflare Tunnel on stars) is crowded. The stars agent's report of the same day: slow responses cluster in the minutes when about 200
connections open at once (403 at the morning peak, mean response 2.58 s), from queueing, not from the line's limit. hfu's idea: when
loads pile up, cancel them oldest first, wait a random time, then ask again only for what the present view needs. Does it hold, and what
is the smallest version?

### Where the loads come from
- `TileStreamer.update` (every `moveend`, and on the DEM's `sourcedata` with terrain) started every tile of the new set at once and never
  stopped the loads of the sets before it. A camera moving for ten seconds left every set it passed loading to the end: the pile-up.
- A tour's route scheduler (E029) starts at most `6 - inflightCount` loads a tick, and its look-ahead (`prefetchViews`, every 0.5 s) at most
  6 a view: a tour keeps itself to a few dozen (27 at most below).
- The frame renderer's look-ahead (`ahead`, 12 a frame) and the retry of 2026-11-30 (a failed load again after 0.5, 1, 2, 4 s) add a few.

### Change
In `demo/src/tile-streamer.ts`, two options, on by default with `?mixed=1` (`?inflight=<n>`, `?cancel=0`), off for `?render=`:
- `maxInflight` (6): at most 6 loads started at once. The others wait in a queue: the view's own set first, then a tour's route, then the
  look-ahead, each in the order asked (the selection's order, nearest first). A queued tile nobody wants any more (not in the present set,
  not protected by a tour, not named by a look-ahead in the last second) leaves the queue unfetched; that is the "ask again only for what
  the present view needs": the queue is the present view's, by construction.
- `cancelStale`: while the view's tiles wait for a slot, started loads nobody wants are aborted (`AbortController` through `loadTile` to
  `fetch`), the oldest first, as many as slots are short. A cancelled load is not tried again and not remembered (a later set asks anew).
- The retry waits are drawn between half and one and a half times their value, so clients that lost their loads at the same moment do not
  all ask again together. Not measured (no load failed in these runs); kept because it costs nothing.
- Not done: cancelling a load the present view still wants. hfu's idea cancels the oldest loads whatever they are for and asks again; a
  wanted tile cancelled and asked again starts from its first byte, so it only adds bytes and time. With the queue, the oldest wait of a
  load the view wants stayed under 6.1 s in every run, so no threshold on the wait was needed. The random wait before asking again is
  likewise not needed for one client: nothing piles up to be released at once.

### Setup
`npm run serve:throttled -- data/d27/tiles/dorayaki-nagasaki-d27.pmtiles --mbps 4 --latency 0.1`: the prefecture archive (`nagasaki-d27`,
the tileset stars serves as `dorayaki-nagasaki?v=20261130a`) served locally over one 4 MB/s link shared evenly by the responses being sent,
0.1 s before each, `cache-control: no-store`. The demo as `?fixture=nagasaki-local&measure=1` with `demo/tiles/nagasaki-local/tilejson.json`
pointing at it, in the app's browser pane, 800 x 600 px; the basemap and the DEM from stars as usual. Nothing was asked of stars beyond
ordinary viewing.

The moves (`scripts/e050-pan.js`): settle on Sasebo harbour at z15, pitch 60; reset the server's counts; jump 12 times 1 s apart north-east
over the town at z15.5 (about 700 m a step); then wait until the last view's set is complete and nothing is on its way. "Never shown":
bytes of tiles fetched after the reset that were never in a set handed to the layer (progressive parts count as shown). "Complete": from
the last move until the last view's set has every tile.

The server speaks HTTP/1.1, so the browser opens at most 6 connections to it and queues the rest itself: the server never had more than 6
open in any run. Through Cloudflare the page reaches stars over HTTP/2, where every started load is a request at the origin at once. The
app's browser pane refuses a self-signed certificate, so HTTP/2 was not measured; "most started" below is the count the origin would see.

### Measurement: the moves

| | runs | fetched (tiles, MB) | never shown (tiles, MB) | most on their way | most started | oldest wait | complete after the moves | queued, dropped unfetched | started, aborted (MB the server sent for them) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| no limit (main, `?inflight=0`) | 2 | 178, 159.2 | 156, 139.8 | 132, 129 | 132, 129 | 35.2 s, 32.0 s | **34.3 s, 31.1 s** | 0 | 0 |
| 6 at once, `?cancel=0` | 2 | 70, 61.8; 65, 57.9 | 47, 41.8; 42, 37.8 | 36, 36 | 6 | 5.6 s, 6.1 s | 4.8 s, 5.2 s | 108, 113 | 0 |
| 6 at once, cancel (the default) | 2 | 45, 35.4; 45, 36.2 | 15, 9.3; 10, 5.3 | 30, 30 | 6 | 4.8 s, 4.7 s | **4.0 s, 3.8 s** | 92, 90 | 41 (21.0), 43 (19.8) |

The server sent 159.2 MB in both runs without a limit, 61.8 and 57.9 MB with 6 at once, 57.0 and 56.7 MB with cancelling (of which 21.0
and 19.8 MB went to loads aborted halfway). The cap does most: the queue drops about 110 tiles of passed views unfetched, the view is complete
in 4 to 5 s instead of 31 to 34. Cancelling saves little on the link (each aborted load was about half sent) but frees the slot for the view
sooner: complete about 1 s earlier, and a third as many bytes arrive that are never shown.

### Measurement: a tour, and the frame renderer
The Sasebo tour (`?shots=sasebo`, 146 s, E029 route on) over the same link, one run each:

| | fetches | tiles | MB | wait before playing | most on their way, started | `C_target` mean while playing | seconds under 0.95 | aborted |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| no limit | 274 | 270 | 239.9 | 21.0 s | 27, 27 | 0.955 | 9.25 | 0 |
| default | 256 | 256 | 216.7 | 21.3 s | 22, 6 | 0.978 | 5.0 | 9 (12 dropped from the queue) |

`C_target` fell to 0 for a moment in both (a cut to another place). A tour was not where the pile-up came from (27 on their way at most), and
the cap did not starve it. The frame renderer (`?render=`, a 7-frame plan of the same tour, its own receiver) keeps no limit and rendered
7 frames, none incomplete; it had 49 loads started at once.

### E085 follow-up: pictures, a faster pan, and a bug in the first version (2026-12-24)
Same setup as above (slate, M4, Nagasaki s6, soft, Sasebo harbour, `scripts/e085-budget.mjs`; slate was shared and loaded, load average 3 to 4,
so the GPU times carry that noise); `--shots` takes the canvas when the view first settles and again after the pan.

- **A bug of the first version, found by the start of each load.** The budget was already low (0.7 M at `?frame=16`, 1.7 M at `?frame=33`) when
  the first view stood still, and stayed there: the first frames of a load cost 15 ns a splat (uploads, a view filling; the steady cost is 8
  to 11), the first sample was the average, and a still view draws no frames to correct it. Fix (`demo/src/frame-budget.ts`): the cost is a ratio
  of decayed sums (a frame counts by its splats), and it is not trusted, so the budget does not move, until about a second of continuous frames
  has been seen. After it the first view of a load is drawn at the fixed budget (2.94 M splats at all three settings, as fixed) and the budget
  falls only when the camera moves; two more tests (422 pass).
- **Pictures** (the same camera after a 60 s pan, `demo/build/e085b/end-compare.png`, not committed): at `?frame=33` the picture is that of the
  fixed budget (6 % of the pixels differ by more than 24 of 255, from a different choice of tiles); at 24 (1.9 M splats) and 16 (1.0 M splats) the
  trees and roofs lose detail and the houses at the bottom blur, but the surface stays continuous: no holes appeared. 16 % of the pixels differ at both.
  Whether 24 ms or 16 ms is acceptable to the eye is hfu's to judge from the picture.
- **Frame time of the pan (layer GPU ms, median of 250 ms windows; worst window):**

| setting | pan | splats drawn (median) | GPU ms | budget changes | tiles fetched again |
| --- | --- | ---: | ---: | ---: | --- |
| fixed | normal | 3.25 M | 30.3 | 0 | 9 (10.7 MB) |
| `?frame=33` | normal | 3.18 M | 26.5 | 3 | 8 (10.1 MB) |
| `?frame=24` | normal | 1.90 M | 19.3 | 1 | 10 (12.4 MB) |
| `?frame=16` | normal | 1.22 M | 11.0 | 3 | 20 (20.8 MB) |
| fixed | twice as fast | 3.20 M | 31.3 (39.0) | 0 | 8 (9.2 MB) of 317 |
| `?frame=33` | twice as fast | 2.76 M | 26.8 (41.2) | 1 | 15 (17.0 MB) of 328 |
| `?frame=16` | twice as fast | 0.99 M | 10.4 (35.5) | 8 | 7 (7.6 MB) of 227 |

- **No oscillation** in either pan: the budget fell once or a few times and rose by steps of 10 %. The tiles fetched again after being dropped
  (E056) are 7 to 20 against 8 to 9 fixed, of 230 to 330 fetches: more at 33 and (normal pan) at 16, where the budget falls during the pan; it is
  not zero and was measured once a setting.
- The worst windows of the fast pan (35 to 41 ms) are above the target at every setting: the budget follows the average cost, not a single heavy window.
- A first run of the fast pan went off the data (the camera east of the tileset, 4,815 splats): a speed of 0.0001 degrees a frame is too fast for 90 s.
- Still open: M1, Safari, iPhone; a tour; the caches at a larger `?budget=`; one run a setting, so the differences of a few ms between settings are not established.

### Not measured
- HTTP/2 (above), and so the origin's side: how many requests stars sees at once from one page. From the counts: 129 to 132 started without a
  limit, 6 with it.
- The basemap and the DEM: they come from stars, another host than the local server here, so they did not compete with the splat tiles in
  these runs. On stars they share the host (and over HTTP/2 the connection) with the splat tiles; with 6 splat loads at most they cannot be
  crowded out by a pile-up of splat loads.
- A camera coming back to tiles whose loads were aborted (they are fetched again). These moves went one way only.

### Decision
Keep both, on by default with `?mixed=1`: 6 loads at once, the view's set first, loads nobody wants dropped from the queue or aborted. hfu's
idea holds in its first and last parts (cancel what piled up, oldest first; ask only for what the present view needs); the cancelling of
loads still wanted and the random wait before asking again are not taken, as above. The renderer stays without a limit: it waits for every
tile anyway, and the camera-trajectory session renders videos with it. Whether 6 is right over HTTP/2 to stars (more may finish a set
sooner when the link is not the limit) is open: one ordinary viewing session there, with `?inflight=6` and `?inflight=12`, would tell.

Added after the measurement (2026-12-01, the stars agent's proposal 1): with `?measure=1`, `dorayaki.e050.timing` holds each splat
tile's Resource Timing (start, end, time to first byte, bytes on the wire) and the splat loads started when it was asked for, beside the
cancel counts, so a before/after over stars can be stated as simultaneous requests per client against response time.

### Over stars: one ordinary viewing, before and after (2026-12-04, 05:19 to 05:24 JST)
`scripts/e050-view.js` in the app's browser pane (800 x 600 px), main's demo from the local dev server against the origin
(`dorayaki-nagasaki?v=20261202a`), `?fixture=nagasaki&measure=1&cold=1` (a query no cache has seen, so the tiles come from the origin):
the opening view, then six jumps 3 s apart over Sasebo at z15. One page at a time, in the order before, after, after, before, about 90 s
apart. "Before" is `?inflight=0`, the loading as it was before E050. Other clients of the origin during the runs are not known. The
unlimited pan of the local measurement was not run against stars. "Load time" is what the page sees, from asking for a tile to having its
bytes (it includes the transfer sharing this client's line; not Martin's time).

| run | tile loads, MB | most started | started together, median | load time mean / median / 90 % | loads over 1 s | opening view complete | last view complete after the last move | aborted |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| before 1 | 73, 66.6 | 29 | 14 | 2.49 / 2.33 / 4.40 s | 82 % | 6.0 s | 0.8 s | 0 |
| after 1 | 73, 66.6 | 6 | 6 | 0.96 / 0.87 / 1.38 s | 34 % | 5.9 s | 0.9 s | 0 |
| after 2 | 71, 65.1 | 6 | 6 | 1.01 / 0.85 / 1.16 s | 25 % | 5.8 s | 1.0 s | 2 |
| before 2 | 73, 66.6 | 29 | 13 | 2.59 / 2.70 / 4.44 s | 81 % | 7.5 s | 1.0 s | 0 |

In ordinary viewing on this line each move's tiles arrived before the next move, so nothing piled up: the same tiles and bytes either way,
and the views were complete as soon (one slower opening before). What changes is the shape at the origin: at most 6 requests of this page
at once instead of 29, each finishing in about 0.4 of the time. The pile-up the cap is for (a camera faster than the line) was measured
only locally, above. Not seen from the page: Martin's response time and the tunnel (stars sends no `Timing-Allow-Origin`, so Resource
Timing gives neither time to first byte nor sizes); the basemap's and the DEM's requests are not counted.

All four runs used one version of the origin's file (`?v=20261202a`, within five minutes). The stars agent reports (its figures, not
checked here) that each swap of the archive makes Martin reload the source, dropping its tile cache, the last one on 2026-12-02 at 06:09
JST; compare runs only within one version. `?cold=1` passes Cloudflare's cache, but Martin may have served later runs from its own tile
cache; the first run (before) and the last (before) were the slower ones all the same. Its monitor was not running during these runs.

### Waiting and receiving, once stars sent `Timing-Allow-Origin` (2026-12-04, 06:05 to 06:06 JST)
The stars agent reports adding `timing-allow-origin: *` between 05:55 and 06:00 JST by a Cloudflare response header rule on the
`/dorayaki-` paths, with no restart of Martin and no swap of the archive. Seen with curl at 06:05: the header on a tile (`cf-cache-status`
HIT), a 204, the TileJSON (MISS) and a tile asked with a new query (MISS); none on the basemap's style. The stars agent also reports that
responses already in a browser's cache lack it for up to 4 hours.

One viewing as above (`scripts/e050-view.js`, default loading, `?cold=1`, so no browser-cache response and no earlier copy at Cloudflare),
`?v=20261202a`: 73 tile loads, 71 with a body and 2 empty, all with a first byte in `dorayaki.e050.timing`.

| per tile with a body (71) | mean | median | 90 % | max |
| --- | ---: | ---: | ---: | ---: |
| wait: asked to first byte (`ttfbMs`) | 622 ms | 511 ms | 967 ms | 2,222 ms |
| receive: first to last byte | 369 ms | 294 ms | 686 ms | 1,656 ms |

7 % waited over 1 s. 61.6 MB came over the wire for 66.6 MB of tile bytes. Asked to read was 0.99 s on average, as this morning (0.96 and
1.01 s).

How to read it:
- Wait holds everything before the first byte: the browser's own queueing and the connection, the round trip to Cloudflare, the Tunnel,
  and Martin's queue and read. It is not Martin's time.
- Receive is not the client's line alone on a miss: the bytes come through the Tunnel from the origin as they are sent (the stars agent's
  caution), shared here by up to 6 requests.
- A page cannot read `cf-cache-status`. These figures are all misses by construction (`?cold=1`); a normal visit mixes hits and misses
  that the page cannot tell apart. Compare cold with cold; hits were not measured.
- One run, on a machine restarted a quarter of an hour before and still busy, with the browser pane hidden.

## E052: splat tiles and a DEM read straight from PMTiles with range requests (2026-12-04)

### Question
Overseas tilesets and their DEM are to go to static storage (Source Cooperative, `smartmaps/foil4gr1`; agreed 2026-12-01) as PMTiles read
by the page, without a tile server. Does that storage answer a browser's range requests, and does the demo read splat tiles and a DEM
from an archive with the same decoder and E050's cap and cancelling?

### Source Cooperative (read only, 2026-12-04)
On a published archive, `data.source.coop/smartmaps/foil4gr1/fabdem-fiji.pmtiles` (57.9 MB), a few small ranges with curl and from a page
on localhost in the app's browser pane:
- preflight: 204, `access-control-allow-origin: *`, allow-headers `*`, expose-headers `*`;
- ranges: 206 with `content-range` and a strong `etag`, both readable from the page; a range past the end: 416;
- `cache-control: no-cache`, `cf-cache-status: DYNAMIC` on these requests (no cache at the edge);
- from the pane, one range took 0.47 to 0.86 s (16 KiB to 600 kB), six of 64 KiB at once 1.57 s together. A few requests, not a measurement
  of the service.

### Change
- `demo/src/pmtiles-source.ts`: a tileset address that names a `.pmtiles` archive becomes the same tile source as a TileJSON (bounds, zooms
  and center from the header, attribution from the metadata), with its own `read(tile, signal)` through the `pmtiles` library (4.5.0). The
  bytes go to the same MLT frame and Surfel Block decoder. The signal is E050's: the cap, the queue and cancelling apply unchanged; one
  load is the shared directory reads and one range for the tile.
- The library keeps a failed read of the header or a directory in its cache, so every later try of a tile under it would fail too (read in
  its source; the test fails a read and tries again). After a failed, not aborted, read the demo starts the archive over with an empty cache.
- DEM: `?dem=<…>.pmtiles` (or a tileset default) goes through MapLibre's `pmtiles` protocol; its zooms come from the archive. Its loads are
  MapLibre's own and not under E050's cap. `npm run pack:dem` packs `ground-dem.py`'s Terrarium tiles into an archive.
- `serve:throttled` also answers range requests of the archive itself (`/archive.pmtiles`), over the same shared link.
- Local tileset names (dev page only; the site lists none yet): `ahn-37hn1-pmtiles`, `hk-central-pmtiles`, `pmtiles-local`.

### Measurement
- Bytes: Hong Kong, all 28 tiles read from the archive equal the built tile files; Rotterdam (sheet 37HN1), 219 of 1,312 tiles sampled
  evenly, all equal.
- Browser, over the dev server's ranges: `hk-central-pmtiles` and `hk-central` (TileJSON, PNG DEM) at the same view: 13 tile loads,
  4,041,669 B, 264,243 splats and the same terrain height at the center in both, 8 of 8 tiles of the view; the DEM came from
  `dorayaki-hk-central-dtm.pmtiles` (18 tiles, z8 to z16, 343,703 B). `ahn-37hn1-pmtiles`: 9 of 9 tiles of the start view, 659,805 splats,
  at most 6 loads started.
- E050's moves (`scripts/e050-pan.js`) over `serve:throttled` at 4 MB/s and 0.1 s, the local `nagasaki-d27` archive (41.5 GB, the build of
  2026-12-02, so not the archive of E050's table), one run each, the same server:

| path | tile loads, MB | never shown | most started | complete after the moves | dropped from the queue, aborted | MB sent by the server |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| z/x/y | 38, 29.5 | 5.4 MB | 6 | 4.6 s | 93, 47 | 53.4 |
| PMTiles ranges | 39, 30.0 | 3.2 MB | 6 | 4.0 s | 92, 47 | 57.4 |

### Not measured
Reading Dorayaki's own archives from Source Cooperative (nothing was uploaded); a first visit's cost of the header and directory reads
over a slow origin; HTTP/2. Rotterdam has no DEM archive of its own: it still takes stars' DEM. With `?measure=1`, `dorayaki.e050.timing`
does not record range requests.

### Decision
Keep. Overseas tilesets can be listed by their archive's address once uploaded; the site build is not changed until then.

## E053: standing structures framed from their heights in the data; revisions in words (2026-12-04)

### Question
E046 left two weak moments in the compiled shipyards tour: between the Hario radio towers, which are not in the DEM (heights given by
hand), and the arrival at Oshima, where the cranes came in at the frame's top edge. Can both become framing rules? And can a revision
said in words ("lower", "slower", "from the other side") become changes of plan fields, recompiled and checked (director.md step 3)?

### What was added
- `subjects.*.structure` (`radius_m`, or `top_m`): the subject stands up from its ground. Its top is measured in the tiles
  (`scripts/tile-tops.ts`: the 20th highest splat within the radius; `plan:compile --tiles`, default the linted tileset). The Hario
  towers: 50 to 189 m; the Oshima cranes: -12 to 114 m.
- A `travel` gazes at the middle of a standing subject, at its destination and at those in `look_on_the_way`, from 12 times its height
  away, fully within 6 times (a track point `[lng, lat, alt, near_m, far_m]`). Such a gaze is never flatter than 83 degrees (the look-at
  height lowers, the camera stays) and lets the point go sooner as it goes aside (gone at 101 degrees off ahead, not 155).
- A travel's place may be passed at a share of a structure's height (`of`, `height_share`): the Hario gap at 0.5, no hand height.
- `npm run measure:framing`: while near a standing target, where its middle, foot and top are in the frame. "Well framed": the middle
  between 0.2 and 0.8 of the height, foot and top inside, the middle inside the width. No occlusion.
- `npm run plan:revise -- <plan> "<beat|all> <word>; ..."` (`demo/src/plan-revise.ts`): `lower`, `higher`, `slower`, `faster`,
  `closer`, `farther`, `other-side`; what changed in real values, and a warning when the turning passes 15 degrees per second. New plan
  fields for it: `timing.pace` (the same flight stretched in time) and a travel's `clearance_m`.

### Measurements
Shipyards plan, local tileset, 1280x800; before is the E046 script, after the recompiled one (data in `data/e053/`).

| | Before | After |
| --- | --- | --- |
| Hario towers within 1.5 km: well framed (of 135 to 137 s) | 0 s (middle at 0.03 of the height) | 47.5 s (0.37) |
| Oshima cranes on the arrival (43 s within 1.5 km): well framed | 11 s (0.14) | 37 s (0.44) |
| Oshima orbit and crane | well framed | unchanged |
| Linter | 0 errors, 0 warnings, lowest 54.4 m | the same |
| Tiles wanted | 3,572 (3,660 MB) | 3,657 (3,722 MB) |
| Flight over the ground: acceleration, jerk, bearing rate max | 48.6 m/s², 934 m/s³, 14.0 deg/s | the same |
| Pitch rate max in the second travel, flattest pitch | 2.0 deg/s, 76.3 deg | 4.3 deg/s, 83 deg |

- A first version looked back at the towers after passing them, over land without data (1 linter error, 772 to 774 s); the sooner
  release of points with their own reach removed it.
- The flight log without ground reported 185 m/s² for a camera that had not moved: it does not keep the look-at height.
  `measure:flight --dem-cache` plays over the D32 ground. One change made for that false jump was taken back.
- Revisions on the shipyards plan, "3 slower; 6 lower; 7 other-side": the Sasebo orbit 134 to 178 s; the second travel's lowest planned
  clearance 66 to 42 m; the Oshima orbit started from the other side makes the travel swing round to reach it (32.9 degrees per second,
  warned). This revised plan was not linted and is not kept.

### What it shows
- Heights read from the splats are enough to frame towers and cranes without hand heights, at 62 MB more tiles for the flatter views.
- A word is only a field change; whether the result flies well is the checks' to say, and `other-side` after a travel often will not.
- Not seen on screen: the new tour was not rendered; occlusion and what the splats look like at these views are not measured.

### Decision
Proposed: the structure rules and the recompiled `demo/shots/shipyards-plan.json` are kept; the hand tour stays the default until hfu
has seen both. Next: look at the two moments on screen; then the camera API (`documents/camera-api.md`).

## E054: a ledger of places, an entry page, and the viewer apart (2026-12-04)

### Question
Places beyond Japan are about to be published. The site opened straight into the viewer on Nagasaki, its tilesets came from four
environment variables at build time and from four tables in `main.ts`, and a visitor found no list of places. Can one ledger drive both,
with an entry page, without breaking the addresses shared so far?

### Change
- `demo/src/places.ts`: one entry a place (see documents/demo.md). Published: Nagasaki, Sasebo, Kawazu, Numazu. In the ledger but not
  published: Rotterdam (until its public address is confirmed) and Hong Kong Central (until uploaded and its credit settled), with the note
  that Hong Kong's colors are placeholders by class. Rotterdam's credit is documents/world.md's.
- The site: `index.html` is the entry page, `viewer.html` the demo (modeled on hfu/murorantiles' two pages). An address of the entry page
  with `#map=` or a query (other than tracking parameters) goes on to the viewer unchanged.
- The viewer: a small foldable panel on the map, folded at first on a narrow screen.
- Numazu got a start view (its card would otherwise open with the sample mostly above the screen).

### Checked (app's browser pane, the built site from a local server, tiles from stars)
- The entry page: main button, four Japan cards, no World section, synthetic data folded; at 375 px no sideways scroll.
- Passed on to the viewer with query and camera unchanged: `?fixture=kawazu#map=…`, `?fixture=numazu#map=…` (README's), `?fixture=bridge`,
  `?fixture=sasebo&shots=sasebo` (the tour played), `#map=…` alone (Nagasaki). `?utm_source=…` alone stays on the entry page.
  `?fixture=ahn-37hn1`, unpublished, opens Nagasaki on the site.
- Opened without a camera: Sasebo, Kawazu, Numazu drew their tiles. On the dev page, Rotterdam (local build) drew with its panel and
  credit; Hong Kong's panel showed the color note.
- Tests: the ledger (unique ids, a published place has an address and a credit), the redirect rule, the entry page.
- The pane was hidden, drawing about twice a second, so first draws took tens of seconds; load times were not measured.

### Not done
README (out of scope), a picture on the cards, a World card (nothing published there yet), a phone check on a real device.

### Rotterdam published from Source Cooperative (2026-12-04)
Uploaded (by the production session) to `data.source.coop/smartmaps/foil4gr1/dorayaki/dorayaki-ahn-37hn1.pmtiles`; listed on the site
(`published: true`, read straight from the archive, E052). Checked by ranges from aalto: 912,013,215 B as recorded in world.md, metadata
equal to the local upload copy (its attribution is world.md's text), and 8 tiles of zooms 6 to 17 byte for byte equal. The whole file's
hash was not computed.

The built site from a local server, `?fixture=ahn-37hn1&measure=1`, start view (z18.5, pitch 60), the app's browser pane hidden (about 2.5
frames a second, so the map's own start is slower than in view); times from the page's start, two openings in a row:

| opening | archive header and metadata (2 reads) | first tile asked | first tiles drawn | view complete | tile loads |
| --- | --- | ---: | ---: | ---: | --- |
| 1 | 0.38 s + 0.39 s | 2.8 s | 4.2 s | 5.8 s | 13, 11.0 MB |
| 2 | 0.56 s + 0.33 s | 1.2 s | 2.7 s | 4.0 s | 13, 11.0 MB |

9 tiles and 659,805 splats at the end; the credit in the panel and on the map; no console errors. A tile load took 0.4 to 1.8 s in the
first opening. Source Cooperative sends no `Timing-Allow-Origin`, so first byte and bytes on the wire were not read.

### Hong Kong Central published from Source Cooperative (2026-12-04)
`dorayaki-hk-central.pmtiles` (5,598,249 B) and `dorayaki-hk-central-dtm.pmtiles` (344,582 B, the terrain, `flags.dem`) beside Rotterdam's;
listed on the site with world.md's note and credit. Checked by ranges: metadata and every tile (28 and 18) equal to the local upload copies.
The built site from a local server, browser pane hidden, two openings: at z18.5 the view was complete 5.8 s from page start (13 tile loads,
4.0 MB, 264,243 splats); at the new start view (z16, the whole sheet) 2.6 s (14 loads, 1.8 MB, 134,074 splats; the browser may have held
parts from the first). The credit, with "may not be re-sold", showed once on the map and in the panel; the note in the panel; no console
errors. The live site (before this change) opened `?fixture=ahn-37hn1` through the entry page into the viewer: Rotterdam's view complete
5.1 s, 13 loads, 11 MB, 659,805 splats.

## E055: what the viewer fetches and uploads again when the camera comes back (2026-12-04)

### Question
Issue 106: a tile that leaves the drawn set loses its GPU buffers at once; in single-zoom mode the streamer keeps no cache either; and
every application of a set ends in `gl.finish()`. What does each cost, and which change moves it?

### Setup
`npm run serve:throttled -- dorayaki-nagasaki-d27.pmtiles --mbps 4 --latency 0.1`, the demo as `?fixture=nagasaki-local&measure=1`
(mixed zoom) and with `&mixed=0` (single zoom), 1024 x 768, Apple M1 with 8 GB. The camera scripts are `scripts/e055-reload.js`; they
wrap the layer's `applyPending` and its WebGL context from outside, so the same script measures every version of the page.
`scripts/e055-run.mjs` runs one in headless Brave with an empty profile; `scripts/e055-webkit.swift` runs one in a WKWebView window
(the engine of Safari, not Safari itself and not iOS) and samples the physical footprint of its WebContent and GPU processes every
0.5 s. The server answers `cache-control: no-store`, so a tile fetched again goes over the link again; behind an HTTP cache it may not.

"Round trip": A (Sasebo harbour, z15, pitch 60) to B (about 1.5 km north-east) and back, three times, each view complete before the next
move; sums of the six moves.

### Baseline (main at f823fc8)

1. Round trip. Mixed: no tile was fetched again, but every tile that came back was uploaded again (105 uploads, 88 of them
   re-uploads, 89.3 MB). Single zoom: fetched again and uploaded again (30 fetches, 25 re-fetches of 21.3 MB, 25 re-uploads).
2. Set sizes, ten views of Sasebo and Nagasaki at pitch 60 (`sizes`). Mixed: 16 to 32 tiles, 7.7 to 29.1 MB; a view together with the one
   before it at most 57 tiles and 49.5 MB, so the streamer's cache of 64 tiles holds both; the tiles of the view before that leave were at
   most 25.2 MB. Single zoom: 8 or 9 tiles, 2.1 to 10.6 MB; with the view before at most 18 tiles, 20.6 MB.
3. A still camera (`still`, two views, 30 s each after the view was complete): no set applied, no tile entered or left. No churn.
4. `gl.finish()`: 0.1 ms at most in total over any run, in headless Brave and in WKWebView; `applyPending` took at most 9 ms (a whole set
   of re-uploads), under 1 ms for a progressive hand-over's usual set.
5. WebKit memory: see the table below. Total (WebContent + GPU process) peaks: round trip 1,196 and 1,118 MB; ten views 1,533 and
   1,368 MB.
6. Quick A and B (12 jumps 0.7 s apart, mixed): 78 requests, 34 completed, 44 aborted by the page (E050's cancelling), 13.7 MB of
   44.2 MB sent were abandoned. In the server's log 38 of the aborted requests were for a tile asked for again later (11.5 MB of the
   abandoned bytes), one tile up to five times. Not changed here.

### Change 1: keep the GPU buffers of tiles that leave the set
`demo/src/retained.ts`: a least-recently-left list bounded by bytes and count. The layer puts a leaving tile's buffers there and takes
them back without an upload; the budget is 32 MB of buffer data (13 bytes a splat, with the class byte) and 128 tiles besides the drawn
set, `?gpucache=<MB>` (0: as before), none for the frame renderer. A reload for class features drops them.

| round trip | uploads (re-uploads), MB | fetches (again) | `applyPending`, total ms |
| --- | --- | --- | ---: |
| mixed, before | 105 (88), 89.3 | 17 (0) | 35.2 |
| mixed, 64 MB | 17 (0), 18.2 | 17 (0) | 3.7 |
| mixed, 32 MB | 17 (0), 18.2 | 17 (0) | 4.5 |
| single zoom, before | 30 (25), 27.9 | 30 (25) | 5.1 |
| single zoom, 32 MB | 5 (0), 6.7 | 30 (25) | 2.1 |

The 17 uploads left are B's first arrival. In WKWebView the mixed round trip's `applyPending` went from 25 and 40 ms to 5 to 7 ms. In the
quick A and B run re-uploads went from 13 to 0 and the aborts did not change. Frame gaps in Brave did not change beyond their spread
(95th percentile 16.8 ms before and after; at most 5 gaps over 50 ms a run).

| WKWebView, ten views: peak MB | runs | WebContent | WebContent + GPU process |
| --- | ---: | --- | --- |
| before | 2 | 1,140 to 1,163 | 1,368 to 1,533 |
| `?gpucache=0` | 3 | 1,113 to 1,131 | 1,461 to 1,503 |
| 32 MB (the default) | 2 | 1,148 | 1,498 to 1,513 |
| 64 MB | 4 | 1,178 to 1,242 | 1,547 to 1,606 |

(`?gpucache=0` and 32 MB with the class byte counted; 64 MB was the first default tried.) The GPU process's peak varies from run to run
(229 to 372 MB), so the WebContent column is the steadier one: over `?gpucache=0`, 32 MB adds about 20 to 35 MB, 64 MB about 50 to 130 MB. The round trip's
total peaks did not move (1,112 to 1,126 MB with either budget). 32 MB holds the largest set of leaving tiles measured in item 2
(25.2 MB of records, about 27 MB with the class byte), so 64 MB buys only older views.

WKWebView's animation frames came about every 220 ms in every run, before and after, for a reason not found; no frame times are taken
from it.

### Change 2: a cache for the single-zoom streamer
Without `?mixed=1` the streamer keeps the last 32 tiles that left the set (a view wants at most 9, and a view with the one before it at
most 18), and tiles keep their records after the layer has taken them, so one the layer has since freed can be uploaded again.

| single zoom, round trip | uploads (re-uploads), MB | fetches (again), MB fetched | tiles without data |
| --- | --- | --- | ---: |
| before change 1 | 30 (25), 27.9 | 30 (25), 27.9 | 0 |
| change 1 | 5 (0), 6.7 | 30 (25), 27.9 | 0 |
| changes 1 and 2 | 5 (0), 6.7 | 5 (0), 6.7 | 0 |
| changes 1 and 2, `?gpucache=0` | 30 (25), 27.9 | 5 (0), 6.7 | 0 |

Cost, WKWebView, ten views in single zoom, two runs each: WebContent peak 1,078 and 1,089 MB with change 1, 1,123 and 1,126 MB with
change 2 (about 40 MB more: the records of up to 41 tiles stay in the page); WebContent + GPU process 1,310 and 1,396 MB against 1,445
and 1,457 MB.

### Change 3 (`gl.finish()` only when measuring): not made
Item 4 leaves nothing to move on this machine in either engine. Other GPUs and drivers were not measured.

### Not measured
Safari itself and a phone (the memory limit of a tab on iOS is the open question; it needs a device in hand), Windows or Android
drivers, a lost WebGL context, tours.

## E051: sheet color offsets and a regional field (2026-12-04)

### Question
After the project color match (E033), single sheets still stand out (dark squares on Mt. Inasa, a pink-purple sheet in Sotome), and
wider zones cross sheet edges (a purple-gray zone in Sotome). Can both be removed from the shards, without reading the LAS again and
without flattening real differences?

### Change
- Statistics (`scripts/color-seams/p0.py`): Lab sums per 50 m cell, sheet and height class (ground below 0.5 m over the local ground,
  middle, raised above 2 m), from the shards of the prefecture work area (2,713 sheets).
- Sheet offsets (`p1.py`): least squares over neighboring cells of different sheets, one Lab offset per sheet for ground and for raised
  points (the middle class takes their mean), Huber weights, the Sasebo reference project anchored five times harder, clamped to
  |dL| 25, |da|, |db| 12.
- Regional field (`export.py`): on 100 m cells of raised points after the offsets, a 5 km Gaussian mean minus a 1 km one, clamped to
  |dL| 8, |da|, |db| 5, applied to all classes at a strength chosen from preview images (0.3, 0.5, 0.7): hfu chose 0.5.
- Builder: `DORAYAKI_COLOR_OFFSETS=<color-offsets.json>`; the tile job reads each tile's shards twice (local ground, then colors).
  Bytes are unchanged where the offsets are zero.

### Test build
The 3,210 z17 tiles of 129.70 to 129.87 E, 32.74 to 32.92 N (Inasa and Sotome), shards linked from the production work area:
6,810 s with 3 workers on aalto (the machine was also downloading). At that rate the whole
prefecture work area (26,560 z17 tiles) would take about 15 h of tile jobs, more than the 8.5 h estimated in the plan
(extrapolated, not measured). z17 4,718 MB against 4,719 MB for the same tiles now served.
Compared in the app's browser pane from the same cameras: the dark squares on Inasa and the pink-purple sheet in Sotome are gone, and
the purple-gray zone north of it is greener. A small dark spot at the west edge of that former sheet remains (not examined).

### Measurements (all sheets, from the cell statistics; `measure.py`, `gamut.py`)

| measure | target | result |
| --- | --- | --- |
| step across sheet edges, dE76 median / 95th, ground (3,064 edges) | 95th halved, median not worse | 3.1 / 14.5 to 1.5 / 10.6: 95th down 27 %, **not met** |
| the same, raised (8,646 edges) | the same | 2.1 / 14.0 to 1.8 / 10.7: 95th down 24 %, **not met** |
| ground-to-raised contrast per 1 km block (1,734 blocks) | change under 15 % | median over blocks 15.2 to 14.7 dE; per block the change is 8 % in the median, 29 % at the 90th, and 30 % of blocks exceed 15 %: **met overall, not per block** |
| points outside sRGB after correction (every 20th tile, 90 M sampled) | under 1 % | 0.33 % (0.06 % by more than 8 levels): met |
| mean shift over all points | about zero | lightness: ground -2.1, middle -1.3, raised +0.4; a and b within 0.3: the ground is darker than before |

The edge figures are in-sample: the offsets were fitted to these edges.

### Not checked
The Sasebo north-south strips (outside the test area; the preview images show little change there), quarries and fields as control
views in the demo, and a view outside the test area. Nothing was uploaded.

### Full rebuild with stage 4 (2026-12-04 to 12-05)
hfu chose to build the correction together with the next stage. The statistics, offsets and field were computed again from all shards of
the new work area (45,169 z17 tiles, 4,669 sheets; 51 min for `p0.py` with 3 workers) and the whole area was built with them
(documents/datasets.md, stage 4).

| measure (all sheets) | result |
| --- | --- |
| step across sheet edges, dE76 median / 95th, ground (5,320 edges) | 3.0 / 14.9 to 1.4 / 10.1: 95th down 32 % (target halved, not met) |
| the same, raised (14,902 edges) | 2.1 / 13.8 to 1.8 / 10.8: down 22 % |
| ground-to-raised contrast per 1 km block (2,965 blocks) | median 15.4 to 15.1 dE; per block change 9 % median, 32 % at the 90th, 33 % of blocks over 15 % |
| points outside sRGB (every 20th tile, 135 M sampled) | 0.42 % (0.08 % by more than 8 levels) |
| mean lightness shift | ground -2.0, middle -1.4, raised +0.3 |

No sheet reached a clamp; the largest raised offset is dL -25.0 (`01KF7113`, Isahaya-Omura), then -20.1 and -18.5 in the same project
(why was not examined).

Seen in the local demo on the built tiles: Mt. Inasa without the dark squares; the Shimabara peninsula, Unzen and Hirado drawn with no
dark or tinted sheet rectangle noticed at map zoom 11 to 14 (a quick look at four views). Sotome, the Sasebo strips and the control views were not looked at again.

### Decision
Kept for the stage 4 build (hfu, 2026-12-04, after the test build). Not yet in the served tiles: the upload needs hfu's go.

## E056: tile churn: what the code does today, and whether the budget takes detail back (issue 123, 2026-12-05)

### Question
Issue 123 reports drawn detail falling back to coarser tiles and up to 54 Mbps, and proposes measuring churn first. First hypothesis
(read from the code, unverified when posed): `selectBudgetedTiles` counts a tile never loaded at a guess and a loaded one at its size, so
tiles larger than guessed push the set over the budget just after they arrive and it falls back to their parents, even for a still
camera, perhaps again and again.

### The issue's premises against the code (main at 0e3cfb2, read)
| the issue | the code |
| --- | --- |
| three.js, a splat library, spherical harmonics, depth sorting | none of these: an own WebGL2 custom layer; Surfel Block v6 records have no harmonics; the layer sorts nothing |
| selection own or a library's; SSE thresholds | own (`mixed-selection.ts`). No SSE: a tile is refined where its nearest point is seen at the next zoom, nearest first, while 40 MB and 4 M splats allow (`?budget=`, `?splats=`) |
| path B: the cache evicts a tile on screen | not in this code: the caches (streamer, GPU) only hold and drop tiles that are not drawn; a tile leaves the screen only because a selection leaves it out. In mixed mode a partial hand-over keeps the old tile until its replacements arrive |
| two budgets, a cushion of recent tiles (proposal 2) | partly there: the drawn budget (40 MB), the streamer's 64 recent tiles (32 single zoom; counted in tiles, not bytes), 32 MB of GPU buffers (E055) |
| hysteresis (proposal 3), minimum holding time | none |
| CPU copies after upload (proposal 9) | yes: a held or recent tile keeps its records in the page besides its GPU buffers (E055 change 2) |
| disposal on eviction (proposal 9) | GPU buffers are deleted when they leave the retained list |
| request restraint (proposal 10) | at most 6 loads, the view's first, stale ones aborted (E050); no pause while moving |
| pixel ratio cap (proposal 10) | none (MapLibre's default); 1 only for the frame renderer |
| a fixed budget by URL (proposal 11) | `?budget=`, `?splats=`, `?gpucache=`; nothing lowers them by itself, also not after a lost context |

### The hypothesis, replayed off the browser
`npm run simulate:selection` runs the page's own selection with the real tile sizes of the local `nagasaki-d27` archive (read from its
directories), for E055's ten views: select, "load" the set, select again until it no longer changes. Flat ground at 0 m (no terrain),
so the sets are not the browser's; no motion within a view; 40 MB.

| viewport, arrivals between two selections | first set over 40 MB | detail taken back (loaded, then replaced by a coarser tile) | fetched for the final sets | settles |
| --- | ---: | ---: | --- | --- |
| 1024 x 768, all | 0 of 10 views (7.7 to 29.1 MB) | 0 | 216.8 of 216.8 MB | all, 2 to 4 selections |
| 1920 x 1080, all | 3 of 10 (41.5, 42.0, 45.1 MB) | 14 tiles, 18.4 MB | 375.2 for 339.0 MB (11 % more) | all, 2 to 4 |
| 1920 x 1080, 6 at a time | | 6 tiles, 8.0 MB | 347.3 for 339.0 MB (2.5 % more) | all, 7 to 10; in 4 views a set came back after another |
| 1920 x 1080, all, one page through 16 views | | 18 tiles, 23.5 MB | 270.1 MB | all; a view seen again settled on the same set |

### Reading
- **Confirmed in part.** Where the budget binds, guesses below the real sizes make the selection load more than the budget and then take
  detail back to parents; the parents are fetched besides.
- **Not confirmed: endless oscillation.** Sizes learned are never forgotten, so the changes for a camera run out: every view settled. With
  few arrivals between selections a set can come back once or more on the way.
- **The opposite also happens:** guesses above the real sizes leave detail out at first and add it later (sasebo z16: 12.6 to 31.1 MB).
- **At 1024 x 768 the budget does not bind** in these views (E055 saw 7.7 to 29.1 MB), so this path cannot act there.
- **A still camera needs a trigger.** The viewer selects again at the end of a move and when terrain tiles arrive, not when splat tiles
  arrive. So a fall back can show a moment after a move (terrain still arriving, the zoom keeper's easing) with the camera at rest; E055's
  still views at 1024 x 768 applied no set at all.
- Whether this is what hfu sees, and how much of 54 Mbps is churn, is not shown by this: it needs the browser, with terrain and motion.

### How it is measured in the browser
With `?measure=1`, `demo/src/churn.ts` records every fetch, every tile the streamer stops holding (compared four times a second), and
every set handed to the layer with its bytes, splats, cause (`start`, `move`, `dem`) and whether the camera had moved; each tile that
leaves the drawn set is marked coarser, finer or gone, and whether its ground is still in view. `dorayaki.churn.summary(since)` gives
fetches, fetched again, churn (asked again within 30 s of a drop) and the rest. `scripts/e056-churn.js` runs E055's ten views, each held
10 s after it is complete, then A and B three times, against `serve:throttled`; `nudge` turns each view by half a degree. A set handed to the
layer may still show tiles of an earlier view while replacements arrive, so detail taken back is counted from one choice to the next.
GPU uploads are E055's script.

### In the browser (2026-12-05, 22:54 to 23:23 JST)
The stage 4 archive `dorayaki-nagasaki-s5.pmtiles` (66,578,290,528 B, SHA-256 `f03c43ce…`, datasets.md; stars served the same tile that
minute) over `serve:throttled` at 4 MB/s and 0.1 s, headless Brave with an empty profile (`scripts/e055-run.mjs --module
/scripts/e056-churn.js`), the basemap and terrain from stars, aalto (M1, 8 GB) after the rebuild had ended.

**The fixed moves** (`run`: ten views, then A and B three times), per run:

| viewport | fetched | fetched again | asked again within 30 s of a drop | taken back by a choice, camera moved / still | drawn at most |
| --- | ---: | ---: | ---: | --- | ---: |
| 1920 x 1080, 2 runs | 422 and 423 tiles, 337 and 338 MB | 73, 61.2 MB | 0 | 53 tiles, 44.2 MB / 0, in both | 44.3 MB |
| 1024 x 768, 1 run | 247, 211 MB | 44, 40.5 MB | 0 | 26, 22.6 MB / 0 | 29.1 MB |

All the fetches made again were on the first return to A and B after the Nagasaki views (the streamer keeps 64 tiles). With the camera
moving, "taken back" includes the ordinary change of detail between views (most of it going back from B to A); it is not churn by itself.
No choice made for an unmoved camera took detail back: after the tiles arrive nothing asks for a new choice, and a set over the budget
stays drawn.

**A half degree** (`nudge`: each view held until complete, then the bearing turned by 0.5 degrees):

| viewport | views drawn over 40 MB before the turn | loaded tiles taken back by the turn | fetched by the turn |
| --- | ---: | --- | ---: |
| 1920 x 1080, 2 runs | 5 of 10 (40.8 to 49.5 MB) | 26 and 28 tiles, 32.2 and 34.6 MB | 15.1 and 14.0 MB |
| 1024 x 768, 1 run | 0 | none | 0 |

Sasebo z15 went from 44.26 to 36.73 MB with 8 tiles (10.3 MB) replaced by coarser ones and nothing fetched; Sasebo z14 from 49.48 to
41.85 MB (8 tiles, 10.0 MB).

**So the hypothesis holds in the browser, in this form:** where the budget binds, the guesses let a view load more than the budget; it
stays so while the camera rests; the next move, however small, takes the finest detail back at once. This matches what the issue
describes (a picture once sharp turning coarse). It is not a repeated re-fetching: churn within 30 s was 0 in these moves, so they do
not explain the issue's bandwidth. Not measured: frame times and memory, other machines, a hand-driven camera, tours, the view the issue's
machine uses.

### Decision
No change of budget or hysteresis yet; one at a time, with hfu's go. The cause seen is a choice made on guessed sizes that a later choice
corrects downward. First candidate: make the first choice right (a better guess for tiles not loaded: sizes known ahead, or a higher
guess), and compare with the alternative of leaving drawn detail in place until the camera has moved enough (hysteresis).

## E057: follow, a flight along a line (2026-12-05, proposed)

### Question
Can a director plan say "fly along this line", and how does it fly on the route of hfu/murorantiles' scenic tour
(documents/camera-api.md)?

### Method
- New motion `follow`: a line (`lines` in the plan), `framing.height_m` and `framing.pitch_deg`, optional `speed_mps`. It compiles into
  one planned track: the line run back by the look-ahead (height x tan pitch), so the gaze starts at its start and ends at its end; the
  camera on the same line behind; sampled every 5 m and smoothed by two 200 m box means. Camera height at each sample: the highest ground
  from there to the look-ahead (and 200 m either way) plus the height, climbing at most 0.15, smoothed likewise. A new track field,
  `level_gaze`, keeps the pitch while the camera climbs and sinks.
- Case: the nine places of murorantiles' scenic tour (`demo/plans/muroran-scenic.json`), at the framing of its middle (530 m, 52 degrees:
  zoom 16.3 on an 800 px canvas), `speed_mps` 45. `plan:compile` and `measure:flight` over the DEM (`--dem-cache data/dem`, 800 px).

### Measurements

| | duration | camera speed max | acceleration max | jerk max | bearing max | look-at speed max |
| --- | --- | --- | --- | --- | --- | --- |
| theirs (re-implemented 12-04, no terrain, no clearance loop) | 180 s | 233 m/s | 873 m/s² | 12,347 m/s³ | 19.0 deg/s | 45 m/s |
| `follow` | 222 s | 45.5 m/s | 14.5 m/s² | 145 m/s³ | 8.2 deg/s | 45 m/s |

- Without the first and last 5 s: horizontal acceleration at most 6.9 m/s² (99th percentile over all samples 5.8), vertical 2.4 m/s².
  The larger figures lie at the start and the end of the track.
- The camera stays at least 529 m over the ground under it (asked: 530 m); its height runs from 529 to 640 m above sea level.
- The line passes 0 to 53 m from the nine places (1, 6, 37, 53, 36, 20, 16, 41, 0 m): the smoothing cuts corners. Look-at path 7.7 km.
- Corners rounded as the player's `round_m` does (8 straight pieces), line sampled every 20 m: acceleration 40 m/s², jerk 403 (450 m,
  55 degrees). Box means instead: 25 and 252; sampled every 5 m: 21 and 213.
- Played in the viewer over the basemap and terrain at Muroran (no splats or buildings there); looked at near 0:15, 1:37 and 3:07; no
  console errors.

### Not checked
The whole tour by eye; Muroran's buildings or any splats under it; the linter's data edge (no tileset); their railway and City Hall
scenes; a line with a hairpin or one that crosses itself. Their figures are without terrain, ours with: the comparison is not of equal
framing at every waypoint.

### Decision
Proposed: keep `follow` and `level_gaze`. Open: hfu's look at the motion; per-waypoint framing next if the fixed height is not enough.

## E058: framing that changes along a follow (2026-12-05, proposed)

### Question
murorantiles gives each place its own zoom and pitch. Can a `follow` (E057) take a height and a pitch per place and still fly smoothly?

### Method
- `framing_at` in the motion: `{point, height_m?, pitch_deg?}` for points of the line, taken as the gaze reaches them, eased
  (smoothstep) between, the ends not listed having the beat's. A framing that would make the camera advance less than 0.3 or more than
  1.7 m per meter of gaze does not compile.
- Two new track fields, values per path point: `leads_m` (look-ahead) and `drops_m` (camera height above the look-at point). A follow
  with one framing is still written as before (`level_gaze`).
- `demo/plans/muroran-framed.json`: their zoom and pitch at the nine places as heights and pitches on an 800 px canvas (391 to 782 m,
  49 to 56 degrees), `speed_mps` 45. Measured as E057.

### Measurements
- First attempt: vertical acceleration 6.9 m/s² (constant framing: 2.4). With the speed also held under sqrt(2.5 m/s² / bend of the
  path): 5.8, the rest at the places themselves, where the easing comes to rest and starts again over short pieces of line. With the
  look-ahead and height also smoothed along the line (the E057 box means): 3.4.
- Final: 224.5 s, camera at most 46.7 m/s, acceleration 21.5 m/s² (at the track's last two seconds; without the first and last 5 s:
  horizontal 7.2, vertical 3.4), jerk 215 (71), bearing 8.0 deg/s, look-at at most 56 m/s (the look-ahead lengthening), at least 426 m
  over the ground.
- At the nine places, height and pitch against asked: within 6 m and 0.2 degrees, except the sixth (Muroran station): 397 m for 391,
  53.2 degrees for 56 (400 m of line after the fifth, on a bend).
- Constant framing (`muroran-scenic`): same flight figures as E057 (14.5 m/s², 8.2 deg/s, 222.4 s). Its heights changed by a few meters:
  the ground is now taken as far as the gaze on the smoothed line, not a fixed count of samples.
- Seen in the viewer at 0:03 and 2:21 (the station), basemap and terrain only; no console errors.

### Not checked
The whole tour by eye; side by side with murorantiles' own page; anything over splats or buildings. The acceleration at a planned
track's start and end (the speed profile's first and last steps, all tracks) was not addressed.

### Decision
Proposed: keep `framing_at`, `leads_m`, `drops_m`. Open: hfu's look at it.

## E059: eye, a camera stated by where it stands (2026-12-05, proposed)

### Question
murorantiles' City Hall scene places the camera itself (over a roof, 2 m over a plaza), which a look-at camera's shots did not say.
Can the player and the director take such poses?

### Method
- Shot `eye`: `from` (default: where the camera is) and `to`, each `{lng, lat, alt, bearing, pitch}`, `rise_m` a parabola on the way.
  Played as the player's usual camera: a look-at point on the view, where it meets the level of the ground under the eye, no nearer
  than 100 m (nearer would pass the map's maximum zoom; it may then lie under the ground). A script with an eye owns the look-at height
  also on a map without terrain.
- Plan motion `eye`: after another eye beat the camera flies there, seconds from limits (10 m/s, 2.5 m/s², bearing 15 and pitch 10
  deg/s, easeInOut); else it cuts and stands.
- `demo/plans/muroran-cityhall.json`: their three poses (pitch 52, 0, 18; their 16 m hump on the way down), with pauses. Compiled over
  the DEM lowered 2 m as the demo shows it; `--dem-shift 0` (new) for a page that does not lower it
  (`demo/shots/muroran-cityhall-unshifted.json`).

### Measurements
- 52.5 s (theirs 9.5 s for the two moves). Camera at most 9.9 m/s, acceleration 2.3 m/s², jerk 32, pitch 8.3 deg/s.
- In headless Brave, the renderer's own camera at four poses (approach, roof, middle of the way down, plaza) stood within 0.11 m in
  height of the pose asked, same place and pitch.
- At first the plaza pose did not: the demo's own camera clearance (15 m, for hand moves) lowered the pitch to 0 and lifted the camera
  to 7.2 m. It is now off while a tour with an eye plays.
- Without buildings in the basemap, the view 2 m over the plaza is one flat color; the approach shows the outlines and the name.

### Not checked
The scene with buildings (murorantiles' page); the way down against the roof's edge (the DEM holds no buildings, so the compiler and
the linter cannot see it); a canvas much taller than 800 px (the 100 m look-at then asks for a higher zoom); MapLibre's own lift of a
camera whose near plane meets terrain, on rougher ground.

### Decision
Proposed: keep `eye`. Open: how it looks with buildings.

## E060: can a better size guess stop the budget's overshoot? (2026-12-06)

### Question
E056: a tile never loaded is counted at a guess (the mean of the loaded tiles of its zoom, else 1.5 MB at z17 and 0.8 MB below), and
where the 40 MB budget binds, the first choice loads more than the budget; a small turn then takes detail back. Is there a better guess?

### Method
`simulate:selection --guess` replays E055's ten views with the sizes of the stage 4 archive (`dorayaki-nagasaki-s5.pmtiles`), flat
ground, a fresh page for each view: the first choice is loaded (a still camera is not selected again), then the camera turns by 0.5°.
Rules: `mean` (the viewer's), `high-default` (the mean, else 2.0 MB at z17, 0.8 at z16, 1.35 below), `high` (always those), `p90`
(90th percentile of the loaded tiles of the zoom, else those), `max` (2.0, 1.02, 1.53: the largest tile of the zoom), `exact` (every
size known before choosing). No tile data is read; counting only.

### Measurements
Stored tile sizes in the archive, MB (median, 90th percentile): z14 1.05, 1.36; z15 0.97, 1.33; z16 0.55, 0.80; z17 1.22, 2.00 (the
D31 cap). The ten views' own tiles are mostly above the defaults.

1920 x 1080:

| guess | views over 40 MB | first choices, sum | z16 and z17 tiles | taken back by 0.5° | fetched |
| --- | --- | --- | --- | --- | --- |
| mean | 3 (worst 45.1) | 321.4 MB | 122 | 14 tiles, 18.4 MB | 377.9 MB |
| high-default | 0 | 218.1 | 97 | 0 | 398.3 |
| high | 0 | 218.1 | 97 | 7, 9.5 | 369.0 |
| p90 | 0 | 218.1 | 97 | 4, 5.5 | 375.4 |
| max | 0 | 197.5 | 94 | 0 | 328.8 |
| exact | 0 | 338.4 | 155 | 0 | 341.7 |

2560 x 1440:

| guess | views over 40 MB | first choices, sum | z16 and z17 tiles | taken back by 0.5° | fetched |
| --- | --- | --- | --- | --- | --- |
| mean | 2 (worst 48.4) | 320.9 MB | 140 | 27, 28.8 MB | 456.0 MB |
| high-default | 0 | 220.6 | 119 | 4, 5.0 | 462.1 |
| high | 0 | 220.6 | 119 | 12, 13.2 | 333.8 |
| p90 | 0 | 220.6 | 119 | 8, 9.8 | 391.6 |
| max | 0 | 196.6 | 84 | 6, 6.1 | 297.3 |
| exact | 0 | 378.1 | 224 | 22, 19.4 | 405.6 |

At 1024 x 768 the budget does not bind and the rules hardly differ.

A table of every tile's size rounded up to 8 KiB (tile id deltas, one byte a size) for the whole archive (61,786 tiles) is 124 KB,
55 KB gzipped, 51 KB brotli.

### Not checked
The browser; terrain (the replay is flat); other tilesets; hand-driven cameras. Building, hosting or loading a size table.

### Decision
No change to the viewer. A higher guess ends the overshoot only by showing less: the first choices carry 36 to 48 % fewer bytes than
with known sizes (1920 and 2560 wide). Known sizes keep the budget and show the most detail. At 2560 x 1440 a half degree still
replaces tiles with known sizes, so the guess is not the only cause there (there is no hysteresis). Open: whether to give the viewer
the sizes (a table beside the tileset, or the directories where the page reads PMTiles itself).

## E061: the viewer with the archive's tile sizes known ahead (prototype, 2026-12-06)

### Question
E060: only sizes known ahead keep the draw budget without losing detail. Does that hold in the viewer?

### Method
- A side file with every tile's stored size, rounded up to 8 KiB (`demo/src/size-table.ts`; `npm run pack:sizes -- <archive> <out>`),
  read with `?sizes=<url>` (off by default). The budget counts a tile at its loaded size, else the table's (0 for a tile the table
  lacks); nothing is selected until the table has arrived. When it cannot be read, tiles are guessed as before. No hysteresis.
- Stage 4 archive (`dorayaki-nagasaki-s5`, 61,786 tiles: table 124 KB, 55 KB gzipped) served locally by `serve:throttled` at 4 MB/s,
  0.1 s; the table itself from the local page server, not over that link. Headless Brave on aalto (M1, 8 GB), basemap and terrain from
  stars. E055's ten views: `nudge` (held, then turned 0.5°), `run` (E056's fixed moves) and the new `frames` (120 repaints per held
  view) of `scripts/e056-churn.js`. Each pair run one after the other with the same code.

### Measurements

Held views, then a half degree (1920 x 1080 run twice with the same values; 2560 x 1440 once):

| | 1920 without | 1920 with | 2560 without | 2560 with |
| --- | --- | --- | --- | --- |
| still views over 40 MB (of 10), largest | 5, 49.5 MB | 0, 39.8 MB | 5, 59.8 MB | 0, 39.8 MB |
| drawn, sum of the ten still views | 357.8 MB | 341.2 MB | 408.3 MB | 380.6 MB |
| taken back by the turn | 22 tiles, 27.1 MB | 8, 9.2 MB | 83, 81.1 MB | 20, 18.3 MB |
| fetched by the turn | 15.1 MB | 11.7 MB | 44.4 MB | 17.8 MB |
| drawn after the turn, sum | 346.7 MB | 342.7 MB | 376.5 MB | 380.5 MB |

With the table the tiles still taken back come from views that were under the budget before and after (1920: nagasaki z15 and z15
north, the same 8 tiles as without it): the turn changes which tiles are chosen. One view that the guesses filled short got more
with the table (1920, nagasaki z14: 29.0 to 34.4 MB).

Fixed moves, 1920 x 1080 (once each): fetched 426 tiles, 342.0 MB without; 414, 327.0 MB with. Fetched again 73 tiles, 61.2 MB in
both; none within 30 s of a drop. Taken back with the camera moved: 49 tiles, 39.1 MB in both. Largest drawn: 49.5 against 39.8 MB.

Frame interval, median of 120 repaints per view (headless; two runs at 1920, one at 2560): mean over the ten views 37.2 and 37.7 ms
without, 35.3 and 36.9 ms with (1920); 44.9 against 41.0 ms (2560). It follows the splats drawn: the slowest view went from 64 ms
(59.8 MB, 5.0 million splats) to 41 ms (39.6 MB, 3.3 million) at 2560. Views that gained tiles drew slower. One view's two runs
with the table differ by 10 ms (sasebo z14, 38.5 and 48.2 ms). The layer's CPU time stayed under 1 ms.

A table that answers 404: a warning in the console and the same ten drawn sizes as without the flag.

### Not checked
The table over a slow link (it delays the first selection by one request); the Iris Xe machine; p95 frame times and memory; hand-driven
cameras and tours; other tilesets. Nothing is published: no table on stars or Source Cooperative, no place uses `?sizes=`.

### Decision
Proposed: the table ends the overshoot of the draw budget and most of what a small turn took back, without drawing less after the
turn. It does not reduce re-fetches and is not hysteresis. Open (hfu): whether to publish a table with each stage and set it for a
place; what is left to swap on a small turn (hysteresis, a separate change).

## E062: one Swiss sheet colored from the orthophoto, beside class colors (2026-12-06)

### Question
documents/world.md ranked orthophoto coloring third: it is the way to color most of the world's lidar, and a nadir photo paints walls,
overhangs and bridge undersides with the color of what is above them. On a sheet with buildings and a bridge: is the photo color good enough,
or do downward-facing or covered surfaces need another rule? (Asked through the orchestration session; hfu approved the two downloads.)

### Input
swisstopo, Bern, sheet `2600-1199` (1 km², the Kirchenfeld bridge over the Aare, the old town, the Minster, the Federal Palace), from
`data.geo.admin.ch`, one at a time: `swisssurface3d_2023_2600-1199_2056_5728.las.zip` (119,514,209 B; LAS 1.2 point format 1, no RGB,
11,512,088 points, 495.5 to 635.4 m LN02) and `swissimage-dop10_2024_2600-1199_0.1_2056.tif` (64,405,791 B; 10 cm). The scan and the
photo are a year apart. Classes: 1 unclassified 514,851; 2 ground 5,218,908; 3 vegetation 1,507,337; 6 building 4,183,202; 9 water 19,978;
**17 bridge deck 67,812**. Files under `/Volumes/dorayaki/data/world/swisssurface3d-2600-1199/` (not in Git).
Terms (swisstopo, "terms of use for free geodata and geoservices", read in English and German): use, distribution, enrichment, processing
and commercial use are allowed; the source must be named ("©swisstopo" or the office's name). The STAC field `proprietary` that world.md
recorded earlier does not reflect that page.

### Build
PDAL: `readers.las` (`override_srs` EPSG:2056), then either `filters.colorization` from the orthophoto (bands 1 to 3, x 256) or a color per
class, then `filters.reprojection` to EPSG:25832, LAS 1.2 point format 3: 25 s and 19 s. `build:tiled … utm32n` with the production recipe:

| | splats at z17 | points a splat | z17 bytes | largest z17 tile | archive | build |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| orthophoto | 1,573,726 | 7.3 | 18,887,520 | 987 KB | 27,382,865 B | 25 s |
| class | 1,403,842 | 8.2 | 16,848,912 | 908 KB | 25,304,076 B | 26 s |

Ground model for the demo (stars' DEM has nothing deeper than z7 here, E048): the ground class rasterized at 1 m, filled,
`scripts/ground-dem.py --outside 530` (29 tiles). Local entries `bern-photo` and `bern-class` in `demo/src/places.ts` (unpublished).

### What gets the color from above
The colorization samples the photo under each point's x and y, so a point with something above it takes the color of what is above, by
construction. Share of points with another point more than 2 m higher in the same 0.5 m cell: building 11.7 %, ground 23.2 %, unclassified
26.9 %, vegetation 32.0 %, bridge deck 1.9 %. Under the bridge decks (28,020 cells of 0.5 m): 16,555 points lie more than 2 m below the deck
(ground 9,127, unclassified 5,809, vegetation 1,110, building 488, water 21), and their **mean color (136, 137, 142) is the deck's (137, 137,
141)**: the bank and whatever stands under the bridges are painted bridge grey. (Script `under.py` beside the data.)

### Look (screenshots `/Volumes/dorayaki/data/world/e062/`)
- From above and obliquely the photo version is far more readable than class colors: tiled roofs, three kinds of green, the river baths, and
  the Kirchenfeld bridge with its deck and steel arches in place (`bridge-photo.jpg`; the class version shows the deck orange,
  `bridge-class.jpg`).
- Walls (the Minster and the old town, `minster-photo.jpg`) read as speckled: pale discs mixed with very dark ones. They are sampled
  thinly by a nadir scan and take whatever pixel lies straight above them (roof edge, shadow, street).
- **Downward-facing surfaces are hardly in the data**: an airborne scan from above barely sees the underside of a deck; what is "under" the
  bridge is mostly the ground and the arches seen through gaps. A close low view of the bridge (`bridge-photo-close.jpg`) shows no underside
  surface to judge. A point's normal from the fit has no sign, so "downward-facing" splats cannot be told apart in the tiles; not attempted.
- The river is mostly a hole (few water returns).

### Decision
Retain orthophoto coloring as the way to color uncolored airborne lidar: it is one PDAL step and much better to look at. **No rule for
downward-facing surfaces is needed for this kind of data.** The real error is **covered points** (under decks, canopies and eaves) taking the
color above. Proposed, not implemented: give points well under a bridge deck, or under any higher surface, the color of nearby uncovered
points of their class, or a class color; whether that is worth it is untested. Walls need a better source than a nadir photo. Nothing is
published.

## E063: what a slow link looks like from the viewer (baseline, 2026-12-06)

### Question
Loading delay is taken as given; the aim is to hide it. Where does it show: holes, missing detail, changes on screen, waiting?

### Method
- Stage 4 archive (`dorayaki-nagasaki-s5`) served locally by `serve:throttled`, 4 MB/s shared, first byte after 0.09 s or 0.65 s
  (0.65 s was stars before its server was updated on 2026-12-06; after it, uncached first bytes of 0.12 to 0.15 s were seen in a few
  requests). Headless Brave on aalto (M1, 8 GB), 1280 x 800, basemap and terrain from stars, one run each. Another process was
  reading the archive during part of the runs.
- `scripts/e063-scenarios.js` (`?fixture=nagasaki-local&measure=1`): `pan`, Sasebo to Nagasaki city (46 km) at z14 in 45 s, about
  1 km/s, faster than ordinary dragging; `zoomIn`, Sasebo harbour z13 to z17 in 8 s; `tour`, `?shots=sasebo` from navigation.
- E028's samples every 250 ms: `cAny`, the share of the wanted ground with something drawn on it; `cTarget`, with the wanted tile
  itself. A hole: `cAny` under 0.99. Hole area: the sum of (1 - `cAny`) over time, in seconds of a whole view.

### Measurements

| | pan 0.09 | pan 0.65 | zoomIn 0.09 | zoomIn 0.65 | tour 0.09 | tour 0.65 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| measured, s | 52 | 54 | 10 | 12 | 145 | 146 |
| holes, s (longest) | 50 (50) | 51 (51) | 1.3 (1.3) | 1.2 (1.2) | 14.5 (5.8) | 13.5 (6.5) |
| hole area, s | 40.7 | 41.1 | 0.1 | 0.1 | 6.8 | 7.9 |
| mean `cAny` / `cTarget` | 0.22 / 0.16 | 0.24 / 0.19 | 0.99 / 0.35 | 0.99 / 0.41 | 0.95 / 0.94 | 0.95 / 0.94 |
| settled after the camera rests, s | 6.1 | 7.7 | 1.3 | 3.3 | | |
| drawn set changes | 13 | 14 | 5 | 13 | 226 | 240 |
| fetches, MB | 217, 140 | 195, 140 | 41, 20 | 34, 19 | 142, 126 | 132, 117 |
| loads cancelled, queued / started | 430 / 120 | 455 / 117 | 133 / 35 | 131 / 44 | 67 / 30 | 76 / 26 |
| first splats / opening view, s | 2.1 / 4.2 | 2.5 / 4.9 | 2.0 / 4.2 | 2.4 / | 2.0 / 5.0 | 4.0 / 6.5 |
| wait before playing, s | | | | | 26.5 | 30 |

- Pan: from about 15 s to 44 s nothing at all is drawn over the wanted ground (`cAny` 0). The link is full the whole time, and most
  loads asked for are cancelled before they are needed. The staged coarse delivery happens only for the first view, so a moving
  camera has nothing coarse to fall back on.
- Zoom in: next to no holes, since the tiles held cover the ground; during the zoom none of the wanted zoom is drawn.
- Tour: it waits 26 to 30 s, then still has holes, mostly between about 23 and 34 s of the tour and just after its start.
- The delay of the first byte changed little: the pan and the tour are limited by the link's rate here.
- `cTarget` did not reach 1 after resting at z17 (0.935): the budgeted choice recomputed by the probe differs from the one on
  screen (E060), so "settled" is when nothing is on its way.
- Coarse tiles along a corridor three tiles wide from Sasebo to Nagasaki: z10 11 tiles, 2.9 MB; z11 19 tiles, 8.9 MB; z12 33 tiles,
  23 MB; z14 91 tiles, 87 MB.

Not measured: changes on screen tile by tile (only changes of the drawn set), going back to a view, ordinary dragging speeds, a
slower or faster link than 4 MB/s, a real network, frame times.

### Proposed next, largest expected effect first (none started)

1. A coarse cover under everything: tiles two or three zooms below the view's, asked for first and kept, drawn where nothing finer is.
   Worked if the pan's hole area falls from 41 s to under 4 s, for at most 10 % more bytes. Drawing coarse and fine together without
   doubled splats is the renderer's part.
2. The tour starts on the cover and refines: the route's coarse tiles first. Worked if the wait falls from about 27 s to under 5 s and
   holes after the start from about 14 s to under 1 s.
3. Pop-in: count tiles appearing, then a fade (the renderer's part). Worked if appearances without a fade are none.
4. A tour's pace follows the data (michiyuki, a new version). Worked if time under 0.95 `cTarget` halves for at most 15 % more tour.
5. Loads at once, 6 against 12, on the local server; expected to matter little while the link's rate is the limit. Not against stars
   while it is being watched after its update.

Fetching fine detail ahead during free movement is not proposed first: in the pan the link had nothing to spare.

### Decision
None yet: the order is the owner's.

## E064: fixed views and frame times of the two looks, before any change to drawing (2026-12-06)

### Question
Phase 0b of the rendering work (documents/rendering.md): from fixed cameras, how do the flat and the soft look draw, and what does a
frame cost? No change to drawing.

### Method
`scripts/render-views.mjs`: headless Brave (Chromium 158, ANGLE Metal), Apple M1 with 8 GB, macOS 27.2.1, a 1920 x 1080 canvas at device
pixel ratio 1, one page load a view, the looks switched on the layer so that both draw the same tiles from the same camera. Defaults as
the viewer sets them (real data: vivid 1.5, extent 1.3, terrain, tiles of several zooms under the 40 MB budget; fixtures: as they are).
A frame is a synchronous `map.redraw()` and a one-pixel `readPixels`, so CPU and GPU in series, not capped by the display; 3 rounds of
30 frames each for flat, soft and the map without the splats. GPU time of the layer is from timer queries.

Data: Nagasaki from the local stage 5 archive (`/Volumes/dorayaki/data/d27/tiles/dorayaki-nagasaki-s5.pmtiles`) through
`serve-throttled` (400 MB/s, entry `nagasaki-local` with the server's TileJSON); `bern-photo` (E062) and `ahn-37hn1` from the local builds;
fixtures from `npm run demo:tile`. The basemap and the terrain DEM come over the network as usual. Cameras: in the script.
Screenshots, comparison sheets and `results.json`: `/Volumes/dorayaki/data/rendering/e064/run2/` (not in Git).

### Frame times (median ms, second run; the first run agreed within 1.3 ms where it drew the same splats)

| view | tiles | splats | map only | flat | soft | soft / flat | GPU flat | GPU soft |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| bridge | 1 | 432 | 4.0 | 4.3 | 4.3 | 1.00 | 0.7 | 0.9 |
| bridge-low | 1 | 432 | 4.1 | 4.4 | 4.8 | 1.09 | 0.8 | 1.1 |
| overhang-low | 1 | 496 | 4.0 | 4.4 | 4.7 | 1.07 | 0.8 | 1.1 |
| boundary | 4 | 1,132 | 3.9 | 4.2 | 5.0 | 1.19 | 0.9 | 1.7 |
| sasebo-harbour | 48 | 3,322,201 | 6.7 | 22.0 | 39.5 | 1.80 | 18.2 | 35.3 |
| sasebo-close | 34 | 1,650,629 | 6.3 | 14.5 | 23.6 | 1.63 | 10.4 | 19.7 |
| inasa-slope | 41 | 3,229,136 | 7.2 | 20.5 | 36.0 | 1.76 | 16.3 | 31.6 |
| inasa-close | 19 | 2,777,181 | 6.2 | 19.4 | 34.5 | 1.78 | 15.2 | 30.4 |
| bern-bridge | 22 | 955,806 | 6.0 | 11.7 | 18.1 | 1.55 | 7.5 | 14.0 |
| bern-bridge-close | 24 | 1,015,289 | 7.4 | 10.7 | 15.9 | 1.49 | 6.7 | 11.8 |
| rotterdam | 38 | 2,372,031 | 6.8 | 18.3 | 31.4 | 1.72 | 14.3 | 27.1 |
| rotterdam-close | 20 | 1,207,989 | 6.9 | 11.8 | 19.1 | 1.62 | 8.2 | 15.1 |

The layer's CPU time is 0.4 ms or less a frame. Load average during the run 3 to 5 (other sessions at work; no other measurement was seen running).

### Observations
- **The default look of real data is soft**, and it already costs 1.5 to 1.8 times the flat look's frame time on these views. A limit of
  1.5 times flat, as proposed, is below what is shipped today.
- On 3.3 million splats the flat look takes 22 ms a frame here and the soft look 40 ms.
- Flat: every splat's outline is visible close up (inasa, sasebo-close, bern-bridge-close): hard-edged discs, stair steps, speckle.
- Soft: the outlines are weaker but still there, because the opaque core under the feathering is one splat; silhouettes get a halo
  (roofs, bank of the Aare). On `bridge` faint squares appear on the deck above the piers, which flat does not draw (I take them to be
  the grown, feathered splats of the pier walls reaching above the deck; not verified).
- **The set of tiles of one camera differs between page loads** on `inasa-close` (2.78 and 3.38 million splats in two runs) and
  `inasa-slope` (3.23 and 3.46); the other views drew the same. So frame times and pictures of two looks are comparable only within one
  page load, which is what the script does.
- Not measured: device pixel ratio 2, animation-frame intervals while moving, Safari, iPhone, other GPUs.

### Decision
The baseline for phase 1. hfu decided (2026-12-06) that the time limit of the new look is the soft look's frame time, today's default for real data, not 1.5 times the flat look's; beyond it the comparison is also made at equal frame time.

## E066: a coarse cover under the view, so a pan is never empty (design, 2026-12-06)

Status: **a design with an off-browser replay; E066a's two flags (`?order=coarse`, `?live=1`) and E066b's `?cover=<zoom>` are implemented and measured below.** It follows E063 (what a slow link looks like) and
E065 (what the renderer can do about it).

### Question
E063: in a pan of 46 km in 45 s over a 4 MB/s link the view had nothing drawn for about 30 s; most loads asked for were cancelled before they
were needed. The selection already starts from the coarsest tiles that touch the view, but a coarse tile is dropped from the wanted set when
finer tiles replace it, nearest tiles are asked for first (the fine, large ones), and a tile that has not arrived draws nothing. What
if the coarse tiles were asked for first, and kept under the view whatever the selection says?

### Method
`npm run simulate:loading -- <archive>` (`scripts/simulate-loading.ts`): the camera of E063's `pan` (z14, pitch 60, bearing turning, flat
ground), the budgeted selection of the viewer (40 MB, 4 million splats, tile sizes exact from the archive's directories), a link of 4 MB/s
shared by at most 6 loads, 0.1 s to the first byte, queued loads nobody wants dropped and started ones aborted, the layer's partial set as
`tile-streamer.ts` hands it over, `cAny` as E028. Three pans, each followed by 30 s at rest. Policies: **now** (the selection's order:
nearest first), **coarse first** (the same tiles, the coarsest asked for first), and **cover zN** (coarse first, plus the tiles of zoom N
over every wanted tile, asked for first, kept while they cover the view, drawn under what is finer).

### Measurements (stage 4 archive, one run each; a model, not the browser)

| pan | policy | holes, s (longest) | hole area, s | mean `cAny` | fetched MB | settled after rest, s |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 46 km in 45 s | now | 52.5 (52.5) | 32.4 | 0.57 | 137 | 7.5 |
| | coarse first | 50.5 (50.5) | 13.5 | 0.82 | 157 | 5.8 |
| | cover z10 | 2.3 (1.0) | **1.1** | 0.985 | 154 | 6.0 |
| | cover z11 | 8.8 (2.3) | 2.4 | 0.97 | 154 | 5.8 |
| | cover z12 | 22.5 (5.0) | 6.5 | 0.91 | 159 | 5.8 |
| 10 km in 30 s | now | 29.3 (16.3) | 10.0 | 0.83 | 94 | 2.0 |
| | coarse first | 26.0 (9.8) | 4.3 | 0.93 | 93 | 2.0 |
| | cover z10 | 1.0 (1.0) | **0.6** | 0.99 | 95 | 2.0 |
| | cover z11 | 1.3 (1.3) | 1.1 | 0.98 | 94 | 2.0 |
| | cover z12 | 52.0 (42.8) | 12.9 | 0.79 | 171 | not within 30 s |
| 3 km in 15 s | now | 13.3 (12.0) | 7.7 | 0.83 | 45 | 0.5 |
| | coarse first | 12.0 (8.5) | 3.3 | 0.93 | 42 | 0.5 |
| | cover z10 | 1.0 (1.0) | **0.6** | 0.99 | 44 | 0.5 |
| | cover z11 | 1.3 (1.3) | 1.1 | 0.98 | 44 | 0.5 |
| | cover z12 | 45.3 (45.3) | 20.8 | 0.54 | 121 | not within 30 s |

- The model's "now" for the 46 km pan has a hole area of 32 s; E063 measured 41 s in the browser (a different clock and an approximate
  draw model, but the same size of problem).
- Asking the coarse tiles first halves the hole area; keeping a cover at z10 takes it to about 1 s in every pan, for at most 12 % more bytes
  (the cover's tiles: 2.9 MB along the 46 km corridor at z10, 8.9 MB at z11, 23 MB at z12).
- The cover must be coarse. At z12 its tiles (about 0.8 MB each) compete with the view's own: the short pans did worse than without it. The
  cover's zoom is a parameter of the view's (here z14, four coarser): to be measured at z13 to z17.

### Design (proposed)

1. **E066a, coarse first** (`tile-streamer.ts`, a flag): within the view's set, the queue orders by zoom, coarsest first, then by distance.
   A change of the order of requests only; nothing is drawn differently.
2. **E066b, a cover** (`?cover=<zoom>`, off by default): the tiles of that zoom over the wanted set (and a margin ahead of a moving camera)
   are asked for first, protected from the cache's eviction while they cover the view, and handed to the layer beside the selected tiles.
   Needs the renderer: a cover tile and the finer tiles over it are drawn together, the finer ones in front. This is E065's
   `LayerTile.replaces` (the cover tile is the one a finer tile replaces; it is let go when its replacers have been drawn,
   `onFirstDraw`). Without it the overlap draws two sets of splats at the same surfaces. The viewer's part is the choice of the cover and its
   protection; the layer's part is the drawing (えし).
3. **E066c, the cover's zoom by the view's**, once E066b works: z(view) minus 4, within the archive's zooms.

### What would show it worked
In E063's scenarios, in the browser, one run before and after: the pan's hole area from about 41 s to under 4 s; the ten-kilometer pan
under 2 s; the tour's holes (14 s) and its wait before playing (27 s) falling; bytes fetched at most 15 % more; no more than a few percent more
splats drawn (the cover at z10: some 20,000 splats a tile); no doubled splats visible at the border between cover and finer tiles.

### Risks and what is not known
- The replay's draw model is simple: a tile either draws or it does not. Doubled splats, popping when the cover tile is let go, and the
  cost of drawing the cover are for the browser to show.
- The cover's tiles (z10) hold much coarser splats: a view held on them alone looks blurred, not empty (E063's frames at the lowest zoom
  show the whole city in blobs).
- One archive, one link rate. Tours (a known route: the cover can be planned from it) and an archive without coarse zooms are not covered.
- Hysteresis, retention of finer tiles when the camera returns, and the pace of a tour by what has arrived are other experiments (E063's
  proposals 3 to 5).

### Asked of others
- えし (renderer): `replaces` and `onFirstDraw` (E065) used for the cover; draw the cover behind finer tiles without doubled splats.
- たくみ (tiles): nothing yet. If the cover works, a lighter coarse zoom (z10 to z12 tiles of 0.1 to 0.2 MB) would make it cheaper; not asked
  until the measurements say so.

### E066a in the browser (2026-12-06): the order alone did nothing; what blocked the view was the timer

`?order=coarse` (the coarsest tiles of a view asked for and started first; `tile-streamer.ts`, `coarseFirst`) and `?live=1` (below), both off
by default, E063's `pan` once each over the same local link (4 MB/s, 0.09 s to the first byte; `scripts/e063-scenarios.js`):

| | hole area, s | mean `cAny` | worst `cAny` | drawn set changes | fetched MB | settled after rest, s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| as before | 40.5 | 0.21 | 0 | 14 | 137 | 5.7 |
| `?order=coarse` | 41.6 | 0.23 | 0 | 21 | 139 | 8.3 |
| `?live=1` | **19.3** | 0.63 | 0.25 | 171 | 137 | 5.7 |
| `?live=1&order=coarse` | **13.8** | 0.73 | 0.29 | 169 | 148 | 5.9 |

- The replay above predicted that asking the coarse tiles first would halve the hole area; the browser showed no change. The replay handed
  over every arrival at once; the viewer does not. `tile-streamer.ts` hands over what has arrived on a 250 ms timer (`progressive`), and
  **every new set the camera asks for restarts that timer**. A camera that moves at every frame (a tour, a scripted pan: each `jumpTo` ends a
  move) asks for a new set every frame, so the timer never ran out and nothing was drawn until the camera stopped: `cAny` was 0 from 15 s to 45 s.
  (A hand drag does not ask during the drag at all: the viewer chooses tiles at the end of a move.)
- `?live=1` (`liveDelivery`): the timer is not restarted, and what it hands over is the latest wanted set. The hole area falls to half,
  and `cAny` never reaches 0. Together with the coarse-first order it falls to a third (13.8 s), for 8 % more bytes fetched. The cost: the drawn
  set changes about every 0.3 s instead of a few times in the pan (more tiles appearing; E065's fade is for that).
- The hole is not gone: `cAny` is 0.35 to 0.9 through most of the pan. What the replay's cover gives (about 1 s) is still the aim:
  tiles of a coarse zoom under everything (E066b).
- Zoom in (E063's `zoomIn`, once each): no change from the order (no holes there to begin with).
- One run each. The order alone did not matter here; live delivery did. The next step to measure is the cover.

### E066b in the browser (2026-12-06): the cover took the pan's hole area from 40 s to 0.1 s

`?cover=<zoom>` (off by default, implies `?live=1`; `tile-streamer.ts` `coverOf`, `main.ts`): the tiles of that zoom over every wanted tile are
asked for before all else, kept (never cancelled, apart from the cache) while they cover the wanted tiles, drawn beside the delivered set while the camera
moves and until every tile of the set has been drawn (`layer.onFirstDraw`), then let go; the finer tiles over a drawn cover tile carry it as `replaces`.
E063's `pan` once each, the same local link (4 MB/s, 0.09 s to the first byte):

| | hole area, s | longest hole, s | mean `cAny` | worst `cAny` | mean `cTarget` | fetched MB | settled after rest, s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| as before | 40.5 | 50 | 0.21 | 0 | 0.16 | 137 | 5.7 |
| `?live=1&order=coarse` | 13.8 | 50 | 0.73 | 0.29 | 0.64 | 148 | 5.9 |
| `?cover=10&order=coarse` | **0.1** | 1.5 | 0.998 | 0.91 | 0.64 | 152 | 5.7 |
| `?cover=11&order=coarse` | 0.7 | 2.8 | 0.987 | 0.64 | 0.63 | 154 | 5.9 |
| `?cover=10` | **0.1** | 1.0 | 0.999 | 0.93 | 0.47 | 138 | 5.9 |

- The browser agrees with the replay (about 1 s for a z10 cover). A cover at z10 asked for first is enough by itself: the order of the rest
  (`?order=coarse`) adds nothing to the hole area and 14 MB of fetching (11 %); the cover alone costs 1 % more bytes.
- Time to settle after the camera rests did not change (5.7 to 5.9 s): the fine tiles still come at the link's pace. What changed is
  what is on screen while they come.
- The drawn set changes about every 0.3 s (171 changes in the pan), as with `?live=1`.
- Frames (the pan, 46 km in 45 s, `ui=none`, one run; `/Volumes/dorayaki/data/e066b/cover10/` on aalto): at 32 s the land is covered by the cover's large patches, none
  empty, coasts included (large discs extend a little over the water at the coast); at 50 s fine tiles and cover patches are drawn together and the patches show through
  as pale, flat areas over the detail (the doubled splats the design expected); at 62 s, settled, the cover is gone and nothing of it shows.
- The doubling is the renderer's to settle (E065: fade or draw behind). One run each; the pan is faster than any hand; tours, zoom, other archives
  and frame times with the cover are not measured.

### E066b on a tour (2026-12-06): the Sasebo tour, with and without the cover

E063's `tour` (`?shots=sasebo` on the local Nagasaki archive, 4 MB/s, 0.09 s to the first byte), once each, with `?live=1&cover=10`:

| | wait before playing, s | holes, s (longest) | hole area, s | mean `cAny` | fetched MB | drawn set changes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| as before | 30 (the cap) | 7.0 (4.2) | 3.8 | 0.990 | 122 | 253 |
| `?live=1&cover=10` | 25.8 | 1.5 (1.2) | 1.3 | 0.997 | 132 | 276 |

- The holes shrink to a fifth in seconds; the bytes grow 9 %. The wait before playing hardly moves (30 s is the cap on the wait; 25.8 s):
  it is the tour's own tiles, which the route-aware fetch (E029) loads first; the cover adds nothing to that.
- The one hole left is at a cut (about 32 s into the tour, `cAny` 0 in both runs): after a cut the whole view is new ground, and the cover is chosen
  from the tiles wanted now, so it has not been asked for yet. The tour knows its route: the cover's tiles along it could be in the
  plan that is fetched before playing (a few MB at z10), which would close that hole. Not done.
- `scripts/e063-scenarios.js` looked for the word "Finished" to end the `tour` run; the control shows a time and signs now (michiyuki 0.2), so it
  ended at its 400 s limit, with the tour over long before. The holes counted are from samples with `cAny` under 0.99, which idle
  samples do not add to, but the run's length and the means are over the idle time too. The script now ends a run when the tour's clock has stopped for 10 s.
- One run each, one tour, one archive.

### E066c on a tour (2026-12-07): the cover of the route in the plan

The tour's plan (E029, `tour-plan.ts`) now adds the tiles of the cover zoom over every tile the tour wants (`coverZoom`, set when `?cover=` is):
they are due at the start (few and small) and kept as long as the route passes over them, so the cover is there from the first frame and after a
cut the new ground already has one. The Sasebo tour (E063's `tour`, local Nagasaki archive, 4 MB/s, once each):

| | wait before playing, s | holes, s (longest) | hole area, s | mean `cAny` | fetched MB |
| --- | ---: | ---: | ---: | ---: | ---: |
| as before | 30 (the cap) | 7.0 (4.2) | 3.8 | 0.990 | 122 |
| `?cover=10` (the cover from the view only) | 25.8 | 1.5 (1.2) | 1.3 | 0.997 | 132 |
| `?cover=10` with the route's cover in the plan | 30 (the cap) | **0.5 (0.3)** | **0.3** | 0.998 | 108 |

- The hole at the cut (about 32 s into the tour) is gone; what is left is 0.5 s in all. The wait before playing did not change (it hit its
  30 s cap): the tour's own tiles dominate it. The fetched bytes vary between runs by tens of MB (the tour's look-ahead); one run each.
- Not measured: the radio department tour with it (its archive is on a host that is not ours; a local copy was used for the tour itself, not for this
  comparison), other tours, a hand drag.

### Decision
None yet: whether `?cover=10` (with its `?live=1`) becomes the default for tours and scripted moves, and what to do about the doubled splats at the border, are hfu's.

### E065 step 1: the layer's entry points (2026-12-06, hfu: the entry points first)
`LayerTile.replaces`, `layer.setLoadState({ moving, settled })` (with `getLoadState`), `layer.onFirstDraw(tile, ms)` and `layer.replacesOf(tile)`
(demo/src/surfel-layer.ts). Nothing is drawn differently: `replaces` and the load state are kept for the looks to come; `onFirstDraw` is
told once for each tile of the set after the first frame that submitted its draw calls (the CPU time of the submission, not of the GPU),
and again for a tile that left the set and came back. A throwing callback is logged and does not stop the frame. Tests: `test/surfel-layer.test.ts`
(348 pass). The viewer's part (computing `settled`, filling `replaces`, writing the per-tile record) is みちゆき's and not done.

## E067: surface splatting behind `?look=surface` (phase 1, 2026-12-07 and 12-11)

### Question
Can the splats of one surface be averaged into one color, instead of one splat winning each pixel, within the soft look's frame time (the
limit hfu chose, E064)?

### Method
Three passes (documents/rendering.md; demo/src/surface-splat.ts, gpu-surfels.ts, surfel-layer.ts): in the layer's `prerender`, a
**visibility pass** writes the nearest depth into the layer's own target, and an **attribute pass** adds `(color x w, w)` into an `RGBA16F`
texture with `w = exp(-4 r²)` over the ellipse, for the fragments within a tolerance of that depth; each splat is drawn toward the viewer by
the tolerance, 0.04 of its own radius, so the visibility depth stays the true front depth. In `render`, one triangle over the screen divides
color by weight and writes the front depth, so the terrain and the layers' depth order still work. Without half-float render targets, or with
depth testing off, the layer draws flat.

Measured with `scripts/render-views.mjs --published --looks flat,soft,surface` (as E064; the layer's GPU time now includes the offscreen
pass): Apple M1, headless Brave, 1920 x 1080, pixel ratio 1, one page load a view. The external disk was not attached, so the real data came
from the published tilesets (stars `dorayaki-nagasaki?v=20261208a`, Source Cooperative for Bern and Rotterdam), not the local builds of
E064: numbers are comparable within this table, not with E064's. Pictures and raw results: `demo/build/e067/` (not in Git).

### Frame times (median ms)

| view | tiles | splats | map only | flat | soft | surface | surface / soft |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| bridge | 1 | 432 | 5.1 | 4.4 | 4.6 | 5.0 | 1.09 |
| bridge-low | 1 | 432 | 5.5 | 5.1 | 5.7 | 5.9 | 1.04 |
| overhang-low | 1 | 496 | 5.3 | 5.2 | 6.1 | 5.9 | 0.97 |
| boundary | 4 | 1,132 | 5.3 | 5.3 | 6.4 | 5.3 | 0.83 |
| sasebo-harbour | 51 | 3,655,004 | 8.0 | 24.6 | 43.2 | 44.0 | 1.02 |
| sasebo-close | 31 | 1,396,120 | 7.7 | 13.8 | 21.6 | 22.3 | 1.03 |
| inasa-slope | 36 | 2,750,227 | 8.2 | 19.9 | 33.0 | 33.1 | 1.00 |
| inasa-close | 25 | 3,914,091 | 7.3 | 25.9 | 45.6 | 46.3 | 1.02 |
| bern-bridge | 22 | 955,806 | 7.1 | 11.9 | 17.3 | 18.2 | 1.05 |
| bern-bridge-close | 24 | 1,015,289 | 9.0 | 11.8 | 16.7 | 17.7 | 1.06 |
| rotterdam | 27 | 1,940,227 | 8.3 | 17.0 | 27.4 | 27.9 | 1.02 |
| rotterdam-close | 20 | 1,207,989 | 8.7 | 13.2 | 20.3 | 20.9 | 1.03 |

On the real views the surface look takes 1.00 to 1.06 times the soft look's frame time (1.50 to 1.79 times the flat look's). Its main-thread
time is 1.1 to 1.7 ms a frame against 0.4 ms or less for the others (not looked into; the per-frame `getParameter` of the depth range is
a suspect).

### Parameter study (pictures only, 2026-12-07; sasebo-close, inasa-slope, bridge and overhang fixtures)
- Tolerance 0.2 to 0.6 splat radii: what lies behind a surface shows through it (piers through the bridge deck, dark spots on white roofs),
  and forest becomes an even blur. 0.02 to 0.08: clean. Chosen: 0.04.
- Weight exponent 8: holes where splats overlap little (the fixtures turn into a lattice). 2: more blur. Chosen: 4.

### Observations
- Where splats overlap, the outlines of the discs go and the surface reads as continuous (the forest of Inasa most of all); there are no
  halos at silhouettes, which the soft look has.
- Where splats do not overlap (separate crowns in Bern), they stay discs: the look cannot join what the data does not cover.
- Long thin splats average into streaks in places (Rotterdam roofs).
- The `bridge` and `overhang` fixtures keep deck, underside, piers and faces apart; a faint mix remains at the foot of the piers and along
  the overhang's lower edge, where two surfaces lie within the tolerance.
- Silhouettes are not anti-aliased (no coverage), and splats under a pixel are not filtered yet (phase 2).
- Labels stay in front and the terrain occludes as before in these views.
- Not measured: moving camera, pixel ratio 2, Safari, iPhone, other GPUs.

### Decision
hfu (2026-12-11): the surface look is a **candidate** for the default look of real data. The default is still soft.

Before it can replace soft (each a separate step, none done):
1. hfu looks at it on real machines (a Retina display, Safari, iPhone). The public site has to be rebuilt for that (`npm run site`).
2. Frame times at device pixel ratio 2, with the camera moving, and while a tour plays, against soft.
3. With the cover (`?cover=`, E066): the cover's splats are averaged with the finer ones over them while loading; the layer should keep the
   cover behind (`LayerTile.replaces`).
4. The fallback to flat on a browser without half-float render targets is tested only with a stand-in context.
5. The frame renderer (`?render=`, tour videos) with this look has not been run.
6. Known looks to judge or improve: streaks from long splats, the mix at the foot of the fixture's piers, no filtering of splats under a
   pixel (phase 2).

## E068: stochastic alpha in WebGL2, and the order the tiles are drawn in (issue 167, 2026-12-11)

### Question
Issue 167, from SuperSplat 3.0: (1) can "responsive while moving, exact when still" be built with stochastic alpha in our WebGL2 layer, and
what does it cost and look like against flat and soft; (2) do we draw tile by tile, and does that show?

### What the sources say (read, not run)
- SuperSplat's last 2.x release (v2.32.5, WebGL2) has no dithered or stochastic path in its shaders.
- SuperSplat 3.0 requires WebGPU; its "Stochastic Alpha" draws opaque, depth-tested splats with per-fragment coverage during movement and a
  sorted, blended frame once the view settles ([announcement](https://blog.playcanvas.com/new-in-supersplat-editor-3-0-rebuilt-on-webgpu/)).
  In the PlayCanvas engine the unified renderer's `stochastic` option is for the WebGPU GPU-sort renderer; its older per-component path has a
  WebGL dithered mode too (`gsplat-instance.js`: blue noise, no blending, depth writes).
- So WebGPU is not needed for the technique: it is a discard and a depth write. Its purpose there is to avoid sorting translucent Gaussians,
  which Dorayaki does not do.

### Method
`?look=stochastic`: one pass of the soft look's grown splats; inside the core every fragment is kept, outside it with the soft look's
opacity as the probability (interleaved gradient noise of the pixel, shifted per splat), opaque, depth written. Measured with
`scripts/render-views.mjs --published` (Apple M1, headless Brave, 1920 x 1080, published tilesets, one page load a view): still frames,
frames with the camera turning back and forth by 2 degrees (`--sway 2`), and each look drawn with the layer's tiles reversed (`--order`).
Pictures and results: `demo/build/e068/` (not in Git).

### Frame times (median ms)

| view | flat still | soft still | stochastic still | flat moving | soft moving | stochastic moving |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| sasebo-harbour | 23.1 | 40.5 | 24.3 | 28.0 | 47.5 | 28.4 |
| sasebo-close | 15.4 | 24.5 | 16.5 | 17.6 | 27.8 | 19.6 |
| inasa-slope | 20.5 | 33.6 | 22.2 | 27.4 | 44.3 | 29.7 |
| inasa-close | 23.7 | 41.2 | 26.1 | 24.5 | 39.7 | 26.7 |
| bern-bridge | 12.1 | 17.6 | 12.7 | 14.0 | 21.7 | 14.7 |
| bern-bridge-close | 11.8 | 17.0 | 12.6 | 13.8 | 20.8 | 15.8 |
| rotterdam | 17.2 | 27.8 | 18.5 | 22.8 | 38.3 | 25.3 |
| rotterdam-close | 13.1 | 20.4 | 14.8 | 16.2 | 26.5 | 18.4 |

Stochastic: 1.05 to 1.13 times flat still (1.01 to 1.14 moving), 0.60 to 0.76 times soft. The moving numbers were taken at a load average
rising to 6.

### Does it look like the soft look?
Not more than flat does. Mean absolute difference from the soft picture over the 8 real views (0 to 255): flat 1.2 to 4.7, stochastic 3.2 to
10.4; after a 5 x 5 box blur, which removes most of the grain, flat 0.7 to 3.5 and stochastic 1.2 to 4.4. It draws a fringe of grain around
splats (it writes depth where the soft look only blends), which would shimmer in motion (not watched in motion).

### Draw order (share of pixels that change when the tiles are drawn in reverse order)

| look | pixels changed | by more than 8 levels |
| --- | ---: | ---: |
| flat, stochastic | under 0.02 % (ties in depth) | under 0.01 % |
| surface (E067) | under 0.3 %, by 1 level (float sums) | none |
| soft | 0.4 to 2.8 % | up to 0.66 % |

Drawing the same order twice changes nothing in any look. The layer draws tile by tile, in the order of the delivered set, which the mixed
selection sorts by distance from the camera (`mixed-selection.ts`), so the order changes as the camera moves. **Only the soft look depends
on it**, in the overlapping feathered rims. That this shows as popping while moving was not watched.

### Observations
- A dithered "motion" mode gains nothing here over flat while moving: about the same cost, farther from the settled soft picture, and grainy.
  For opaque surface samples the cheap frame already exists.
- The one global pass issue 167 asks about exists in the surface look (E067): sums do not depend on order.
- Not measured: a tour's playback, Safari, iPhone.

### Decision
Open for hfu. Proposed: do not adopt the stochastic look. If a cheaper moving frame is wanted, draw flat while `moving` and the chosen look
when settled (E065 proposal 3; the viewer already computes the state with `?cover=`). For the soft look's order dependence, either keep the
tiles in a stable order in the layer (a few lines, changes today's rims once) or let the surface look replace it.

## E069: the same Surfel Blocks on EqualTiles (HEALPix) tiles, stage 1 (2026-12-15)

### Question
Does "horizontal addressing uses tiles, tile contents use surfels" hold when the tiles are not Web Mercator squares? Can version 6 blocks be
carried unchanged on EqualTiles (equal-area HEALPix face tiles, spec 0.1 draft) and drawn on the ordinary map?

### Method
One 2017 NYC lidar tile of Midtown (13,307,958 points, colored from the 2018 orthoimagery; a local build, not published). The z17 build of
it (16 tiles) against order 15 (`npm run equaltiles:build`), the same merge rule and voxel edge (0.905 m), the per-tile splat target and cap
scaled by tile area. A block's x, y become the tile-local face coordinates; the placement is a 2 x 2 matrix per tile
(`src/equaltiles/frame.ts`), for which the shader takes a matrix where it took the tile width. `demo/equaltiles.html?set=hp|z17` loads every
tile of a set: no selection, no lower orders, no PMTiles. The HEALPix index math is EqualTiles' own (MIT), copied.

### Measurements

| | z17 (Web Mercator) | EqualTiles order 15 |
| --- | ---: | ---: |
| tiles | 16 | 24 |
| splats | 1,266,325 | 1,248,593 |
| bytes | 15,197,148 | 14,984,267 |

- The affine frame is within 4 mm of the exact projection at the tile corners.
- Height grids of the two sets (0.5 m cells, shifts of up to 2 m in 0.5 m steps): the best shift is zero. Mean height difference there
  2.2 m (differences capped at 10 m), from the different voxel grids in a city of vertical faces; at a 0.5 m shift 3.7 m.
- Seen from the same cameras, no difference was found by eye.

### Observations
- The block format did not change.
- At this latitude a tile is not square on the ground: a parallelogram with edges about 34° either side of north.
- One small area shows nothing about what equal area would give (world coverage, high latitudes): sizes are as expected equal.
- Not done: tile selection, lower orders, PMTiles per face, several faces, the class plane, the main viewer.

### Decision
Stage 1 is kept as an experiment. Stage 2 (selection, lower orders) is for the owner to decide.

## E070: EqualTiles served as archives and selected by the viewer, stage 2 (2026-12-15)

### Question
Can the viewer stream EqualTiles splat tiles as it streams map tiles: several orders, chosen by view under the budget, from static files?

### Method
The nine-tile Midtown East area of the published build (98,442,375 points). `npm run equaltiles:build` now takes several LAS files and writes
orders 15 to 9 from the points (a shard per order-15 tile, so memory follows voxels), one PMTiles archive per face (z = order, x = ix,
y = iy) and `equaltiles.json`. In the viewer an EqualTiles tile is addressed as z/x/y with z = order + 2 and the face folded into x
(`src/equaltiles/address.ts`), so the streamer and the budgeted selection are unchanged; the index says where a tile lies
(`point`) and how it is placed (`place`). `?fixture=nyc-midtown-equaltiles` on the dev page, beside `nyc-midtown` (z17).

### Measurements

| | z/x/y (published) | EqualTiles |
| --- | ---: | ---: |
| zooms or orders | z6 to z17 | orders 9 to 15 |
| tiles | 170 | 228 |
| finest tiles / splats | 110 / 7,726,821 | 147 / 7,571,768 |
| archive bytes | 114,903,534 | 116,577,137 |
| drawn at the start view | 14 tiles, 0.78 M splats, 9.4 MB | 22 tiles, 0.95 M splats, 11.4 MB |

### Observations
- Close up (map zoom 17.2) no difference was seen by eye between the two. At the start view (15.6) part of the foreground was coarser in one
  place and finer in another: the refinement threshold falls differently on rhombic and square tiles.
- The flat per-tile frame is off by 16 m at a tile corner at order 9 (0.65 of a tile pixel) and by more than a pixel below it, so orders
  under 9 are not built: below about map zoom 11 there is nothing to add.
- The viewer's range of face coordinates for a rectangle is sampled; a view that crosses a face edge was not tried (Midtown is one face).
- Not done: several faces, the class plane, high latitudes, an EqualTiles basemap or terrain (the Web Mercator ones are used).

### Decision
Proposed for publication beside the z/x/y build, with the owner's go.

## E071: the layout of EqualTiles SPEC.md (2026-12-15)

### Question
EqualTiles has a specification draft (SPEC.md v0.1, https://github.com/kenjiyoshidahome2026-bit/equaltiles, CC BY 4.0) and a MapLibre plugin
(https://github.com/yuiseki/maplibre-gl-equaltiles). How far does the E070 bundle already follow the spec, and what does it take to follow it?

### Method
Read SPEC.md sections 1 to 7 and compared. Already the same: faces, NESTED numbering, `healpix.ts` (identical to the spec repository's
`lib/healpix.ts` apart from our header), one PMTiles per face with z = Norder, x = ix, y = iy, y up. Different: the catalog was
`equaltiles.json` with `faces` as an object; the archives were named `<name>-N3.pmtiles` and carried a `dorayaki` metadata section.
Changed (`src/equaltiles/catalog.ts`): `index.json` as in section 7 (`faces` a list of {face, file, tiles, bytes}, `format`, `minOrder`,
`maxOrder`, totals), files `face{f}.pmtiles`, the `healpix` section of section 6 in the archive metadata. The builder's finest-tile list is
`finest.json`. Additions that are not in the spec: `kind: "surfels"`, `bounds` and `center` in the catalog; the viewer refuses a catalog
without `bounds`. `layers` and `extent` are left out (a Surfel Block has no layers). The viewer's internal address (z = order + 2, face folded
into x) is not on disk and stays.

### Measurements
The nine-tile bundle repacked from the loose tiles (same 228 tiles; archive 116,577,149 B, the metadata being longer): the viewer reads it
from `index.json` and `face3.pmtiles` in the dev page, splats drawn as before. Three catalog tests; 367 tests pass.

### Observations
- The spec's way to carry 3D content is a standard MLT container (building meshes in section 5). The Surfel Block frame (tag 0xD0, experimental)
  is not read by a standard MLT decoder, which skips it by its declared length: a point to settle with the spec's author before proposing `kind: "surfels"`.
- The plugin's native mode puts the 12 faces in an 8 x 8 plane (grid z = order + 3); it matters only for drawing in MapLibre's HEALPix CRS.
- Not tried: a catalog from another bundle (it has no `bounds`), several faces, a view across a face edge.

### Decision
Follow the spec's layout for what Dorayaki publishes. The published nine-tile bundle moves to `nyc-midtown-equaltiles/` (`index.json`, `face3.pmtiles`)
on Source Cooperative with the owner's go; the old `dorayaki-nyc-midtown-equaltiles*` files were deleted there on 2026-12-16 at his go. Proposing `kind: "surfels"` to the
spec's author is for the owner to approve, with the text shown first.

## E072: EqualTiles on a Sasebo area, against z/x/y from the same points (2026-12-15)

### Question
Does the EqualTiles bundle (E069 to E071) carry a second area with a different latitude and a different recipe constant (a z17 tile is 255.9 m wide at Sasebo, 231.7 m at Midtown),
and how does it compare with the production z/x/y build of the same points?

### Method
Two Open Nagasaki sheets of central Sasebo (`01JE3513`, `01JE3531`, JGD2011 zone I, 13,809,467 points), the same LAS files built twice, single process, low priority:
`npm run equaltiles:build` (orders 15 to 9) and `npm run build:tiled` with the production recipe (D24, E035, D30, D31; no color match). Both with
`DORAYAKI_NOCOLOR=drop` (no point was dropped in these sheets). Two changes to `scripts/equaltiles-build.ts`: the z17 tile width that the voxel edge, the splat target and the cap
follow is computed from the centre latitude of the points (`DORAYAKI_Z17_WIDTH` overrides it; the Midtown value 231.66623 was a constant), and `DORAYAKI_NOCOLOR=drop` as in `build:tiled`.
The viewer reads both through local places (`sasebo2`, `sasebo2-hpx`, uncommitted tiles under `demo/tiles`).

### Measurements

| zoom / order | z/x/y tiles, bytes | EqualTiles tiles, bytes |
| --- | ---: | ---: |
| z17 / 15 | 35, 23,838,198 | 55, 23,232,365 |
| z16 / 14 | 12, 5,827,608 | 20, 5,731,918 |
| z15 / 13 | 4, 2,125,800 | 8, 2,390,015 |
| z14 / 12 | 2, 521,820 | 3, 566,844 |
| z13 / 11 | 2, 113,664 | 1, 112,776 |
| z12 / 10 | 1, 26,178 | 1, 22,776 |
| z11 / 9 | 1, 5,873 | 1, 5,171 |
| z10 to z6 | 5 tiles, 2,676 B | none (orders under 9 are not built) |
| archive | 32,462,745 B (62 tiles) | 32,062,566 B (89 tiles) |

- Build time at low priority: 81 s (z/x/y, 1 worker) and 177 s (EqualTiles). Worst frame error 10.1 m (order 9 tile corner).
- At `#map=16.4/33.1768/129.7215/-30/62` the viewer drew 14 tiles, 820,087 splats, 9.8 MB (z/x/y) and 22 tiles, 716,157 splats, 8.6 MB (EqualTiles); the two views look alike by eye.

### Observations
- Bytes per level agree within about 10 %; EqualTiles has 1.5 to 2 times the tiles at the finest levels (an order 15 tile is 199 m wide, a z17 tile 256 m).
- The whole area is one face (face 1); the same holds for the whole of Nagasaki Prefecture (a sampled grid over 128.4 to 130.5 E, 32.5 to 34.8 N).
- The viewer needs range requests for the archive: Python's `http.server` does not give them; esbuild's `--servedir` does.
- Not done: a larger area, a view across more than one tile at a coarse order, the orders under 9 (the zoom 6 to 10 tiles of z/x/y have no counterpart), the class plane, color offsets.

### Decision
Proposed for the owner: keep the builder change; orders 9 to 15 behave as at Midtown. Whether and how to add distant tiles under order 9 (a per-splat exact placement) is open, to be decided after this trial.

## E073: distant orders (5 to 8) by exact placement below order 13

Question: can EqualTiles carry distant tiles (z/x/y zooms 6 to 10) if the points are built again for each order? The flat 2 x 2 frame of a tile is off by 0.8 px at order 8, 3.3 px at order 6 and 7 px at order 5 (tile corners, Sasebo), which was why E070 stopped at order 9.

Change (`scripts/equaltiles-build.ts`, `src/equaltiles/frame.ts`): below order 13 (`EXACT_BELOW`) a point is placed by the exact projection (`exactMetres`) before the frame's inverse is applied, so the viewer's affine map returns the exact position. Inside the tile the error is 0 (p95 = 0 down to order 4); only a band at the edge remains, where the position falls outside [0,1) and is clamped (largest at Sasebo: 0.5 px order 8, 0.85 px order 7, 1.7 px order 6, 5.1 px order 5, 9.8 px order 4). Test: `test/equaltiles-frame.test.ts` (368 pass).

Trial: the two Sasebo sheets (13,809,467 points), orders 15 to 5, `DORAYAKI_NOCOLOR=drop`, low priority: 93 tiles, 32,064,632 B, no error. Orders 5 to 8 add 4 tiles of 70, 155, 419 and 1,235 B (2, 9, 31, 99 splats); order 9 5,195 B. Orders 9 to 15 are the same as in E072. The viewer (`?fixture=sasebo2-hpx`, zoom 7 to 17) draws the area at zoom 11.5.

Open: the lowest order worth building (6 or 5; the edge band), building low orders from the children's splats (D30) instead of reading all points again for each order, an area of more than two sheets (after the Nagasaki build; memory), the distant-tile policy for the whole prefecture.

## E077: distant orders from the children's splats (D30), the color work at scatter, ten sheets

Changes to `scripts/equaltiles-build.ts` and `src/pointcloud/pyramid.ts` (`memberOf`, `mergeMembers`; `mergeChildren` unchanged, tests 368 pass):
- `DORAYAKI_PYRAMID_BELOW=<order>`: the orders below it are made from their four children's tiles as written, merged by moments in the parent's metres (children placed where the viewer puts them, parents stored through the inverse frame, so E073's exact placement holds). No point is read again for those orders.
- `DORAYAKI_COLOR_MATCH` (E033), `DORAYAKI_COLOR_OFFSETS` with `DORAYAKI_COLOR_CODES` (E051; the sheet's index is its line in the build's codes file) at scatter, per sheet, the local ground from the sheet's own points.

Two Sasebo sheets, orders 15 to 5 (`DORAYAKI_PYRAMID_BELOW=13`): 93 tiles, 32,162,632 B (from points: 32,064,632 B); orders 5 to 8 have 6, 16, 43 and 115 splats (118 to 1,427 B), 10 to 20 % more than from points. Area-weighted mean color of the order 15 tiles: 106.3 / 112.1 / 108.3 without the color work, 92.3 / 99.6 / 94.5 with it; the published s6 z17 tiles of the same area: 92.9 / 100.3 / 95.5.

Ten sheets around Sasebo (01JE3511 to 3514, 3521 to 3523, 3531 to 3533; 86,131,718 points), orders 15 to 5, color work on, low priority beside the Nagasaki build: 634 s, 1.1 GB peak, 375 tiles, 189,531,510 B; order 15: 240 tiles, 151 MB, largest tile 1.2 MB. Orders 5 to 9: 2, 2, 3, 3, 3 tiles.

Not yet: a view of the distant orders against z/x/y, the class plane, the whole prefecture (one face, 80 k tiles at order 15; the scatter reads each LAS whole), hosting.

## E078: the EqualTiles builder in phases, for the whole prefecture

`scripts/equaltiles-build.ts` takes `EQ_PHASE`: `scatter` (the inputs into shards, `<work>/<face_ix_iy>/<sheet>.bin`, a marker in `<work>/.done` per sheet; restartable, several processes on different sheets), `tiles` (`EQ_SLICE=i/n`: the orders from `DORAYAKI_PYRAMID_BELOW` (13) up, the groups of order 13 tiles dealt to n processes) and `pyramid` (the lower orders from the children's splats, the archive); `all` (default) runs them in one process as before. `scripts/ops/equaltiles-full.sh scatter|tiles|pyramid` runs the phases over a codes file (the Nagasaki build's, `<CODE>-<project>` entries from zips-hidden/): a sheet is unzipped, scattered and its LAS removed, `LANES` at a time; nothing is uploaded.

Check: the two Sasebo sheets in phases (scatter, two tile slices, pyramid) give the same archive as in one process (32,064,209 B against 32,064,208 B; the 1 B is the metadata). Three sheets (21,455,700 points) through the script, two lanes and two slices, low priority: scatter 40 s, tiles 71 s, pyramid 3 s; 158 tiles, 49,076,537 B.
Not run: the whole prefecture (after the Nagasaki z/x/y build; it needs the zips under `on/zips`, the E051 tables and about 15 B a point of shards on the big disk).

## E079: tile boundaries on the authalic latitude (the ellipsoid), and the shard hash measured

Question: `healpix.ts` takes the geodetic latitude as the latitude of a sphere, so a tile is equal in area only on that sphere. Can the boundaries be drawn on the authalic latitude (areas of the WGS84 ellipsoid in proportion to sin of it) while everything inside a tile stays geodetic?

Change: `src/equaltiles/geo.ts` is the one place latitude goes in and out (`lonLatToXYF`, `xyfToLonLat`; healpix.ts stays as upstream); `DORAYAKI_EQ_LATITUDE=authalic` in the builder (every phase the same), `latitude` in the catalog and the archive's `healpix` metadata (absent = geodetic), set by the viewer from the catalog before any address is computed. Default geodetic: the earlier trials (Sasebo, NYC Midtown) stay valid. The frame (frame.ts), the Surfel Block and the placement are unchanged. Tests: `test/equaltiles-latitude.test.ts` (374 pass).

Measured: authalic latitude differs from geodetic by 0.117 degrees (13 km) at Sasebo, at most 0.1283 degrees at 45 degrees north; the round trip is exact to 1e-12 degrees (1e-8 within 0.0001 degrees of a pole). Eight Sasebo sheets (75,077,964 points), orders 15 to 5, geodetic against authalic: order 15 tiles 200 against 195, all tiles 314 against 301, archive 165,767,498 B against 168,373,188 B (+1.6 %); phases 53/142/4 s (authalic) against 53/166/5 s. Area of an order 15 tile on the ellipsoid against the nominal 4 pi Ra^2 / (12 4^15): geodetic -0.0465 % for every tile here (spread 0.0004 %), authalic 0.0000 %. Both variants draw in the viewer without errors.

Shard hash (E078, DORAYAKI_SHARD_HASH=1) on the same eight sheets, run after the plain run: scatter 69 s against 53 s, tiles 182 s against 166 s, the archive byte-identical (a +14 % in time, which the second run's warm zip cache should have lessened).

Not done: a build of the same points as z/x/y to compare tile for tile (the Nagasaki z/x/y build's color offsets are keyed to the sheet's index in the full codes file); the whole prefecture; the viewer's own timings. Decision (use authalic for the full build, and the hash) is the owner's.

## E074: where the GPU time of a frame goes, flat, soft and surface (2026-12-17)

### Question
Display speed (E064: soft costs 1.5 to 1.8 times flat; surface costs as much as soft, E067). Before changing any shader: is a frame limited
by the splats' vertex work, by the pixels they fill, or by the two passes of soft and surface?

### Method
`scripts/render-views.mjs --frames` with three new settings on a look: `@extent=0.001` (the same splats drawn under a pixel, so almost
no fragments are left), `@count=0.5` (half of every tile's splats), and `--dpr 2` (a 3840 x 2160 canvas: four times the pixels). Looks
take turns on one page load, 2 rounds of 25 frames, median of a synchronous `redraw()` plus a one-pixel `readPixels`; GPU time from timer
queries around `prerender` and `render`. Views: `sasebo-harbour` (3.2 million splats) and `inasa-close` (2.8 to 3.3 million), local
stage 5 archive. Machine: **Apple M4, 16 GB (the second Mac, not E064's M1)**, headless Brave 156, load about 1.5 to 2.7. The page and
tiles were served from the first Mac over an SSH tunnel; the numbers are GPU and frame times, not loading. The EqualTiles build was
running on the first Mac, which is why E064's machine was not used. Results (not in Git): `demo/build/e074/`.

### Results (layer GPU ms; frame ms in the text; sasebo-harbour / inasa-close, dpr 1)

| look | as is | `@extent=0.001` | `@count=0.5` |
| --- | ---: | ---: | ---: |
| flat | 15.3 / 13.3 | 11.6 / 11.5 | 7.8 / 7.0 |
| soft | 28.3 / 26.1 | 23.1 / 22.9 | 14.4 / 13.5 |
| surface | 33.5 / 29.5 | 24.2 / 24.2 | 17.6 / 16.0 |

The map without the splats takes 5.8 ms a frame. At dpr 2 the same views take 15.9 / 13.7 (flat), 30.7 / 26.3 (soft) and 39.1 / 31.7
(surface) GPU ms: four times the pixels cost 0 to 1 ms more for flat, 0 to 2.4 for soft and 2 to 5.6 for surface.

### Observations
- **The frame is limited by work per splat, not by pixels.** Halving the splats halves the time (0.49 to 0.53 of the whole). Shrinking every
  splat to nothing removes a quarter at most (flat 24 %, soft 18 %, surface 28 %). Four times the pixels barely moves it. The vertex
  work (the 12-byte record decoded again in each of the four vertices of a quad, the quaternion, three `exp2`, the grade) and triangle
  setup are about three quarters of flat and soft.
- **Soft is flat twice** (1.85 times): it draws every splat in two passes, each paying the whole vertex work. Surface likewise
  (visibility, attribute), and its fragment part is the largest (9 ms at 3.3 million splats), from the blending into half floats.
- Surface's layer CPU time is 1.1 to 1.5 ms a frame against 0.4 for flat (as in E067); not a limit at these sizes.
- Not measured here: the first Mac (M1, the E064 baseline), Safari, iPhone, a moving camera. A tile-based GPU (Apple's) may weigh
  the vertex and fragment parts differently on the M1 than on the M4; the shares above are the M4's.

### What follows (proposed, not done)
1. Cut the vertex work: a visibility pass needs no color, grade or shading (a shader variant for each pass); decode once for the four
   corners (one vertex of a point, or a transform-feedback copy at 3 times the memory); drop splats under a pixel before the decode.
2. One pass instead of two for soft and surface where the picture allows (the stochastic look is one, E068, and costs flat's).
3. The surface look's resolution is not worth lowering (pixels are not the limit); lowering the splat count is (selection, みちゆき).
4. Hiding the stalls of `gl.finish()` and the uploads while a tile set changes is a separate, smaller piece (not measured here).

## E075: three cuts of the vertex work, none of which shortens the frame (2026-12-17)

### Question
E074's first proposal: the frame is limited by work per splat, so cut the vertex work. Three cuts, each tried alone on top of the
last, picture unchanged: (1) a program of its own for the surface look's visibility pass (the vertex shader without the color and
shading work, a fragment shader that reads no varying); (2) an early cull in the vertex shader: from the three position fields and the
scale codes, a splat none of whose corners can be inside the side planes or in front of the eye is dropped before the rotation and the
color are decoded; (3) the quaternion decoded without an array indexed by the largest component (a dynamic index of a local array).

### Method
As E074: `scripts/render-views.mjs`, the second Mac (Apple M4), headless Brave, a 1920 x 1080 canvas, 2 rounds of 25 frames, GPU time of
the layer from timer queries; a baseline of the unchanged code in the same session, then each change. Views with the same tile set in
both runs only are compared (the set differs between page loads on the large views: 47 or 48 tiles at Sasebo harbour). Pictures: the
same views, a pixel difference; two runs of the same code gave identical pictures, so a difference is the change's. Results (not in
Git): `demo/build/e075/`.

### Results (layer GPU ms, baseline -> cut 1 and 2 -> cut 3)

| view (splats) | flat | soft | surface |
| --- | ---: | ---: | ---: |
| sasebo-close (1.65 M) | 7.51 -> 7.59 -> 7.58 | 14.62 -> 14.61 -> 14.63 | 18.03 -> 17.86 -> 17.95 |
| bern-bridge-close (1.02 M) | 5.73 -> 6.00 -> 6.23 | 8.97 -> 9.00 -> 8.95 | 11.05 -> 10.93 -> 10.89 |

The large views (3.2 to 3.4 million splats; the tile sets differ between runs) moved by 0 to 3 % either way, within the run-to-run
spread. The cull drops nothing to speak of in these views: the selection already chooses the tiles that touch the view, and with the
cull switched off in the same page load the pictures are identical (0.000 % of pixels over 8 levels). The rewritten quaternion decode
changed 0.03 to 0.27 % of the pixels slightly although the arithmetic is the same on paper (not examined further).

### Observations
- **None of the three shortens the frame on the M4**, so E074's reading that the vertex arithmetic is three quarters of the frame
  is not what these cuts act on. What scales with the splat count and not with the pixels may be the cost per primitive and per vertex
  output (on a tile-based GPU every triangle is binned and its varyings are stored before any pixel is shaded): 2 triangles and 4 sets
  of varyings a splat, in 2 passes for soft and surface. That is a guess; it is not measured.
- Not tried: one primitive a splat (a point, or one large triangle whose outside is discarded), fewer varyings, and any of this on the
  M1 (E064's machine), where the shares may differ.

### Decision
Not adopted; the code was reverted. Next, if the frame time matters: measure what one primitive a splat costs (a point, a single
triangle), and take the same measurements on the M1 and an iPhone before any shader work.

## E076: one primitive a splat is slower than the quad (2026-12-17)

### Question
E075's guess: what scales with the splat count may be the cost per primitive (two triangles and four sets of varyings a splat). Draw
each splat as one primitive instead and see.

### Method
As E074 and E075 (the second Mac, an Apple M4, headless Brave, 1920 x 1080, 2 rounds of 25 frames, timer queries; the three looks).
Three geometries on the same instanced draw, for measurement only (a debug setting, reverted): **quad** as now (a triangle strip of 4
vertices); **triangle**, 3 vertices from `gl_VertexID` at (-1,-1), (3,-1), (-1,3), which covers the quad and twice its area, the outside
discarded by the existing circle test; **point**, a point sprite of the splat's projected diameter (at most 256 px; round, so ellipses
become discs and the picture changes). Results (not in Git): `demo/build/e076/`.

### Results (layer GPU ms: quad / triangle / point)

| view (splats) | flat | soft | surface |
| --- | ---: | ---: | ---: |
| sasebo-close (1.4 M) | 7.0 / 19.6 / 17.0 | 12.6 / 39.0 / 33.2 | 15.7 / 39.6 / 33.8 |
| bern-bridge-close (1.0 M) | 5.6 / 14.1 / 12.3 | 9.0 / 28.0 / 23.9 | 11.1 / 28.2 / 24.0 |
| sasebo-harbour (3.3 M) | 15.2 / 45.7 / 39.9 | 28.3 / 90.7 / 78.7 | 33.5 / 91.1 / 79.5 |
| inasa-close (3.9 M) | 15.8 / 52.0 / 44.4 | 31.1 / 103.9 / 88.2 | 35.4 / 101.2 / 85.7 |

The triangle takes 2.7 to 3.3 times the quad's time, the point 2.4 to 2.8 times. On the one-tile fixture (432 splats) the three are the
same. The triangle's pictures match the quad's in flat (0.0 to 0.5 % of pixels differ, 0.0 to 0.3 % by more than 8 levels), and in
soft and surface by small amounts (up to 13 % of pixels change by a level or two, 0.0 to 2 % by more than 8; not examined).

### Observations
- **One primitive a splat is not cheaper; it is much dearer.** The guess of E075 is refuted: the number of primitives and vertex outputs
  is not what the frame pays for. The quad as drawn is the cheapest of the three.
- A triangle has twice the quad's area and costs three times as much, yet four times the pixels at device pixel ratio 2 cost nothing
  (E074). So it is not the count of fragments either: what grows may be the area a primitive's bounding box covers on a tile-based GPU
  (every tile it touches is binned and shaded), or how ANGLE's Metal backend draws points and large triangles. Not separated here.
- **What the frame pays for is still not explained**, and three cuts of the vertex work (E075) and a change of primitive (here) have not
  moved it downward. What does move it is the number of splats: half the splats, half the time (E074).

### Decision
Not adopted; the code was reverted. The lever that works is the number of splats drawn: a budget that follows the measured frame time
(or an estimate: splats times about 4.5 ns on the M4 for flat, twice that for soft and surface) instead of the fixed 4 million splats
and 40 MB would keep a frame in bounds on any device. Selection is みちゆき's, so that is a proposal to them through しき; the E074 table
and this one are the numbers it needs. To find the cost itself, the next steps are a profile on the M1 and an iPhone (Xcode's Metal
frame capture), not more guesses from outside.

## E080: the tile phase of the EqualTiles builder resumes after a stop (2026-12-18)

Question: the tile phase of a whole-prefecture build is 50 hours or more, and a slice kept its list of finished tiles only in memory and wrote it at its end, so a stopped phase would start again from nothing. Change: each slice appends one line per finished group of order-13 tiles to `.listed/slice-K-of-N.journal` (id, tiles listed, worst frame error); a restarted slice replays it, skips those groups, and tolerates a cut-off last line. Measured on eight sheets: a run killed after 75 s (3, 1 and 3 groups finished), resumed, then the pyramid, gave an archive byte-identical to the uninterrupted run (168,373,188 B). Retained.

## E081: all of Nagasaki Prefecture on EqualTiles A (2026-12-18 to 2026-12-20)

The 7,997 sheets of Nagasaki, on the authalic latitude (E079) with the shard hash (E078). Scatter 100,513 s (shards 1.32 TiB, 15.0 B a point, the disk's own limit was memory: swap 6 to 7 GB of 8 GB on the M1), tiles 104,600 s (9,372 groups of order 13, three slices, no restart), pyramid 3,642 s. Archive `face1.pmtiles`: 107,852,243,475 B, 178,172 tiles (orders 5 to 15: 174,296 of orders 13 to 15, 3,876 above), the header's data end equal to the file size; seen in the viewer at Dejima and Omura Bay (zoom 7 to 17). The pyramid's final summary line failed (`Math.max(...)` over 174,000 tiles, call stack) after the archive and `index.json` were written; the summary now takes the largest by a loop. Not measured: the same view against the z/x/y tileset side by side, the read speed of the archive over the network.

## E082: a frame that marks inferred splats (2026-12-20)

### Question
Can a splat that was inferred, not observed, be marked without breaking the existing format?

### Method
A provenance plane like the class plane (one byte a splat, documents/format.md), and two places for the inferred splats:
(a) in the observed block, marked by the plane; (b) in a Surfel Block of their own, with the plane, both in frames of their own.
A third, class codes from 64 meaning "inferred wall", was set aside: whether a splat was inferred is independent of its class
(an inferred splat can be a wall, a roof or ground).

### Measurements
- In (a), a reader that does not know the plane skips it and draws the whole block: every inferred splat appears as observed.
  This follows from the frame rules; every demo build before this change is such a reader. In (b) it draws the observed
  splats only.
- (b) costs the frames' and block's headers, under 100 bytes a tile that has walls, and nothing in a tile without.
- Tests: round trip raw and gzip, no splats, wrong count, truncated input, unknown frames skipped by length, a tile without
  the frames read as observed only, a block without its plane refused, code 0 refused for an inferred splat
  (`test/provenance-plane.test.ts`).

### Decision
Proposed to hfu (D35): (b), tags 0xD2 (plane) and 0xD3 (inferred block). The plane's layout is the same in (a), so changing
back is small. hfu's sketch had the plane mark the tile's splats; (b) differs from it in where the splats sit.

## E083: walls from the roof outline (2026-12-20)

### Question
Can wall splats be made from the roof's edge down to the ground by a fixed procedure, without repeating observed wall points?

### Method
`src/pointcloud/walls.ts`, per z17 tile with a 16 m margin of its neighbors: roof cells of the z17 voxel edge (about 0.49 m)
from class 6 points at least 2 m above the ground; one-cell gaps closed and holes under 10 m² without a ground point filled;
parts joined where neighbors differ by under 2 m, parts under 4 m² dropped; outlines traced and simplified (Douglas-Peucker,
1.5 cells); along each segment, columns a cell apart from the roof height just inside to the lower roof outside or to the
lowest ground point in the nearest 2 m ring up to 10 m. No ground point there: no wall (no DEM is read at build time; D32's
ground is for display). A splat within 0.5 m (about the splat spacing: nearer, the two overlap) of a class 6 point that lies
below the column's top is left out. Disks of standard deviation 0.4 spacings, normal horizontal. Only z17 gets walls; the
lower zooms are built from observed points as before. Off unless `DORAYAKI_INFER_WALLS=1`.

Fixtures (`src/fixtures/walls.ts`, deterministic): a box without wall points, the box with half a face observed, a courtyard,
two touching buildings of 6 m and 9 m, and a roof with 1 m eaves. `npm run measure:walls`.

### Measurements
| fixture | splats | plan error median / p95 (m) | stray (> 0.75 m) | true wall covered | not built |
| --- | ---: | ---: | ---: | ---: | --- |
| box | 1,008 | 0.19 / 0.36 | 0 | 100 % | |
| partial | 840 | 0.20 / 0.37 | 0 | 86 % (the rest was observed) | 168 duplicates |
| courtyard | 3,696 | 0.27 / 0.31 | 0 | 100 % | |
| touching | 1,602 | 0.35 / 0.42 | 0 | 99 % | 18 shared columns, 18 duplicates |
| eaves | 1,116 | 1.23 / 1.50 | 1,116 | 0 % | |

- The walls stand about half a cell outside the true ones: the outline runs along the edges of the occupied cells.
- Simplification: under 1 cell the box keeps a staircase (1,296 splats against 1,008); at 2 cells a corner is cut (covered
  96 %). 1 to 1.5 cells gave the same result on the box and courtyard.
- Duplicate distance on the partial box: 0 / 0.25 / 0.5 / 1 m leaves out 0 / 120 / 168 / 209 splats.
- The five fixtures built as one LAS file: 907 observed z17 splats and 8,183 inferred, 98,484 bytes (12.0 a splat). The flat
  fixtures merge into very few splats, so this ratio says nothing about a town.
- Builder: with walls off, the output (tiles and archive) is byte for byte the builder's before this change. With walls on,
  each z17 tile begins with exactly the bytes it had; lower zooms are unchanged; runs with 1 and 2 workers gave the same
  tiles (`test/walls.test.ts` pins the default output and repeats the build).
- From six oblique views (`npm run measure:quality -- <tiles> 17 17 --inferred`, 800 x 600, zoom 20, pitch 65, bearings 30 and
  210, on the box, courtyard and touching buildings: a face and its opposite, so that every wall is seen once), the empty
  share of the frame went from 0.54 to 0.52, 0.58 to 0.56 (box), 0.56 to 0.46, 0.56 to 0.46 (courtyard), 0.54 to 0.50 and
  0.54 to 0.49 (touching); inferred splats are what is seen on 5 to 16 % of the frame. Much of the empty share is outside the
  40 m patch of data.

### Cases where it is wrong or weak
- **Eaves**: the wall is built at the roof's edge. The air does not see the wall under it, and nothing in the data says how
  far in it is.
- **Pilotis and overhanging floors**: a wall is drawn to the ground where there is open space (not in a fixture; it follows
  from the method).
- **A false courtyard**: a hole of 10 m² or more in a roof's points gets inner walls if ground is within 10 m of it.
- **Trees over an edge**: class 6 points are missing there, so the outline moves in or breaks (not in a fixture, not measured).
- **Shared walls**: nothing is built between parts of like height; roofs that differ by under 2 m are one part.
- A building larger than the 16 m margin past a tile's edge is outlined from what each tile sees; the two halves may differ
  by the simplification tolerance at the seam.
- A later sheet that changes a neighbor's points rebuilds the tile (D26 extended to neighbors when walls are on).

### Not measured
Real data: no LAS file was on this machine. So: how the outline behaves on real roofs, the splats and bytes a town tile takes,
and **whether walls push a z17 tile over D31's 2.0 MB** (the D31 cap applies to the observed block only; walls come on top).

### Decision
Proposed to hfu: keep the method behind `DORAYAKI_INFER_WALLS`, off; try it on one small built-up area of real data before
saying more. If it stays, decide whether walls count toward D31 and whether lower zooms need them.

## E084: the colors of inferred walls (2026-12-20)

### Question
Do colors spread from what was observed keep an inferred wall from standing out?

### Method
The simplest first: each splat takes the mean, weighted by 1 / (d² + 0.05), of class 6 and class 2 points within 1.5 m; where
there is none, the eave's color (class 6 near the top of the column) and the foot's (class 2) are blended by height. Code 2 in
the provenance plane. `DORAYAKI_INFER_WALL_COLOR=flat` paints a placeholder gray (code 1) instead. Surface-harmonic
(Laplacian) interpolation was not tried: what it would improve cannot be judged on two-color fixtures.

### Measurements
- On the box fixture the top 0.6 m is within 40 levels of the roof's red and the bottom 0.6 m of the ground's gray (test).
- In the browser a wall fades from the roof's color to the ground's: it does not stand out from its surroundings, and it does
  not look like a facade either. Observed wall points, where there are any, have their own color, and the inferred splats
  next to them (beyond 0.5 m) take it within 1.5 m.
- **Return intensity: not measured** (no real LAS on this machine; the fixtures carry none). It stays a measurement only and
  is not mixed into the color.
- Not measured: how real walls' points are colored. In data colored from an orthophoto a wall point is likely to carry the
  color of what is above or below it in the photo (an inference, not checked here).

### Decision
Proposed to hfu: `near` as the color when walls are on; judge it on real data, then decide about harmonic interpolation.

## E085: the splat budget that follows the frame time, first implementation (2026-12-22)

### Question
Can the proposal of `documents/frame-time-budget.md` be built as a small piece that changes nothing unless asked for, and does a timer
query give the layer's GPU time in the browser?

### Method
`?frame=<ms>` (with `?mixed=1`), off by default. Three parts, none of them in the format, the builders or `selectBudgetedTiles`:
- `demo/src/gpu-timer.ts`: `EXT_disjoint_timer_query_webgl2` around the layer's `prerender` and `render` (two spans in the surface look),
  summed per frame, results read a few frames later, a disjoint frame dropped; `SurfelLayer.onGpuFrame` hands over (ms, splats).
- `demo/src/frame-budget.ts`: a pure controller. A cost per splat averaged over about a second from frames of at least 100,000 splats;
  the budget is `(target - 5 ms) / cost`; changes at most once a second, not at all within 10 %, a fall at once, a rise at most 10 %.
  `test/frame-budget.test.ts` has seven cases (initial, fall, slow rise to the ceiling, dead band, one heavy frame, ignored samples and reset, a fall after a rise).
- `demo/src/main.ts`: the budget is read at every selection (`curSplats()`, `curBytes()`), the byte limit is
  `min(?budget= MB, splats * 13.2)`; the look changing resets the cost. The fixed numbers (4,000,000 and 40 MB) are used where nothing has been
  measured, while a tour plays (also the tour's tile plan), with `?splats=` and with `?render=`.

### Observations
- In headless Brave on the M-series Mac the timer query is there and returns a time and the number of splats a frame (the bridge fixture:
  about 2.1 to 2.4 ms for 432 splats, a floor of a few ms a frame that explains the 100,000 splat minimum). No console error.
- With the fixture the budget stays at the fixed 4,000,000 and `dorayaki.frameBudget.active` is false: below the minimum sample nothing is measured, as intended.
- 404 tests pass (the seven new ones).

### Real data on slate (2026-12-22)
`scripts/e085-budget.mjs`: the Nagasaki s6 archive (`serve:throttled`, 400 MB/s, no latency, on slate: Apple M4, headless Brave, 1920 x 1080,
device pixel ratio 1), the soft look, the camera at 15.5/33.152/129.722 (Sasebo harbour) moving east for 45 s after the view settled, one
page load a setting. The layer's GPU time is from the same timer query the budget reads (median of the frames in each 250 ms).

| setting | splats drawn (median) | layer GPU ms (median, worst 250 ms) | frames a 250 ms | budget | changes of the budget |
| --- | ---: | ---: | ---: | --- | ---: |
| fixed (no `?frame=`) | 3,253,334 | 28.3 (32.6) | 8 | 4,000,000 / 40 MB | 0 |
| `?frame=33` | 3,125,691 | 26.6 (30.9) | 9 | 2.19 M at the start, 3.20 M at the end (8.55 ns a splat) | 4 |
| `?frame=16` | 854,578 | 10.3 (14.7) | 15 | 0.55 M at the start, 0.96 M at the end (11.2 ns a splat) | 8 |

- Both runs with `?frame=` ended near what the cost allows: `(33 - 5) / 8.55 ns` = 3.3 M and `(16 - 5) / 11.2 ns` = 0.98 M splats. The budget
  rose from below after the start (the first frames of a load are dearer per splat: uploads and a view still filling); it rose in steps of
  about 10 % and did not fall back, so no oscillation was seen in 45 s of one pan. No console error in any run.
- At `?frame=33` the picture was not compared with the fixed one and the frame was no cheaper than the fixed one by more than 2 ms: the fixed budget
  (the 40 MB limit) already gave about the same splats on the M4. The use of the flag is a slower device or a target below today's.
- `?frame=16` drew a quarter of the splats; whether that looks acceptable was not judged (no pictures taken).

### Not measured
- Pictures of the views at the lowered budgets, the churn (E056) of a moving budget over a longer or a faster pan, a tour, and the M1, Safari
  and an iPhone (the cost per splat there, and whether there is a timer query); the picture at a larger ceiling (`?budget=`).

### Left out
- The caches (64 tiles, 32 MB of GPU buffers) are not scaled with the budget: only matters when `?budget=` is raised above 40.
- No memory ceiling is chosen: `?budget=` (default 40) is the ceiling, so by default the budget can fall but not rise above today's.
- `lint:tour` was not changed (a tour plays with the fixed budget, as the lint assumes).

### Decision
Kept as an opt-in flag; the default stays the fixed budget until the measurements under "Not measured" are made.

## E086: EqualTiles x, y as face coordinates at every order (2026-12-23)

Question: below order 13 the builder stored positions bent through the inverse of the tile's flat frame (E073), which a reader of EqualTiles SPEC.md section 3 places wrongly (equaltiles issue #5). Can the blocks hold face coordinates and the viewer make the projection?

Change (D37): the builder stores face coordinates at every order (the pyramid takes a child's coordinates straight into the parent's); below order 13 the viewer adds a biquadratic correction through nine exact projections a tile (`frameWarp`, `u_warp` in the vertex shader). The catalog says `xy: "face"` and `encoding: "surfel-block-v6"`; without `xy` a tileset is drawn as before.

Measured, Sasebo, authalic, largest residual over a tile in metres: affine alone 2590 (order 5), 40 (8), 0.16 (12); biquadratic 8.7, 0.017, 4e-6 (a 13 bit step is 25 m at order 5, 3.1 m at order 8); bicubic 0.076 at order 5; bilinear on 8 x 8 cells 22 at order 5. Tests: every order 5 to 15 places within half a step, both latitudes. The pyramid run again over the eight Sasebo sheets (orders 5 to 12 rebuilt): 301 tiles as before, 168,375,137 B against 168,373,188 B; seen at zoom 10.5 in the viewer where the old archive is, without console errors.

Not measured: the frame time with the correction, the look at the lowest orders from far, a rebuild of Nagasaki.

Merging is done in the metres of the tile's flat frame, so the shapes and sizes of merged splats are stretched against the ground (positions are not): largest stretch over a tile, Sasebo, 1.65 % at order 5, 0.82 % at 6, 0.41 % at 7, 0.20 % at 8, 0.10 % at 9, 0.013 % at 12. Accepted.

Frame time (aalto, M1, headless Brave, 1920 x 1080, soft look, eight Sasebo sheets at 15.5/33.179/129.736, pitch 60, 1,083,376 splats, `scripts/e085-budget.mjs --frame none`, 25 s a run): median layer GPU time without the correction 14.22, 14.01, 14.52 ms; with the correction forced on all 19 tiles (a local edit, not committed) 14.13, 14.19, 14.48 ms. No difference seen. Not measured: the same against the shader before this change, the flat and surface looks, the M4, a phone.

## E087: the bundle as one `.equat` file (2026-12-23)

Question: can the EqualTiles builder write its bundle as one `.equat` file (hfu/equat, SPEC 0.1 draft) itself, and can a bundle
whose shards are gone be written again?

Change (D38): `src/equaltiles/equat.ts` (TileID, header, directories) and `equat-file.ts` (streaming writer); the builder writes
`bundle.equat` beside the face archives; `equaltiles:take` lays out the tiles of the orders from 13 up of a face bundle for the
pyramid phase.

Measured (MacBook, M1):

- Eight Sasebo sheets: taking orders 13 to 15 (279 tiles, 165 MB) out of the face bundle and running the pyramid phase gave all
  301 tiles byte-identical to the bundle built from the points. `bundle.equat` is 168,375,338 bytes, 203 more than
  `face1.pmtiles`. `equat verify --against` (hfu/equat at 08b47a1) passed.
- TileIDs equal those of `@equat/core` for 100,000 addresses over orders 0 to 24.
- The writer alone on synthetic tiles given from memory: 100,000 tiles, 3.29 GB: 2.6 s, maximum RSS 179 MB; 200,000 tiles,
  6.57 GB: 7.1 s, 229 MB; `equat verify` passed on both (structure only). Reading 200,000 tile files from disk was not measured,
  nor a 108 GB bundle.

Not done: the viewer does not read `.equat` yet; nothing was regenerated or published. Within an order `.equat` is in Morton
order and our PMTiles archives in Hilbert order, so the tile data of an old archive cannot be appended as one block; aligned
blocks of tiles are contiguous in both.

## E088: the viewer reads `.equat` (2026-12-23)

Question: does the viewer draw from one `.equat` file what it draws from `index.json` and the face archives?

Change: `demo/src/equat-reader.ts` (header, metadata and directories over the pmtiles `Source`) and `loadEquat`; header and metadata
go through `readCatalog`, so selection, placement and decoding are unchanged. In Chromium the range requests use
`cache: "no-store"` (hfu/equat D16); what that costs on a second visit was not measured.

Measured (MacBook, the desktop app's browser pane, 1800 x 1200 pixels, local server; eight Sasebo sheets, both forms from one
build): at zoom 10.5 (1 tile, 543 splats), 13 (4 tiles, 43,589) and 15.5 pitched (23 tiles, 645,497) the drawn tiles and the SHA-256
of the canvas pixels were the same. Loading time and request counts over a real network were not measured.

Not done: a header whose bounds are the whole world (an `equat pack` without bounds) is refused rather than derived from the face mask.

## E089: eight Sasebo sheets and NYC Midtown rebuilt with face coordinates, as `.equat` (2026-12-23)

Question: can the two published small bundles (made before D37) be written again with face coordinates from the archives alone, and
what changes?

Method: `equaltiles:take` (orders 13 to 15 out of the face bundle), then the pyramid phase. Sasebo: authalic, orders 5 to 15, the
attribution of the published Nagasaki bundle (the old catalog had none). NYC Midtown: the old bundle has geodetic boundaries (no
`lat`), which cannot change without the points, so it stays `lat: "geodetic"` (`ellipsoid` has no effect on geodetic boundaries);
orders 9 to 15, `DORAYAKI_Z17_WIDTH=231.66623` and the old attribution. Local only; nothing published or replaced.

Measured:

| | tiles | `.equat` bytes | orders 13 to 15 byte-identical | `equat verify --against` |
|---|---|---|---|---|
| Sasebo | 301 | 168,375,448 | 279 of 279 | OK |
| NYC Midtown | 228 | 116,705,394 | 214 of 214 | OK |

Below order 13 (distance in metres from each old splat, as drawn, to the nearest new one as drawn; a screen pixel at that order):

| order | Sasebo splats old → new, p50 / p95 / max | NYC splats old → new, p50 / p95 / max | pixel |
|---|---|---|---|
| 5 | 13 → 12, 75 / 310 / 310 | | 398 |
| 6 | 38 → 37, 89 / 143 / 196 | | 199 |
| 7 | 147 → 150, 95 / 129 / 138 | | 100 |
| 8 | 542 → 543, 2.0 / 4.4 / 23 | | 50 |
| 9 | 2250 → 2249, 0.1 / 2.4 / 41 | 2144 → 2955, 11 / 22 / 50 | 25 |
| 10 | 10700 → 10730, 0.1 / 1.6 / 22 | 12317 → 15299, 4.9 / 13 / 35 | 12 |
| 11 | 47662 → 47702, 0.1 / 0.6 / 12 | 63902 → 70536, 1.9 / 8.6 / 26 | 6.2 |
| 12 | 214938 → 215029, 0.0 / 0.2 / 5.7 | 242539 → 242780, 1.4 / 6.1 / 26 | 3.1 |

The viewer's placement of the new tiles is within 3.3 m of the exact projection at order 5 and under 0.3 m from order 6 up.
NYC's old orders 9 to 12 were made from the points (E070), the new ones from the children's splats (D30), so their contents differ,
not only their `x`, `y`.

In the viewer (1800 x 1200 canvas pixels, old `index.json` against new `.equat`, share of pixels that differ / differ by more than
32 of 255): Sasebo zoom 10.5: 0.6 % / 0.04 %; 13: 11.5 % / 1.3 %; 15.5 pitched: none. NYC zoom 12: 4.5 % / 2.0 % (over the East
River the old bundle draws larger pale splats than the new one); 16 pitched: 2.6 % / none.

**NYC again, on authalic boundaries** (the owner's rule: everything GRS80; equat's SPEC keeps different latitude kinds off one map,
and the geodetic bundle above lies up to about 14 km off in tile boundaries, so it is superseded). The nine colored LAS files of the
first build were read from another machine of the owner's (read only; 3,347,044,611 bytes, sha256 equal on both sides) and built
from the points: `DORAYAKI_EQ_LATITUDE=authalic DORAYAKI_Z17_WIDTH=231.66623 DORAYAKI_PYRAMID_BELOW=13`, zone `utm18n` (a bare `18`
would be a Japanese plane zone), orders 9 to 15, 268 s, 1.46 GB peak.

| | geodetic (from the old archive) | authalic (from the points) |
|---|---|---|
| metadata | `lat: "geodetic"`, `ellipsoid: "GRS80"` | `lat: "authalic"`, `ellipsoid: "GRS80"` |
| points | 98,442,375 | 98,442,375 |
| tiles (order 15) | 228 (147) | 235 (157) |
| order 15 splats | 7,571,768 | 7,497,604 |
| `.equat` bytes | 116,705,394 | 115,682,918 |

`equat verify` is OK. Positions agree: 204,643 sampled order 15 splats of the geodetic bundle, to the nearest authalic one, median
0.24 m, p90 0.80 m, p99 1.64 m, median offset 0 east, south and up (z17 voxel edge 0.905 m). In the viewer the pictures differ pixel
by pixel (share over 32 of 255: zoom 12: 1.8 %; 14, pitched 30: 23 %; 16, pitched 55: 49 %) but are not shifted: over offsets of
-12 to 12 pixels the difference is least at none. By eye they are the same city. The inference is that the voxel grid belongs to
the tile, so other tiles mean other splats.

Not done: the low orders were not judged against the points; publication.
## E090: the whole prefecture as one `.equat`, and the three bundles published (2026-12-24)

Question: can the published Nagasaki bundle (E081, made before D37) be written again as one `.equat` with face coordinates from the
archive alone, at full size?

Method: the E089 path (`equaltiles:take`, then the pyramid phase with `DORAYAKI_EQ_OUTPUT=equat`, authalic, orders 5 to 15) on a
second machine of the owner's (16 GB), from a fresh download of the published `face1.pmtiles` (multipart ETag equal).

Measured (one run, other jobs on the machine):

| step | time |
|---|---|
| source ETag check | 7 min |
| take, orders 13 to 15: 174,296 tiles, 105,780,596,864 bytes | 71 min |
| pyramid and `.equat` | 31 min |

| | |
|---|---|
| tiles, orders 5 to 15 | 178,172 |
| `nagasaki.equat` bytes | 107,851,802,520 |
| `equat verify` | OK |
| `.equat` tile hashes against the loose tiles | 178,172 rows, 0 differ |
| orders 13 to 15 against the source archive | 174,296 compared, 0 differ |

In the viewer (zoom 9, 12 and 16.2) the new bundle and the published one looked the same by eye; pixels were not counted.

**Published** on Source Cooperative, under `https://data.source.coop/smartmaps/foil4gr1/dorayaki/`, each key empty before:

| path | bytes | read back |
|---|---|---|
| `sasebo8-equat-2026-12-23/sasebo8.equat` | 168,375,448 | whole file, sha256 equal |
| `nyc-midtown-equat-2026-12-23/nyc-midtown.equat` (authalic) | 115,682,918 | whole file, sha256 equal |
| `nagasaki-equat-2026-12-23/nagasaki.equat` | 107,851,802,520 | size, multipart ETag (1,608 parts of 64 MiB), first, middle and last 4 MiB |

All answer range requests with 206 and allow any origin. The Nagasaki upload took 3 h 7 min (9.6 MB/s).

Not done: none of the three is listed on the site; the older bundles stay as they are.


## E091: a screen-space low-pass and eye-dome lighting on the surface look (2026-12-24)

Phases 2 and 3 of `documents/rendering.md`. Both are behind URL flags, off by default, and need no rebuild of a tileset.

**Question.** Does a minimum footprint on the screen (phase 2) or a shading of depth steps (phase 3) make the surface look read more as
one continuous surface, and what do they cost?

**Phase 2: `?lowpass=<px>`.** In the vertex shader, a splat whose projected half-extent along either axis is under `px` pixels is
widened along that axis to it, and the attribute pass's weight is multiplied by the area before over the area after (Botsch et al.
2005, section 5; the same arithmetic as Spark's pixel variance). The visibility pass takes the widened quad too, so the depth the
attribute pass compares with covers the same pixels. Project the splat's two axes with the matrix (three clip-space positions per
splat, no extra buffers).

Measured on slate (Apple M4, headless Brave, 1920 x 1080, dpr 1, Nagasaki s6 served from slate, `?mixed=1`), median frame / layer GPU ms:

| view (splats) | surface | lowpass 1 | lowpass 2 | soft | soft + lowpass 1.5 |
|---|---|---|---|---|---|
| sasebo-harbour (3.3 M) | 34.0 / 34.0 | 34.4 / 34.7 | 35.1 / 36.3 | 33.4 / 28.3 | 33.9 / 28.9 |
| sasebo-close (1.65 M) | 21.0 / 19.2 | 20.7 / 19.1 | 21.1 / 19.7 | 21.0 / 16.2 | 20.0 / 15.3 |
| inasa-slope (3.2 M) | 30.8 / 28.5 | 30.8 / 28.7 | 31.0 / 29.0 | 30.5 / 25.0 | 30.7 / 25.2 |

Cost: 0 to 2 % at 1 px, up to 6 % at 2 px (the extra shader arithmetic; no overdraw penalty was visible). Pixels that differ from the
surface look by more than 32/255: 1.1 % (sasebo-harbour), 0.06 % (inasa-slope), 0.9 % (sasebo-close) at 1 px; 5.3 %, 0.4 %, 5.9 % at 2 px.
By eye (`demo/build/e091/*-zoom.png`, not committed): 1 px is hardly different from the plain surface look and smooths a little of the
speckle on distant ground; 2 px blurs fine detail and in sasebo-close leaves short dark dashes where a thin splat was widened. No
new holes appeared at either value. Judgement is left to hfu's side-by-side look; nothing here argues for a default.

**Phase 3: `?edl=<strength>` (surface look only).** The normalization pass reads the visibility depth of its four neighbors,
converts depth to eye distance (`depthLine`: `z_clip = k w_clip + m0` for the main matrix), and darkens the pixel by
`exp(-25 strength response)`, where `response` is the excess of the pixel's log2 distance over the mean of the two neighbors on each
axis, past a threshold of 0.004. CesiumJS's point cloud EDL is the model; its code is not copied, nor Potree's or CloudCompare's.
The first version summed the nearer neighbors, which darkened every slope (the bridge's whole deck and the green ground went darker as
strength rose); the mean of opposite neighbors cancels a plane's slope and responds to steps and creases.

Frame cost: none that shows. Layer GPU ms, surface against edl 1, 3, 8: sasebo-harbour 29.8 / 29.8 / 29.8 / 29.8; sasebo-close 18.9 /
18.9 / 19.1 / 18.8 (one full-screen pass of a few texture reads). By eye (`edl2-*.png`): at 1 to 3 the effect is faint: thin dark lines
along the bridge piers' creases and a slight edge at roof steps; at 8 black outlines appear at forest edges and around dense roofs,
and isolated splats on vegetation get dark rims (the noise the plan expected). Nothing reads as a clear improvement of continuity: EDL
adds contrast at depth steps but does not fill or smooth anything, and the surface look's depth is already flat across a splat. It is
kept as a flag for the cases where edges matter (the bridge and overhang fixtures); no default is proposed.

**Not done.** Real-device look (M1, iPhone, Safari); dpr 2; tours; silhouette growth was not measured; the soft and flat looks with EDL (they have no depth texture of
their own: the flag is ignored there); a low-pass on the depth of the visibility pass alone; the strength of `lowpass` against the
splat sizes of a coarse tileset (zoom 14 and below).

## E092: the whole-prefecture `.equat` without the returns far below ground (2026-12-25)

Question: the bundle of E090 held points down to -10,000 m, because `equaltiles:build` had no `DORAYAKI_MIN_Z` (D34). Can the affected part alone be rebuilt from the zips?

Done: 145 order-13 groups (those with a tile whose z origin was under -30 m) rebuilt from the 676 sheets that reach them, put into a copy of the loose tiles of orders 13 to 15, then pyramid and `.equat` again.

Measured:

- 178,172 tiles, 107,852,456,147 B; `equat verify` OK; no splat under -30 m at orders 13 to 15, the lowest at orders 5 to 12 is -29.99 m.
- Orders 13 to 15 outside the 145 groups: identical to the published bundle. Inside: 3,008 tiles, none gone or new, 3,005 differ.
- The 676 sheets: each sheet's point total equals the original run's (10,144,726,083 together; 25,924 of them under -30 m).
- Seven tiles lost more than 2% of their splats, all of which had a splat under -30 m.
- Why the other tiles differ (one group, 21 tiles): the original code reproduces the published bytes from the zips (21 of 21), and so does today's code with the old flattening; today's code gives 0 of 21. After the original run `src/equaltiles/geo.ts` went from the WGS84 flattening (1/298.257223563) to GRS80's (1/298.257222101). With the old value and `DORAYAKI_MIN_Z=-30`, 18 of 21 are the same.
- The order in which a shard's sheet files are summed also changes bytes (3 of 21 with it reversed); it follows the file names, so it was the same in both runs.

So the new bundle is on two flattenings: the 145 groups on GRS80, the other tiles of orders 13 to 15 on WGS84 (a difference far below the tiles' 12 bit steps in position).

Published: `dorayaki/nagasaki-equat-2026-12-24/nagasaki.equat` on Source Cooperative (size and multipart ETag equal to the local file, first, middle and last 4 MiB equal, range requests and CORS `*`; the viewer draws it at three zooms). The bundle of 2026-12-23 is left as it was. The site's Nagasaki (EqualTiles) entry reads the new one (it read the 2026-12-20 PMTiles before).
