#!/bin/sh
# Rotterdam (AHN5 37HN1) from the downloaded LAZ to the tileset ahn-37hn1 (documents/world.md). From any checkout of the repository:
#   sh scripts/world/rotterdam/build.sh <data dir>        (about 24 GB of LAS in <data dir>/las, delete afterwards)
# The attribution is the published archive's; it must agree with places.ts and world.md. Nothing is uploaded.
set -e
D=$(cd "${1:?data dir}" && pwd)
cd "$(dirname "$0")/../../.."
date; python3 -I scripts/world/rotterdam/convert.py "$D"; date
export DORAYAKI_ATTRIBUTION='Sources: <a href="https://www.ahn.nl/">AHN5</a>, Het Waterschapshuis · colors from <a href="https://www.beeldmateriaal.nl/">Beeldmateriaal Nederland</a> aerial photos · colored point cloud by <a href="https://geotiles.citg.tudelft.nl/">GeoTiles</a> (<a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>) · cropped, reprojected and converted to Gaussian splat tiles by <a href="https://github.com/dwg7/dorayaki">Dorayaki</a>, an experiment, whose own contribution is <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>'
export DORAYAKI_ADAPTIVE_LEVELS=3 DORAYAKI_ADAPTIVE_THICKNESS=0.2 DORAYAKI_ADAPTIVE_COLOR=0.2 DORAYAKI_ADAPTIVE_SPARSE=0
export DORAYAKI_LOWER_ZOOMS=16,15,14,13 DORAYAKI_ZOOM_CELL_SCALE=2 DORAYAKI_Z17_CELL_SCALE=2 DORAYAKI_ZOOM_TARGET_SPLATS=17:100000,16:100000,15:160000,14:160000,13:160000
export DORAYAKI_MIN_LONG_AXIS_PX=16:2,15:2,14:2,13:2 DORAYAKI_MERGE_MAX_SCALE=17:2 DORAYAKI_MAX_TILE_BYTES=17:2000000 DORAYAKI_PYRAMID_ZOOMS=12,11,10,9,8,7,6
list=$(ls "$D"/las/37HN1_??.las | paste -sd, -)
/usr/bin/time -l npm run -s build:tiled -- ahn-37hn1 utm31n "$list" --workers 3
date
