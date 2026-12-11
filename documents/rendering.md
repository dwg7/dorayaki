# Rendering: drawing splats as a continuous surface

Status: a survey and a proposal (2026-12-06, phase 0a of the rendering work). **Nothing in the drawing has changed.** The aim hfu chose is a surface that reads as
one continuous, photograph-like surface instead of a field of discs or blurs, for every existing tileset without rebuilding. Looks are judged by hfu; a new look
stays behind a URL flag until adopted.

How each statement was obtained:

| tag | meaning |
| --- | --- |
| [code] | read in the project's source code (not run) |
| [text] | read in the paper's, post's or specification's text |
| [abstract] | only the abstract was read |
| [search] | only a search result summary or press coverage; treat as unverified |
| [tried] | run here |
| (no tag, "expect", "propose") | my inference or proposal |

No code was copied from any of these sources.

## 1. Where Dorayaki stands

From `demo/src/gpu-surfels.ts` and `demo/src/surfel-layer.ts` [code]:

- One instanced quad a splat; the 12-byte record is decoded in the vertex shader.
- An oriented splat's quad lies **in the splat's plane in 3D** and the fragment shader cuts the unit circle from interpolated corner coordinates, so the footprint is
  already perspective-correct. Round splats face the camera.
- Flat look: opaque, `discard` outside the circle; the nearest fragment wins, so each pixel shows one splat's color. Where neighbors differ, their outlines are the
  picture. There is no filtering of splats smaller than a pixel.
- Soft look (E018): opaque cores, then Gaussian-feathered splats blended with `over` in storage order. The result depends on draw order, and the core under the
  feathering is still one splat's color.
- Shading is a fixed two-sided Lambert term per splat.
- A splat is an opaque sample of a surface: one opacity per block, rotations quantized to 5 bits per component (under 16°, a few degrees typically;
  [format.md](format.md)), colors to 6 bits per channel.

## 2. What the MapLibre custom layer allows

From the installed MapLibre GL JS 6.16.0 sources (`style/style_layer/custom_style_layer.ts`, `webgl/draw/draw_custom.ts`, `render/painter.ts`,
`render/frame_render_context.ts`) [code]:

- `prerender()` runs in the offscreen pass, before the main framebuffer is cleared; the layer binds its own framebuffer there. This is the documented place for
  rendering to textures.
- `render()` runs in the translucent pass. For a `"3d"` layer the depth mode is `LEQUAL`, read and write, with the depth range `[0, 1 - (layers + 2) · sublayers · ε]`.
  The blend function is premultiplied `over`.
- The terrain's depth is in the main framebuffer only. So passes in an offscreen framebuffer cannot be occluded by the terrain while they run; the composite in
  `render()` has to write a depth per pixel (`gl_FragDepth`) and let the main depth test decide. I expect a shader-written depth not to be mapped through the depth
  range, so the composite would apply the range itself; to be verified in phase 1.
- MapLibre creates its context with `antialias: false` by default, and the demo sets it only for the frame renderer's `preserveDrawingBuffer`: the splats are drawn
  without multisampling today.
- Labels that the demo moves in front of the surfels (`main.ts`, `?labels=`) are later layers and are not affected by how the surfels are composited.
- `renderToTerrainTile` (experimental) drapes a layer on the terrain without depth; it does not fit 3D surfels.

## 3. Render targets: what a browser offers

[tried] A page with a 4 x 4 framebuffer (color plus a `DEPTH_COMPONENT24` texture), 200 additive full-screen triangles of `(0.375, 0.25, 0.125, 0.5)`, read back;
Apple M1, macOS, 2026-12-06:

| | headless Brave (ANGLE Metal) | WKWebView |
| --- | --- | --- |
| `EXT_color_buffer_float` | yes | yes |
| `EXT_float_blend` | yes | yes |
| `RGBA16F` and `RGBA32F` blending | complete, no error, exact sums (75, 50, 25, 100) | the same |
| `RGBA8` | saturates at 255, as expected | the same |
| `EXT_disjoint_timer_query_webgl2` (GPU time) | yes | no |
| default canvas depth | 24 bits | 24 bits |

Not tried: an iPhone, Safari itself, Intel or other GPUs, Windows, Android.

Elsewhere:

