#!/bin/sh
# Bern (swisstopo sheet 2600-1199) colored from the orthophoto: tileset, terrain and both PMTiles archives (documents/world.md, E062).
# Source files by hand from data.geo.admin.ch: swisssurface3d_2023_2600-1199_2056_5728.las.zip (unzipped) and
# swissimage-dop10_2024_2600-1199_0.1_2056.tif. From any checkout of the repository:
#   sh scripts/world/bern/build.sh <source.las> <orthophoto.tif> <out dir> [<name>]
# <name> (default bern-photo): the tileset in demo/tiles/<name>, the terrain in demo/tiles/<name>-dtm; <out dir>/dorayaki-<name>.pmtiles
# and dorayaki-<name>-dtm.pmtiles. GDALPY: a Python with GDAL's bindings and numpy. 530 m is drawn outside the sheet. Nothing is uploaded.
set -e
[ $# -ge 3 ] || { sed -n 2,9p "$0"; exit 2; }
las=$(cd "$(dirname "$1")" && pwd)/$(basename "$1"); ortho=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
mkdir -p "$3"; out=$(cd "$3" && pwd); name=${4:-bern-photo}
GDALPY=${GDALPY:-python3}
cd "$(dirname "$0")/../../.."
ATT='Source: <a href="https://www.swisstopo.admin.ch/">©swisstopo</a> (swissSURFACE3D 2023 lidar, SWISSIMAGE 2024 orthophoto; <a href="https://www.swisstopo.admin.ch/en/terms-of-use-free-geodata-and-geoservices">terms</a>) · colored from the orthophoto, reprojected and converted to Gaussian splat and terrain tiles by <a href="https://github.com/dwg7/dorayaki">Dorayaki</a>, an experiment, whose own contribution is <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>'
python3 -I scripts/world/bern/convert.py "$las" "$ortho" "$out/$name-utm32n.las" "$out/$name-ground.tif"
export DORAYAKI_ATTRIBUTION="$ATT" DORAYAKI_ADAPTIVE_LEVELS=3 DORAYAKI_ADAPTIVE_THICKNESS=0.2 DORAYAKI_ADAPTIVE_COLOR=0.2 DORAYAKI_ADAPTIVE_SPARSE=0
export DORAYAKI_LOWER_ZOOMS=16,15,14,13 DORAYAKI_ZOOM_CELL_SCALE=2 DORAYAKI_Z17_CELL_SCALE=2 DORAYAKI_ZOOM_TARGET_SPLATS=17:100000,16:100000,15:160000,14:160000,13:160000
export DORAYAKI_MIN_LONG_AXIS_PX=16:2,15:2,14:2,13:2 DORAYAKI_MERGE_MAX_SCALE=17:2 DORAYAKI_MAX_TILE_BYTES=17:2000000 DORAYAKI_PYRAMID_ZOOMS=12,11,10,9,8,7,6
npm run -s build:tiled -- "$name" utm32n "$out/$name-utm32n.las" --workers 3
cp "demo/tiles/dorayaki-$name.pmtiles" "$out/"
"$GDALPY" scripts/world/bern/fill.py "$out/$name-ground.tif" "$out/$name-ground-filled.tif"
"$GDALPY" scripts/ground-dem.py "$out/$name-ground-filled.tif" "demo/tiles/$name-dtm" --outside 530
npm run -s pack:dem -- "demo/tiles/$name-dtm" "$out/dorayaki-$name-dtm.pmtiles" --attribution "$ATT"
(cd "$out" && shasum -a 256 dorayaki-*.pmtiles > SHA256SUMS)
