# Operations: the production runbook

For whoever (person or agent) keeps the real-data tilesets going, with no memory of earlier work. The role covers tile production
(downloads, builds, color, serving, upkeep of published tiles) and upkeep of the formats (Surfel Block, the MLT frame, the class
plane, the provenance plane, the builder: format.md, build.md). Tours and the camera package are another role's (2026-12-06).

Written 2026-12-06 from what stages 1
to 4 of the Nagasaki tileset showed. Recipes and sizes are in datasets.md, the builder in build.md.

Hosts, remote directories, credentials and anything about the machine's owner are not kept here. Local directories are named as
variables; the values in use are in each stage's config file, beside its data.

## Who decides what

- The owner approves: starting a stage, every upload or replacement of a served file (each one), deleting or moving data, anything
  new published, terms of use and sign-ins. A relayed approval from another agent is confirmed with the owner when it covers one of
  these.
- The owner merges pull requests.
- Downloads from a public source run one at a time, with a pause, and are not widened (new sites, more connections) without the owner.

## Reporting

- A download is reported by **the time of the last successful file**, never by "the process is running" (`health.py` prints the line
  to quote).
- A build is reported by bytes done and a time of day it should end (`build-progress.py`), at each stage's end.
- Say what was not checked.

## Routine check

```sh
ON_DIR=<download dir> scripts/opennagasaki/downloader.sh status
df -h <data volume> /System/Volumes/Data
sysctl vm.swapusage
```

`STALE` from `status` means no file for 3 hours: read the log, then the source's notices before touching anything.

## Downloader

`scripts/opennagasaki/fetch.py`, run through `downloader.sh start|stop|status` with `ON_DIR` (and `ORDER`, the order of codes).
`start` copies the scripts to `$ON_DIR/bin`, so switching or removing a checkout does not affect a running download. `index.json` is
the download page's sheet list, saved by hand in a browser; zips land in `$ON_DIR/zips` (may be a link to another disk).

- Origin unreachable (no name, no connection, 429, 5xx): it holds on the same file and asks again up to once an hour. Nothing to do.
- One file failing while the origin answers: skipped after 6 tries. Any restart takes skipped files up again.
- Announced stops: the publisher, Nagasaki Prefecture Construction Technology Research Center, posts them at
  <https://www.nerc.or.jp/news/> (the 2026-12-04 18:00 to 12-06 18:00 stop for its yearly power inspection was announced on 11-12;
  in rain it moves a week). The data host and the main site are different servers, so the notice can be read while the data host
  is down.
- Names resolving only now and then: the primary name server is in the publisher's building. Ask a second resolver before concluding
  anything (`dig @8.8.8.8 <name>`).
- After a reboot nothing starts by itself: run `start`.

## A new stage

Preconditions: the owner's go; the new sheets downloaded; free space (stage 4: 1,956 new sheets added 272 GB of shards and about
200 GB of work and output; the whole work area's shards are 863 GB, cloned copy-on-write from the previous one); no other heavy job
on the machine (8 GB of memory, 3 workers).

1. Codes: copy the previous stage's codes file and **append** the new codes (indices must not move). A sheet split between two
   municipalities that the index hides is `<CODE>-<project>` (E049).
2. A config file beside the data (see the head of `scripts/ops/stage.sh` for the variables).
3. From a checkout that is left alone while a phase runs:

```sh
scripts/ops/stage.sh <config> table      # color-match table; PROJECTS adds the new projects
scripts/ops/stage.sh <config> scatter    # clones the previous work area, scatters the new sheets
scripts/ops/stage.sh <config> colors     # E051 statistics, sheet offsets, regional field, measures
scripts/ops/stage.sh <config> build      # all tiles, gather, archive
python3 -I scripts/ops/build-progress.py data/tiled-work/<name>
```

Run each in the background (`nohup ... &`); each resumes when run again (finished sheets and tiles are skipped). Stage 4 (4,669
sheets) took: table 1 min, scatter 2.5 h for the new sheets, colors 55 min, build 19.4 h.

4. Look before uploading: the run report, `E051_DIR/measure.log` and `gamut.log` against EXPERIMENTS.md E051, and a few views in the
   local demo (new areas, a known problem area, the whole prefecture).

The scatter's rules come from the environment or the stage's config: `DORAYAKI_NOCOLOR=drop` and `DORAYAKI_MIN_Z=-30` for Open
Nagasaki (documents/build.md). A stage keeps its earlier stages' shards, so a changed rule or color table reaches an old sheet only
if it is scattered again (remove its `scatter-<index>.json`).

