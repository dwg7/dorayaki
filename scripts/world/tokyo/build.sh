#!/bin/sh
# Tokyo's 23-ward point cloud (東京都デジタルツイン実現プロジェクト 区部点群データ, the 2024 release; LAS 1.2, point format 3, colored,
# JGD2011 plane rectangular zone IX) to a tileset. From any checkout of the repository:
#   sh scripts/world/tokyo/build.sh <name> <las dir> <mesh> [<mesh> ...]     e.g. ueno <las dir> 09LD0856 09LD0857 09LD0866 09LD0867
# <las dir> holds the unzipped <mesh>.las files (one zip per survey mesh of about 400 x 300 m, from
# https://gic-tokyo.s3.ap-northeast-1.amazonaws.com/2024/dig/lp/<mesh>.zip). The recipe is Rotterdam's (scripts/world/rotterdam/build.sh).
# The licence is CC BY (the dataset page names CC BY, linking http://www.opendefinition.org/licenses/cc-by/, without a version; checked by hand on 2026-12-06). The attribution must agree with places.ts. Nothing is uploaded.
set -e
name=${1:?name}; D=$(cd "${2:?las dir}" && pwd); shift 2
[ $# -gt 0 ] || { echo "no meshes" >&2; exit 1; }
cd "$(dirname "$0")/../../.."
list=$(for m in "$@"; do f="$D/$m.las"; [ -f "$f" ] || { echo "missing $f" >&2; exit 1; }; echo "$f"; done | paste -sd, -)
export DORAYAKI_ATTRIBUTION='Point cloud: Tokyo Metropolitan Government, 東京都デジタルツイン実現プロジェクト 区部点群データ (2024, <a href="https://www.geospatial.jp/ckan/dataset/tokyopc-23ku-2024">G空間情報センター</a>, <a href="http://www.opendefinition.org/licenses/cc-by/">CC BY</a>), processed into Gaussian splat tiles by <a href="https://github.com/dwg7/dorayaki">Dorayaki</a>'
export DORAYAKI_ADAPTIVE_LEVELS=3 DORAYAKI_ADAPTIVE_THICKNESS=0.2 DORAYAKI_ADAPTIVE_COLOR=0.2 DORAYAKI_ADAPTIVE_SPARSE=0
export DORAYAKI_LOWER_ZOOMS=16,15,14,13 DORAYAKI_ZOOM_CELL_SCALE=2 DORAYAKI_Z17_CELL_SCALE=2 DORAYAKI_ZOOM_TARGET_SPLATS=17:100000,16:100000,15:160000,14:160000,13:160000
export DORAYAKI_MIN_LONG_AXIS_PX=16:2,15:2,14:2,13:2 DORAYAKI_MERGE_MAX_SCALE=17:2 DORAYAKI_MAX_TILE_BYTES=17:2000000 DORAYAKI_PYRAMID_ZOOMS=12,11,10,9,8,7,6
date
npm run -s build:tiled -- "$name" 9 "$list" --workers "${WORKERS:-3}"
date
