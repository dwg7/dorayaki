# The line within Japan: finishing Nagasaki, then Shizuoka, then others (study, 2026-12-06)

Status: a study. Nothing here is started or published. The owner's direction (2026-12-06): Nagasaki first, then Shizuoka, then
Hiroshima, Nagano and other projects; from after Nagasaki, probably publication on Source Cooperative rather than the tile server used
until now (a leaning, not a decision).

Figures marked *estimate* are arithmetic from measurements elsewhere, not measurements of the thing itself.

## 1. Finishing Nagasaki

Done 2026-12-17: all 7,997 sheets are built and served ([datasets.md](datasets.md)). What follows is the study of 12-06.

- Built and served: stage 4, 4,669 sheets (4,496 codes of the sheet index and 173 split sheets it hides), 66.6 GB.
- The index has 7,824 sheets, 1,613 GB as zips. Not built: 3,328 (Tsushima 1,484, Goto 832, Shin-Kamigoto 673, Iki 339), of which 834
  are downloaded. Missing: 2,494 zips, 521 GB.
- Download: 915 sheets a day measured 12-02 to 12-04, so about 3 days of downloading once the publisher's stop ends (*estimate*).
- One last build of everything (*estimate*, scaled from stage 4 by zip bytes): about 92 billion points, shards about 1.5 TB (0.6 TB
  beyond the clone), archive about 115 GB, tile jobs about 33 h, scatter 4 to 5 h, colors under 2 h. It does not fit the 317 GB free
  on the data disk: it needs the next disk, or old work areas deleted (the owner's call).
- Not examined: whether hidden split sheets exist in the remaining projects (E049's search), and the color match for Tsushima, Goto and
  Iki, whose surveys are new to the table.

## 2. Shizuoka (VIRTUAL SHIZUOKA)

The data is in a public bucket (`virtual-shizuoka.s3.ap-northeast-1.amazonaws.com`) that lists its contents. Listed whole on
2026-12-06 (416,276 objects; no data downloaded). All names are in zone VIII.

| airborne laser, all returns, one copy per sheet (newest first) | sheets | zipped |
| --- | ---: | ---: |
| 2025 `LP/Original` | 4,305 | 1.88 TB |
| 2022 `LP/Ground` | 628 | 0.34 TB |
| 2021 `LP/Original` | 35,340 | 8.34 TB |
| 2020 `LP/Ground` | 15,621 | 3.20 TB |
| 2019 `LP/Ground` (not repeated in 2020) | 105 | 0.02 TB |
| **all** | **55,999** | **13.8 TB** |

- Assumed, not checked except for 2019: that `Original` (2021, 2025) and the 2019, 2020 and 2022 `Ground` folders hold all returns. In
  2019 `LP/Ground` holds all returns despite its name (build.md). 8,372 sheet names have files of other kinds only. Mobile mapping
  (about 4 TB) is left out.
- A sheet is about 0.12 km², so about 6,700 km². Against Nagasaki: 8.6 times the zips; LAS about 25 TB and on the order of 700 billion
  points (*estimate* from one 2019 sheet's ratios).
- Archive: about 150 to 250 GB (*estimate*: the z17 cap of 2 MB bounds it by area). Shards: about 21 TB in all if built at once
  (*estimate*), which no disk here holds.
- **So Shizuoka is built region by region**, each region downloaded, built, checked and its shards removed before the next. This
  needs one piece of builder work first: the zooms below z17 where regions meet must come out as one (either regions as separate
  archives the client lists, or a merge of the lower zooms from the regions' pieces). Not designed.
- Time: at the 19.4 h per 54 billion points of stage 4, tile jobs alone are on the order of 10 days on the present machine; download
  speed from the bucket is not measured.
- Color: surveys of different years and companies; E033 and E051 apply, with a new reference. Not tried.
- License: the prefecture states CC BY 4.0; a catalog page of the mid-west set shows ODbL (web search, 2026-12-06). **To read at the
  source before anything is published.**
- Proposed first step (small): one region of 300 to 500 sheets (about 100 GB zipped) around the Kawazu tileset or Atami, to measure
  download speed, points, bytes, the color seams between 2019/2020 and 2021, and to settle the license wording.

## 3. Hiroshima, Nagano, others

| | what was read (2026-12-06) | not known | needed from the owner |
| --- | --- | --- | --- |
| Hiroshima (DoboX) | grid, contour and ortho data download without application; "shared data" needs an account and an application by mail ([information](https://hiroshima-dobox.jp/information/71)). Terms: content is CC BY 4.0 unless higher rules or the data manager's say otherwise, credit naming 広島県インフラマネジメント基盤 ([terms](https://hiroshima-dobox.jp/pages/terms)) | whether the original point cloud is the shared data (likely, not stated); the terms say nothing about shared data and publishing derived works; format, color, size | an account and the application, if original points are shared data |
| Nagano | a list of airborne surveys with original LAS exists on the prefecture's sabo map; the page was too large to read | license, coverage, size, color, how to download | a look in the browser |
| Tokyo | 23 wards, Tama and islands published as open data; the distribution site refused automated reads earlier | sizes, format | downloads by hand |
| Wakayama | the prefecture says it publishes point clouds over about 65 % of its area (search result) | everything else | — |

Order proposed: Shizuoka pilot, then whichever of Hiroshima and Nagano has usable terms and a download that needs no hand work per
sheet. Ask about Hiroshima's shared data before building anything from it.

## 4. Publishing after Nagasaki on Source Cooperative

What exists: PMTiles read directly by the page with range requests (E052); Rotterdam and Hong Kong published this way; the existing
decoder, cap and cancelling apply.

What changes against a tile server:
- **Loading**: one range took 0.47 to 0.86 s from the app's browser pane, and the answers were not cached at the edge (E052, a few
  requests). Not measured for a large archive in Japan, nor for a tour. This is the first thing to measure (a loading question, so
  with the viewer's owner).
- **Updating**: publish each version under a new object name (`dorayaki/jp-<area>-<version>.pmtiles`) and change the address in
  `places.ts`; nothing is replaced under a reader's feet, and rolling back is the old address. Old objects are removed only with the
  owner's go.
- **Size and upload**: one archive per region keeps uploads resumable in practice (tens of GB each). The upload speed from here is
  not measured at this size. Credentials stay with the owner (`source-coop login`); each file needs the owner's go.
- **Attribution** goes in the archive's metadata and in `places.ts`; derived tiles CC0 for our own part, the sources' terms kept.
- Nagasaki itself, and the other sets already on the tile server, stay there unless the owner decides to move them. Moving the last
  Nagasaki archive (about 115 GB) is the natural test at size.
