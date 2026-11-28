# E033 small color trial (2026-11-29)

The scripts behind the four-way comparison in EXPERIMENTS.md E033, kept to reproduce it. A prototype, not a package command.

1. `node scripts/e033-color-trial/sample.mjs <dir>` (after `npm test`, which compiles `build-test/`): samples about 500,000 points per
   sheet of the two test areas from the Open Nagasaki zips (`/Volumes/dorayaki/opennagasaki`, paths in the script) into `<dir>/points-{a,b}.f64`.
2. `python3 scripts/e033-color-trial/gsi.py <dir>` (numpy, Pillow): fetches the GSI seamless photo tiles at z17 over each area, one at a
   time with a pause, into a mosaic per area.
3. `python3 scripts/e033-color-trial/trial.py <dir> <out>`: the corrections M0 to M4, the seam and photo scores, and the seam images.
