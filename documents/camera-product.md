# The camera as its own repository (2026-12-05, proposed)

A proposal, written for hfu to decide. hfu decided on 2026-12-05: [dwg7/michiyuki](https://github.com/dwg7/michiyuki) was created and
tagged `v0.1.0`, and Dorayaki depends on it (steps 2 and 3; the Muroran plans and shots stayed here as well). Steps 4 and 5 are open.
The text below is as proposed. It follows [camera-api.md](camera-api.md), step 4.

## Recommendation

Move the camera into its own repository, **dwg7/michiyuki** (道行き: in kabuki and bunraku, the scene of a journey), under CC0, as
version 0.x, distributed by Git tags without npm publication at first. Dorayaki then depends on a tag of it.

## Why now, and what speaks against

- There are users outside Dorayaki: hfu/ax carries a copy of the shot player built from one commit, and hfu/murorantiles tries the
  follow, framing and eye motions. Both take files by hand.
- The core already imports nothing outside itself, has one entry, a facade and schemas.
- Against: the camera still changes fast (three motions on 2026-12-05 alone), and a change that touches the player and the demo becomes
  two pull requests and a tag. If the next work is mostly new motions driven by Dorayaki's tours, waiting some weeks is cheaper.

## What moves, what stays

| Moves | Stays in Dorayaki |
| --- | --- |
| `camera/` (about 2,800 lines) and its schemas | the tile selection, streaming and drawing (they import the camera model from the package) |
| the tests that import only the camera (two of them read the Sasebo and shipyards shots: copies go along as test fixtures) | the tests of tile selection and tour plan; the check that the camera's Earth is the tiles' |
| the Muroran plans and compiled shots, as examples (data by their coordinates only) | the Sasebo and shipyards plans and shots |
| `documents/camera-api.md`; the camera parts of `documents/director.md` | EXPERIMENTS.md (E031 to E059 keep their record here; the new repository links to it) |
| | `plan:compile`, `measure:flight`, `plan:revise`, `lint:tour`: they read our DEM and our tiles |

The command-line tools can follow once they take the world as a given file or function instead of our DEM address and tile directories.

## Shape of the new repository

```text
src/           the core, as now
schema/        the two JSON Schemas
dist/          one ES module and its types, committed at each tag (a page can take it by a CDN address of the tag, or copy it)
examples/      one page that plays the Muroran shots over a public basemap
test/
```

- No runtime dependency. MapLibre GL JS is a peer, by its types only; tried with 6.16.0 (here) and, by hfu's report, in murorantiles.
- Names, shot and plan files stay as they are. 0.x: breaking changes allowed, each named in a change log.
- Dorayaki depends on `github:dwg7/michiyuki#v0.1.0`; `camera/` is removed here in the same pull request that adds the dependency, and
  both committed plan families must compile to the same bytes.

## Name

| Name | Meaning | npm | dwg7 on GitHub |
| --- | --- | --- | --- |
| **michiyuki** | 道行き, the journey scene | free | free |
| fukan | 俯瞰, looking down over | free | free |
| chokan | 鳥瞰, a bird's view | free | free |
| nagame | 眺め, a view | free | free |
| maplibre-director | says what it is | free | free |

Checked on 2026-12-05: the exact npm name and a repository of that name under dwg7. Trademarks and other registries were not checked.
`michiyuki` is about moving through places, which is what the camera adds to a map; `fukan` and `chokan` describe a still view;
`maplibre-director` is plain but reads as part of the MapLibre project.

## Steps, each shown before the next

1. hfu: the name, and whether to do it now.
2. Create the repository with the history of `camera/` and its tests, build `dist/`, tag `v0.1.0`.
3. Dorayaki takes the tag; compiled plans byte for byte, tests, the viewer's tours looked at.
4. murorantiles and hfu/ax are told; each moves when it wants (their copies keep working).
5. Later, each on its own: limits in one place; checks without our data; the tools; npm publication.

## Known weaknesses to carry over as issues

- A planned track's first and last seconds show acceleration peaks (14 to 21 m/s² against 2.5 planned, E057, E058).
- Terrain not yet loaded counts as 0 m when a plan is compiled in a page.
- An eye's way is not checked against buildings (E059).
- Comfort limits are spread over the code and the tools.
