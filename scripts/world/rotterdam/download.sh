#!/bin/sh
# GeoTiles AHN5 37HN1, 25 sub-tiles, one at a time, resumable; a file is done when its size equals Content-Length (documents/world.md).
#   sh scripts/world/rotterdam/download.sh <data dir>      (LAZ in <data dir>/laz, about 6 GB)
mkdir -p "${1:?data dir}/laz" && cd "$1/laz" || exit 1
fail=0
for i in 01 02 03 04 05 06 07 08 09 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25; do
  f=37HN1_$i.LAZ; u=https://geotiles.citg.tudelft.nl/AHN5_T/$f; ok=0
  for t in 1 2 3 4 5 6; do
    n=$(curl -sI -m 60 $u | awk 'tolower($1)=="content-length:"{print $2}' | tr -d '\r')
    if [ -n "$n" ] && [ "$(stat -f %z $f 2>/dev/null)" = "$n" ]; then ok=1; break; fi
    curl -sf -C - --speed-limit 1000 --speed-time 120 -o $f $u
    [ -n "$n" ] && [ "$(stat -f %z $f 2>/dev/null)" = "$n" ] && { ok=1; break; }
    sleep 30
  done
  [ $ok = 1 ] && echo "$(date '+%F %T') $f ok $n" || { echo "$(date '+%F %T') $f FAILED"; fail=1; }
done
echo "done fail=$fail"
exit $fail