Before the table is used, check that its statistics are stable: 12 sheets a project were not (ground color moved by up to 8 in L
against 96 sheets); use about 100 sheets for a project added to the table.

Give each stage its own `E051_DIR`: `p0.py` keeps the parts it finds. Check `p1.log` for sheets at a clamp. The limit of sheets in the color statistics is 8,192 (`scripts/color-seams/lib.py`).

## Memory and disks

- Aggregate inside worker processes: returning per-point arrays from a pool once exhausted the memory and panicked the machine.
- The build writes only to the data disk, but swap grows on the system disk (8 GB seen; free space there fell to 6 GB once). Watch
  both; below about 3 GB free on the system disk, stop the build (it resumes).
- Deleting old work areas needs the owner. The previous stage's work area and a local copy of the served archive stay until the new
  one is served and checked.

## Replacing the served archive

With the owner's go for this file:

```sh
REMOTE=<host> REMOTE_DIR=<dir> scripts/ops/upload-archive.sh check <name>
REMOTE=<host> REMOTE_DIR=<dir> scripts/ops/upload-archive.sh upload <archive> <name> <tag>
REMOTE=<host> REMOTE_DIR=<dir> scripts/ops/upload-archive.sh swap <name> <tag> <local copy of what is served> <archive>
python3 -I scripts/ops/verify-served.py <tileset url> <local tile dir> --version <new v>
```

Prefer the local network to a tunnel (stage 4: 66.6 GB in 42 min). The swap renames the new file over the served one in one step (`mv -f`):
the name never goes away. (Until 2026-12-06 it was removed and the new one renamed 8 s later.) With a tile server, tell its keeper
before the swap, so that the new file can be checked beside the old one. Then pin the version (below). Rolling back is the same two steps with the old copy.

## Writing a published EqualTiles bundle again as one `.equat` (draft, not yet run at full size)

For a face bundle made before D37 (Nagasaki: 108 GB, 178,172 tiles, of which 174,296 are orders 13 to 15, 105.8 GB). Orders 13 to 15
are taken as they are; orders 5 to 12 are made again from them. Sasebo and NYC Midtown were done this way (E089).

Preconditions: the owner's go to run, and on which machine. Disk for the source (108 GB, if it is not there already), the taken tiles
(106 GB and about 2 GB of pyramid) and the `.equat` (108 GB): about 325 GB, free. No other heavy job on the machine or the disk.
A directory of its own; nothing else on the volume is touched.

1. **Source.** If the build's own `face1.pmtiles` is still on disk, use it with its `index.json`. Otherwise download the published
   file (`curl -C -` resumes) and check its size and multipart ETag (64 MiB parts) against the server's.
2. **Take** (into an empty directory; about a quarter to half an hour of disk work, not measured at this size):

```sh
npm run equaltiles:take -- <bundle dir> <work dir> 13
```

   Check: 174,296 tiles, 105,780,596,864 bytes (orders 13 to 15). Interrupted: delete `<work dir>` (your own output) and run again.
3. **Pyramid and `.equat`** (about an hour: the pyramid of the same prefecture took that on an external SSD; not measured with `.equat`):

```sh
DORAYAKI_EQ_OUTPUT=equat DORAYAKI_EQ_LATITUDE=authalic DORAYAKI_PYRAMID_BELOW=13 \
  DORAYAKI_ATTRIBUTION="<the source's, as in the old index.json>" EQ_PHASE=pyramid \
  npm run -s equaltiles:build -- - 1 <work dir> nagasaki 5
```

   Writes `<work dir>/bundle.equat` through `.tmp`, so a failed run leaves no file under the name. Interrupted: run the same command
   again (it writes orders 5 to 12 anew).
4. **Verify**, before anything is uploaded: the lowest height of each order (`lowestMetres` in the build's JSON; the block's `zOrigin` for a
   tile not built here) is what the data can hold (Nagasaki: not under -30 m, D34; a stray point at -10,000 m also coarsens the tile's
   heights to 0.6 m steps); `equat verify` (dwg7 / hfu `equat`) on the file; every tile of `equat show --hashes` against
   the loose tiles (sha256 and size; `verify --against` wants a face bundle, not loose tiles); the tiles of orders 13 to 15 against
   the source archive; low orders looked at in the viewer beside the old bundle.
