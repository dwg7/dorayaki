#!/bin/bash
# E078: the EqualTiles build of a list of Open Nagasaki sheets (the Nagasaki build's codes file), in phases that can be stopped and run again.
#   scripts/ops/equaltiles-full.sh scatter|tiles|pyramid
# Environment: CODES (the codes file, one sheet a line; `<CODE>-<project>` is a sheet of zips-hidden/), ON_DIR (zips/ and zips-hidden/), WORK (shards,
# .done markers, outputs: on the big disk), OUT (tiles and the archive), NAME, LANES (scatter processes, default 3), SLICES (tile processes, default 3),
# DORAYAKI_COLOR_MATCH, DORAYAKI_COLOR_OFFSETS, DORAYAKI_COLOR_CODES (as for the Nagasaki build; the codes file is the same), NICE (default 19),
# DORAYAKI_MIN_Z (default -30, D34: points below it are left out).
# The scatter unzips one sheet into LAS_DIR, scatters it and removes it; a sheet with a marker in WORK/scattered is skipped. Nothing is uploaded here.
set -eu
phase=${1:?scatter, tiles or pyramid}
: "${CODES:?}" "${ON_DIR:?}" "${WORK:?}" "${OUT:?}" "${NAME:?}"
LANES=${LANES:-3}; SLICES=${SLICES:-3}; NICE=${NICE:-19}; LAS_DIR=${LAS_DIR:-$WORK/las}
export EQ_WORK="$WORK/shards" DORAYAKI_NOCOLOR=${DORAYAKI_NOCOLOR:-drop} DORAYAKI_PYRAMID_BELOW=${DORAYAKI_PYRAMID_BELOW:-13}
export DORAYAKI_MIN_Z=${DORAYAKI_MIN_Z:--30}
export NODE_OPTIONS=${NODE_OPTIONS:---max-old-space-size=3072}
mkdir -p "$WORK/scattered" "$OUT" "$LAS_DIR" "$EQ_WORK"
say() { echo "$(date '+%F %T') $*" >> "$WORK/run.log"; }
npx esbuild scripts/equaltiles-build.ts --bundle --platform=node --format=esm --outfile=demo/build/equaltiles-build.mjs --log-level=warning
run() { nice -n "$NICE" node demo/build/equaltiles-build.mjs "$@"; }
case $phase in
scatter)
  lane() {
    local k=$1 i=0 c z entry want out missing=0
    while read -r c; do
      if [ $((i % LANES)) = "$k" ] && [ ! -f "$WORK/scattered/$c" ]; then
        z="$ON_DIR/zips/$c.zip"; case "$c" in *-*) z="$ON_DIR/zips-hidden/$c.zip" ;; esac
        [ -f "$z" ] || { say "lane $k: no zip for $c"; missing=1; i=$((i + 1)); continue; }
        entry=$(unzip -Z1 "$z" | grep -i '\.las$' | head -1)
        want=$(unzip -l "$z" | awk -v e="$entry" '$4==e {print $1}')
        out="$LAS_DIR/$(basename "$entry")"
        case "$c" in *-*) out="$LAS_DIR/$c.las"; unzip -p "$z" "$entry" > "$out" ;; *) unzip -o -j -q "$z" "$entry" -d "$LAS_DIR" ;; esac
        [ "$(stat -f %z "$out")" = "$want" ] || { say "size mismatch after unzip: $c"; rm -f -- "$out"; return 1; }
        EQ_PHASE=scatter run "$out" 1 "$OUT" "$NAME" 5 >> "$WORK/scatter.log" 2>&1 || { say "scatter failed: $c"; rm -f -- "$out"; return 1; }
        rm -f -- "$out"
        touch "$WORK/scattered/$c"; say "lane $k scattered $i $c"
      fi
      i=$((i + 1))
    done < "$CODES"
    return $missing
  }
  say "start (scatter)"; pids=()
  for k in $(seq 0 $((LANES - 1))); do lane "$k" & pids+=($!); done
  rc=0; for p in "${pids[@]}"; do wait "$p" || rc=1; done
  say "end (scatter) rc=$rc"; exit $rc ;;
tiles)
  left=0
  while read -r c; do [ -z "$c" ] || [ -f "$WORK/scattered/$c" ] || left=$((left + 1)); done < "$CODES"
  [ "$left" = 0 ] || { say "tiles: $left sheets of $CODES are not scattered"; echo "$left sheets are not scattered: run scatter first" >&2; exit 1; }
  say "start (tiles)"; pids=()
  for k in $(seq 0 $((SLICES - 1))); do EQ_PHASE=tiles EQ_SLICE=$k/$SLICES run - 1 "$OUT" "$NAME" 5 >> "$WORK/tiles-$k.log" 2>&1 & pids+=($!); done
  rc=0; for p in "${pids[@]}"; do wait "$p" || rc=1; done
  say "end (tiles) rc=$rc"; exit $rc ;;
pyramid)
  say "start (pyramid)"
  EQ_PHASE=pyramid run - 1 "$OUT" "$NAME" 5 > "$WORK/pyramid.out" 2> "$WORK/pyramid.err" || { say "failed (pyramid)"; exit 1; }
  say "end (pyramid)" ;;
*) echo "scatter, tiles or pyramid" >&2; exit 2 ;;
esac
