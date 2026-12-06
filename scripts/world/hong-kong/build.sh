#!/bin/sh
# Hong Kong Central (sheet 11-SW-8B) from CEDD's two files to the published tileset and terrain (documents/world.md; E048, E052).
# The files are ordered by hand on CEDD's portal (a CAPTCHA and terms to accept: the owner's). From any checkout of the repository:
#   sh scripts/world/hong-kong/build.sh <source LAS> <source DTM.tif> <out dir> [<name>]
# <name> (default hk-central): the tileset in demo/tiles/<name>, the terrain in demo/tiles/<name>-dtm and <out dir>/<name>-dtm.pmtiles.
# GDALPY: a Python with GDAL's bindings and numpy. The attribution is the published archives'; it must agree with places.ts and
# world.md. The published splat archive's `verticalDatum` text was edited afterwards (the builder writes its own). Nothing is uploaded.
set -e
[ $# -ge 3 ] || { sed -n 2,9p "$0"; exit 2; }
las=$(cd "$(dirname "$1")" && pwd)/$(basename "$1"); dtm=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
mkdir -p "$3"; out=$(cd "$3" && pwd); name=${4:-hk-central}
GDALPY=${GDALPY:-python3}
cd "$(dirname "$0")/../../.."
ATT='Source: 2020 airborne LiDAR data (points) and its digital terrain model (terrain), <a href="https://sdportal.cedd.gov.hk/">CEDD Spatial Data Portal</a>, Civil Engineering and Development Department, Government of the Hong Kong Special Administrative Region. The Government owns the intellectual property rights in the data and in all copies (<a href="https://sdportal.cedd.gov.hk/templates/terms-and-conditions-of-use/tcu_en.html">terms</a>) · reprojected, colored by class and converted to Gaussian splat and terrain tiles by <a href="https://github.com/dwg7/dorayaki">Dorayaki</a>, an experiment, whose own contribution is <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>; that does not extend to the Government'\''s rights. The Government'\''s data may not be re-sold (<a href="https://data.gov.hk/en/faq">DATA.GOV.HK FAQ</a>, Q4)'
python3 -I scripts/world/hong-kong/convert.py "$las" "$out/$name-utm50n-class.las"
export DORAYAKI_ATTRIBUTION="$ATT" DORAYAKI_ADAPTIVE_LEVELS=3 DORAYAKI_ADAPTIVE_THICKNESS=0.2 DORAYAKI_ADAPTIVE_COLOR=0.2 DORAYAKI_ADAPTIVE_SPARSE=0
export DORAYAKI_LOWER_ZOOMS=16,15,14,13 DORAYAKI_ZOOM_CELL_SCALE=2 DORAYAKI_Z17_CELL_SCALE=2 DORAYAKI_ZOOM_TARGET_SPLATS=17:100000,16:100000,15:160000,14:160000,13:160000
export DORAYAKI_MIN_LONG_AXIS_PX=16:2,15:2,14:2,13:2 DORAYAKI_MERGE_MAX_SCALE=17:2 DORAYAKI_MAX_TILE_BYTES=17:2000000 DORAYAKI_PYRAMID_ZOOMS=12,11,10,9,8,7,6
npm run -s build:tiled -- "$name" utm50n "$out/$name-utm50n-class.las" --workers 3
"$GDALPY" scripts/world/hong-kong/dtm.py "$dtm" "$out/$name-dtm-3857.tif"
"$GDALPY" scripts/ground-dem.py "$out/$name-dtm-3857.tif" "demo/tiles/$name-dtm"
npm run -s pack:dem -- "demo/tiles/$name-dtm" "$out/$name-dtm.pmtiles" --attribution "$ATT"
