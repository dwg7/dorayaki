# Inferred walls: notes (2026-12-20)

Status: an experiment (E082 to E084 in EXPERIMENTS.md), off by default. Everything under "proposals" is not approved.

## The idea and its limit

Airborne lidar sees roofs and ground and few facades. Completing walls has two parts, shape and then color, and three
families of method: (A) drop walls from the roof's edge to the ground, (B) spread observed colors over them, (C) draw them
with a generative model. Only A and B are implemented: fixed procedures, the same bytes from the same input, no network. The
rule is that something may be made up, but where it is made up is never hidden (D35, proposed). The README's "not a survey
product" holds for the inferred part with full force.

## Trying C later: conditions

1. Every generated splat is marked in the provenance plane with its own method code, per model and version.
2. It is a layer of its own, never merged with observed or with A and B's splats, and off by default.
3. Elements that can be invented (windows, doors, signs, lettering) need a rule first: either not generated, or generated only
   as texture without readable text, and said so wherever it is shown.
4. The model, its weights and its input are recorded so that a build can be repeated; if it cannot be repeated byte for byte,
   that is stated and its output is archived.
5. Measure A and B's shortfall on real data before starting, so that there is something to beat.

## Related work (how much was read)

| work | read | what it does | for us |
| --- | --- | --- | --- |
| GaussianEditor, arXiv 2311.14521 (another paper has the same name) | abstract only | editing a Gaussian splatting scene under 2D diffusion guidance, including removal and insertion | family C; needs a trained model |
| InFusion, arXiv 2404.11613 | abstract only | fills missing Gaussians with points from a diffusion-based depth completion | family C; needs observed images and a trained model |
| APC2Mesh, arXiv 2404.02391 | abstract only | building meshes from occluded airborne lidar by learned point completion and deformation | the same problem, by learned models; a reference for what A misses |

## Outlines from outside (proposal, not used)

The outlines now come from class 6 points alone. Outside outlines would give straighter walls and tell buildings apart; they
do not say where walls stand under eaves unless they are wall outlines. Terms as read on 2026-12-20 (the pages themselves, not
legal advice):

| source | terms | note |
| --- | --- | --- |
| Project PLATEAU ([site policy](https://www.mlit.go.jp/plateau/site-policy/)) | Public Data License 1.0, compatible with CC BY 4.0; cite, and say what was changed | the city models belong to the local governments; some content is under the Survey Act |
| GSI 基盤地図情報 ([content terms](https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html), [Survey Act procedure](https://www.gsi.go.jp/LAW/2930-index.html)) | PDL 1.0 for site content; survey results may need approval to copy or use (測量法 29, 30) | whether publishing tiles made with these outlines needs an application has to be checked first |
| OpenStreetMap ([copyright](https://www.openstreetmap.org/copyright)) | ODbL: credit, and share alike for derived data | share-alike would reach a tileset derived from it; the tiles are now CC0 |

Recommendation if outlines from outside are wanted: PLATEAU first. Whether any of these changes the license of the derived
tiles is hfu's decision.

## A separate bundle over the observed one (EqualTiles)

EqualTiles SPEC.md (0.1 draft, read in full on 2026-12-20) lets a bundle's `index.json` carry `replaces: ["layer", ...]`
(where this bundle has a tile, the reader drops those layers of the bundles below) and `covers: ["buildings"]` (the reader
drops only the features of those layers under this bundle's mesh, at the same order).

- Inferred walls as a bundle of their own, over the observed bundle, would separate them by file: a reader takes them only if
  it asks. The archives of observed data would not be rebuilt, and A, B and a later C could each be a bundle.
- Neither field is wanted for walls: they add to the data below and replace nothing. Both speak of layers and features of
  vector tiles, which a Surfel Block does not have.
- The provenance plane would still be written inside the bundle: a file name is not a mark that travels with the splats.
- The cost is a second archive and a second request per tile, and the builder for it does not exist. Not proposed now; worth
  another look if walls are built over an area already published.
- Seen while reading, not part of this work: the spec's catalog field is `lat`, Dorayaki's `index.json` writes `latitude`.

## Open

- Real data (E083, E084), including D31 and return intensity.
- Walls at z16 and below, which have none now.
- Other tools that read z17 blocks (`terrain:samples`, `lint:tour`, the software renderer without `--inferred`) see the
  observed splats only, which is what they should measure.
