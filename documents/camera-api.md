# The camera moved to dwg7/michiyuki (2026-12-05)

Dorayaki's camera is its own repository, [dwg7/michiyuki](https://github.com/dwg7/michiyuki) (道行き; CC0, 0.x), with the history of
`camera/` and its tests. Dorayaki depends on its tag `v0.2.2` (`package.json`; the changes since 0.1.0 are in michiyuki's CHANGELOG: a MapLibre adapter and rails for a tour's path in 0.2, landmarks a follow looks at in 0.2.1 and 0.2.2). The name was proposed by an AI agent (Claude, as
Dorayaki's camera agent); hfu chose it.

- The text that stood here (our API, murorantiles' implementation, the proposed API) is
  [documents/camera-api.md there](https://github.com/dwg7/michiyuki/blob/v0.1.0/documents/camera-api.md).
- Paths such as `camera/shot-player.ts` in EXPERIMENTS.md and NOTES.md are of the time; the files are `src/` there.
- Still here: the tools that read our DEM and tiles (`plan:compile`, `measure:flight`, `plan:revise`, `lint:tour`), the tile selection
  and tour plan, the plans and shots of the demo (the Muroran ones too: the published viewer opens them; michiyuki has copies as examples).