- [search] web3dsurvey.com: `EXT_color_buffer_float` 99.96 % of tested browsers (iOS 100 %); `EXT_float_blend` 93.6 % (iOS 59 %).
- The OpenGL ES [`EXT_color_buffer_float`](https://registry.khronos.org/OpenGL/extensions/EXT/EXT_color_buffer_float.txt) text excludes blending only for 32-bit
  float buffers [text]. **So accumulate in `RGBA16F`**, never rely on 32-bit blending.
- Half floats are coarse for large sums (a step of 0.125 between 128 and 256). Sums of weights reach the overdraw of a pixel, so the weight scale and the effect on
  color have to be checked in phase 1 with dense distant tiles.

## 4. Survey: implementations

"Applies" means: can run in WebGL2 inside a MapLibre custom layer and helps a continuous surface.

### Point cloud viewers

| implementation | what it draws and how it composites | shading, anti-aliasing | cost, browser | license | applies |
| --- | --- | --- | --- | --- | --- |
| [Potree](https://github.com/potree/potree) (`HQSplatRenderer.js`, `pointcloud.vs/fs`, `normalize*.fs`) [code] | Point sprites. High-quality mode: a depth pass with each point pushed away from the eye by twice its radius; an attribute pass with additive blending, no depth write, into a float target with weight `(1 − d)^1.5`; a full-screen pass dividing by the weight sum and writing the front depth | Eye-dome lighting (EDL), optionally in the normalization pass; also a paraboloid point shape | two geometry passes plus one screen pass; WebGL | BSD 2-clause form; its EDL shader says it is adapted from CloudCompare's qEDL, which is GPL | **yes**, the closest working example in a browser. Write our own; do not take the EDL shader |
| [Potree-Next](https://github.com/m-schuetz/Potree-Next) [code, file list and parts] | WebGPU rewrite with the same high-quality normalization, EDL, and a Gaussian module | | WebGPU | AGPL | ideas only |
| [CesiumJS](https://github.com/CesiumGS/cesium) `PointCloudShading`, `PointCloudEyeDomeLighting.glsl` [code] | Points sized by the tile's geometric error ("attenuation") | EDL: for four neighbors, the mean positive difference of log2 depth; color times `exp(−300 · strength · response)`; the depth is written through | one screen pass, independent of the point count; WebGL | Apache-2.0 | **yes** (EDL); sizing by geometric error is what our splat scales already do |
| [deck.gl](https://github.com/visgl/deck.gl) `PointCloudLayer` fragment shader [code] | Opaque round points | edge anti-aliasing by `fwidth` and a smoothed rim, as alpha | cheap | MIT | only the rim; it needs blending order or coverage |
| [CloudCompare](https://github.com/CloudCompare/CloudCompare) qEDL [code, header] | desktop | the reference implementation of EDL (Boucheny) | | GPL v2 or later | ideas only |
| Schütz and others, compute rasterizer ([2019](https://arxiv.org/abs/1908.02681), [2021](https://arxiv.org/abs/2104.07526)) [text, parts] | One pixel a point; depth pass, then colors averaged within **1 % of the nearest depth**, then divided | no hole filling | needs compute shaders and atomics: **not WebGL2** | not checked | the depth-window idea only |

### Gaussian splat renderers

All of these draw **trained, translucent** Gaussians by sorted alpha blending.

| implementation | notes | license | applies |
| --- | --- | --- | --- |
| [Spark](https://github.com/sparkjsdev/spark) (three.js, WebGL2) [code] | Projects the covariance with the Jacobian at the center; adds a pixel-sized variance (`blurAmount` 0.3 by default) and scales alpha by `sqrt(det before / det after)`; a 2DGS path draws flat quads in 3D, as we do; blended with depth test, no depth write. Level of detail by a splat tree [code, options] | MIT | **the pixel prefilter** (phase 2); not the sorting |
| [antimatter15/splat](https://github.com/antimatter15/splat) [code] | CPU-sorted, front to back (`ONE_MINUS_DST_ALPHA, ONE`), `exp(−r²)` cut at `r² = 4` | MIT | no |
| [PlayCanvas engine](https://github.com/playcanvas/engine) (SuperSplat's engine) [code, fragment shader] | Sorted premultiplied blending; optional dithered opacity; the same blend accumulates a scene depth. A comment there reports that `flat` varyings cost 20 to 60 % of GPU time on Apple GPUs before the A17/M3 generation | MIT | the Apple note: avoid `flat` in new shaders and measure |
| [GaussianSplats3D](https://github.com/mkkellogg/GaussianSplats3D) [code, README] | `antialiased` option for splats trained for it; a 2D mode after 2DGS | MIT | no |
| [CesiumJS](https://github.com/CesiumGS/cesium) Gaussian splats [code, fragment shader] | `exp(−4 r²)`, premultiplied | Apache-2.0 | no |
| [UnityGaussianSplatting](https://github.com/aras-p/UnityGaussianSplatting) [code, blend state] | Sorted, front to back, no depth write, composite pass; native engine | MIT | no |
| [maplibre-gl-splat](https://github.com/opengeos/maplibre-gl-splat) [code, package.json] | 3DGS files in MapLibre through three.js and Spark | MIT | shows the route to 3DGS assets; not a surface renderer for tiles |
| three.js native splats, [Gaussian-Splat-Lite](https://github.com/WilliamLiu-1997/Gaussian-Splat-Lite), [WebSplatter](https://github.com/websplatter/WebSplatter) (WebGPU) [search] | not read | MIT, Apache-2.0, not checked | |
| [2D Gaussian Splatting](https://github.com/hbb1/2d-gaussian-splatting), [Mip-Splatting](https://github.com/autonomousvision/mip-splatting) reference code | training code | the Inria/MPII Gaussian-Splatting license (not an open-source license) | papers only |

### Commercial and closed implementations (public material only)

| product | what is public |
| --- | --- |
| Unreal Engine LiDAR Point Cloud plugin | [search] "Gap Filling Strength" enlarges points and draws them as paraboloids to limit visible overlap (about 0.7 ms a million points in the documentation); EDL for outlines and depth perception; sprite size from estimated local density ([reference](https://dev.epicgames.com/documentation/unreal-engine/lidar-point-cloud-plugin-reference)) |
| ArcGIS Maps SDK for JavaScript `GaussianSplatLayer` (5.0 on) | [search] an API for splat scenes with levels of detail; nothing about its rendering was found ([reference](https://developers.arcgis.com/javascript/latest/references/core/layers/GaussianSplatLayer/)) |
| Apple Maps Flyover | [search] press reports of Gaussian splats announced in June 2026; the technique is not published |
| Google Maps, Euclideon, Pointerra, Nira | nothing usable found |

I found no closed product whose public material describes more than the techniques above.

## 5. Survey: research

| work | method | needs at run time | what it means here |
| --- | --- | --- | --- |
| Surfels (2000), QSplat (2000), surface splatting and EWA (2001, 2002): [lineage.md](lineage.md) | reconstruction kernel plus screen-space low-pass | | the aim of this work is that of surface splatting |
| Botsch, Hornung, Zwicker, Kobbelt, [High-quality surface splatting on today's GPUs](https://www.cs.umd.edu/~zwicker/publications/HighQualitySurfaceSplatting-PBG05.pdf), 2005 [text, all] | (1) visibility pass: depth only; (2) attribute pass: the splats shifted toward the viewer by ε relative to that depth, weighted colors and normals added into float targets; (3) one pass a pixel divides by the weight sum and shades. Exact ray-splat footprint. Anti-aliasing: in the attribute pass only, each splat covers at least about 2 x 2 pixels: a fragment is accepted if it is in the projected ellipse **or** within a small screen radius of the center (`r = √2`) | two geometry passes and one screen pass; 2005 hardware: 20 to 26 million splats a second at 512 x 512 | the core recipe. Its Table 1 also shows the price of the low-pass on dense, minified models: fragments a pixel are 6 to 19 without it and 7 to 242 with it (the two densest models go from 7 to 202 and from 19 to 242). Our zoom levels keep splats near pixel size, but this must be measured |
| McGuire and Bavoil, weighted blended order-independent transparency ([author's post](https://casual-effects.blogspot.com/2014/03/weighted-blended-order-independent.html); the JCGT paper did not load) | one geometry pass, two targets, weights falling with depth, a composite | `RGBA16F`, two targets with different blending | made for translucent surfaces; its weight needs tuning to the depth range, and what lies behind leaks through. A one-pass fallback if two passes cost too much |
| [StochasticSplats](https://arxiv.org/abs/2503.24366), 2025 [abstract] | stochastic transparency, no sorting | quality grows with samples a pixel | noise or temporal filtering; not for a still, photograph-like surface |
| [2D Gaussian Splatting](https://arxiv.org/abs/2403.17888), 2024 [abstract] | oriented disks, perspective-correct ray-splat intersection | | our quads already do this |
| [Mip-Splatting](https://arxiv.org/abs/2311.16493), [Anti-aliased 2DGS](https://arxiv.org/abs/2506.11252) [abstract] | a world-space smoothing bound from the training views, and a Mip filter approximating the pixel (for 2DGS in the splat's own plane) | the first part is training | only the pixel filter transfers |
| Screen-space hole filling by image pyramids (Grossman and Dally; Pintus and others; Marroquim and others) [text: related work of Schütz 2021, not the originals] | fill gaps from a pyramid of the image | several screen passes | invents surface where the data has none; would also close real openings |
| Eye-dome lighting (Boucheny, 2009 thesis, not read; read through CesiumJS) | darkens pixels behind their neighbors in log depth | one screen pass on a depth texture | depth and shape without normals |

## 6. Ranked shortlist

| rank | technique | expected gain | expected cost | main risk |
| ---: | --- | --- | --- | --- |
| 1 | **Surface splatting**: visibility pass, weighted accumulation, normalization (Botsch; Potree) | overlapping splats average instead of one winning: outlines and speckle go, independent of draw order | geometry twice, one screen pass, overlap fill | frame time; the depth tolerance; seams where layers are closer than the tolerance |
| 2 | **Screen-space low-pass**: a minimum footprint of about a pixel or two, with the weight reduced by the area gained (Botsch §5; Spark's pixel variance) | less shimmer and sparkle far off and on grazing surfaces | a few vertex instructions, more fragments | overdraw on dense distant tiles; silhouettes grow |
| 3 | **Eye-dome lighting** on the pass's depth | edges of roofs, bridges and canopy read | one screen pass, fixed cost a pixel | dark halos; noise on rough vegetation |
| 4 | Fallbacks if rank 1 exceeds the time limit: accumulation at lower resolution; one-pass depth-weighted blending (McGuire) | part of rank 1's gain | lower | blur; background leaking through |
| held | deferred normals and per-pixel shading (Botsch §4) | smooth shading across splats | a second accumulation target | the normal's sign is arbitrary, rotations are coarse, and the colors already carry the survey's daylight |
| held | screen-space hole filling | closes sampling gaps | several passes | invents surface |
| no | sorted 3DGS blending | | sorting millions of splats a frame on the CPU or in extra passes | our data are opaque surface samples |
| no | stochastic transparency; WebGPU compute rasterization; neural rendering | | | noise; outside MapLibre's WebGL2 context |

## 7. Proposed phase 1, and what the survey changes in the plan

Phase 1, behind a flag (a third value of `?look=`; name to be chosen):

1. `prerender()`: an offscreen framebuffer of the drawing buffer's size, `RGBA16F` color and a 24-bit depth texture.
2. Visibility pass: the same quads and circle test, depth only, each vertex pushed away from the eye by ε. The shift is made in the vertex shader, **not** with
   `gl_FragDepth`, so that early depth testing stays possible.
3. Attribute pass: unshifted, depth test without depth write, blend `ONE, ONE`, output `(color · w, w)` with a Gaussian `w` over the ellipse.
4. `render()`: one triangle over the screen: `color / w` where `w > 0`, with a depth written so that terrain and the layers' depth order still work.
5. Without `EXT_color_buffer_float`, or if the framebuffer is incomplete: the flat look.

Questions phase 1 has to answer by experiment:

- **ε.** Botsch uses a constant, Potree twice the point radius, Schütz 1 % of the distance. Our splats range from centimeters to meters across zooms, so I propose
  ε in proportion to the splat's size, with a floor in pixels. Rotation quantization alone can move the rim of a splat of radius `r` by up to about `0.28 r` in depth.
  Too small leaves the outlines; too large mixes a bridge deck with what is under it (`bridge`, `overhang`).
- **The composite's depth.** The visibility depth is the front surface pushed back by ε, which would hide splats within ε behind the terrain. Either the composite
  takes ε back out, or the pass stores the surface depth. Needs a test on terrain.
- **Half-float precision** at high overdraw, and tiles of two zooms drawn over each other while loading.
- **Cost**, split into the second geometry pass and the fill, at 1920 x 1080 against the flat look (proposed limit, not yet agreed: 1.5 times its frame time).

Changes to the later phases, from what was read:

- **Phase 2 becomes narrower.** The perspective-correct footprint is already there (our quads lie in the splat's plane), so what remains is the low-pass of rank 2.
- **Phase 3 starts with eye-dome lighting**, on the depth phase 1 produces. Shading from normals is held: the sign ambiguity and 5-bit rotations limit it, and a
  photograph-like surface is better served by the stored colors (`?shade=0` is worth judging beside it).

Limits that rendering will not remove: colors taken from the wrong surface (E062, under a bridge), speckle that is in the data's colors (averaging softens it but also
softens true detail), and holes where there are no points.

**Baseline** (phase 0b): fixed views, pictures and frame times of the flat and soft looks are E064 in [EXPERIMENTS.md](../EXPERIMENTS.md),
made with `scripts/render-views.mjs`. The soft look, the default for real data, already takes 1.5 to 1.8 times the flat look's frame time
there.

**Phase 1** (E067, 2026-12-07): the first version of rank 1 is behind `?look=surface` (demo/src/surface-splat.ts, gpu-surfels.ts, surfel-layer.ts).
The tolerance is applied in the attribute pass, where each splat is drawn toward the viewer by a fraction of its own radius (Botsch's formulation),
so the visibility pass keeps the true front depth and the normalization writes it to the map's depth buffer unchanged. Pictures and frame times: E067.

## 8. Licenses

Techniques from papers are written from their descriptions. If code is ever taken, it comes from an MIT, BSD or Apache-2.0 source with credit. GPL (CloudCompare, and
by its own header Potree's EDL shader), AGPL (Potree-Next) and the Inria/MPII license (2DGS, Mip-Splatting code) are not to be copied from.