5. **Upload** (the owner's go, naming the path and size): a new dated directory, never over an existing one, with the script below
   (108 GB is about 1,610 parts of 64 MiB). It refuses a key that holds an object, waits when the login expires and resumes. The login
   must be visible to the shell that runs it (an SSH session may not see the one made at the machine). 108 GB took 3 to 5 1/2 hours.
6. **Match**: size; multipart ETag from the local file; first, middle and last 4 MiB by range; a range request answers 206 with CORS;
   the public address opened in the viewer. Then record the path and size; the old bundle stays until the owner says otherwise.

```sh
STATE=<a new directory> scripts/ops/upload-source-coop.sh <file> <path under the bucket>
```

Checklist: go (run) / disk free / source size and ETag / take counts / build ends with `equatBytes` / verify OK / hashes all equal /
lowest height / viewer / go (upload) / key empty (the script checks) / size, ETag, ranges / record.

## The archive's metadata

Keep it to a few kB: a tile server may copy it for every request (NOTES.md 2026-12-06), and it is public. The builder writes only a
summary (`src/tileset-metadata.ts`); the per-tile list and the input paths stay in the local `manifest.json`. For an archive built
before 2026-12-06, `python3 -I scripts/ops/slim-metadata.py <in> <out>` makes a copy with the same tiles; serving it is a replacement
like any other (the rollback copy is the served file's local copy).

Done on 2026-12-06 for Nagasaki (4,070 kB to 589 B of metadata; the TileJSON from 4.07 MB to 1.2 kB), Sasebo and Kawazu, swapped with `mv -f`
after the tile server's keeper had checked the new files; Martin 2.0.0 logged only "Updated source" and 120 random tiles matched
(datasets.md). The site's `?v=` for Nagasaki moved to `20261206a` so that caches drop the old 4 MB TileJSON.

## Pinning a version and the site

Edit the address and `?v=` in `demo/src/places.ts`, record the stage in datasets.md, `npm run site`, commit `docs/`, pull request.
Until it is merged the published page asks for the old `?v=`, and caches may mix old and new tiles for some hours.

`docs/viewer.html` is generated and conflicts with any other pull request that rebuilt it: do not resolve it by hand. Merge main, take
either side, `npm install` (dependencies pinned by Git tags change), `npm run site`, test, commit.

## Other things kept going

| what | where it is written |
| --- | --- |
| The formats: changing the binary layout means format description, encoder, decoder, fixtures and tests together, and saying whether compatibility breaks | format.md, AGENTS.md (Change discipline) |
| The viewer's GPU buffers and caches (E055). Loading and tile selection are another role's since 2026-12-06; a size table made with each stage may join the stage steps (E061) | EXPERIMENTS.md E050, E055; scripts/e055-*.{js,mjs,swift} |
| Foreign sources; Rotterdam and Hong Kong (published from Source Cooperative): credits must agree in archive metadata, places.ts and world.md; every upload needs the owner. Rebuilds: `scripts/world/{rotterdam,hong-kong,bern}/build.sh` (see each head) | world.md |

## Lessons (2026-11-27 to 12-06) and what was done

| lesson | done |
| --- | --- |
| A live process was reported as a working download; nothing had arrived for 36 h | `health.py`: judged by the last success; the watcher logs `STALE` |
| An outage used up the retries and skipped sheet after sheet | the downloader holds while the origin is unusable |
| The notice of the stop was online three weeks before | the notice page is in this runbook |
| Operating scripts lived only on the data disk, tied to one session's paths | downloader, stage, progress, upload and check scripts in `scripts/` |
| Build time guessed from tile counts was 2 to 3 times too long | `build-progress.py` goes by bytes |
| Uploads were checked with hand-picked tiles | `upload-archive.sh` compares SHA-256 and refuses a swap without a matching rollback copy; `verify-served.py` samples every zoom |
| Tests failed on stale output of deleted sources | `npm test` clears `build-test/` first |
| A color script had a fixed path to the sheet index | `E051_INDEX` |

## Proposed, not done

- The ledger of places read at run time instead of being compiled into `docs/viewer.html`, so a new `?v=` is a one-line change.
- Typecheck and tests run on pull requests (the repository has no checks).
- A vertical-datum text the builder takes from the environment, so a foreign archive needs no hand edit of its metadata.
- A notification to the owner when the download or a build goes stale, instead of a line in a log.
- With the owner: which old work areas go, and how the next disk is used.
