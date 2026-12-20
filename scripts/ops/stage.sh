#!/bin/bash
# One stage of a growing Open Nagasaki tileset (documents/operations.md). Run from the root of a checkout that stays on one commit while
# a phase runs. Each phase can be run again after a stop or a reboot. Nothing is uploaded.
#
#   scripts/ops/stage.sh <config> table|scatter|colors|build
#
# <config> is a shell file kept with the stage's data (not in the repository) that sets:
#   STAGE_DIR   logs, codes, tables (LAS and run reports go under it)
#   ON_DIR      the download directory (index.json, zips/, fetch.pid)
#   NAME        the work area (data/tiled-work/$NAME), also the tileset's name
#   PREV        the previous stage's work area, cloned as a start
#   CODES       the sheet codes, one a line; the previous stage's codes first, new ones only appended
#   TABLE_FROM  the previous color-match table;  PROJECTS  projects to add to it (comma separated; empty: none)
#   E051_DIR    where the color-offset statistics and tables of this stage go
#   LANES, WORKERS (default 3), MIN_FREE_GB (default 300, the check before scatter and build)
set -euo pipefail
[ $# -eq 2 ] || { sed -n 2,16p "$0"; exit 2; }
set -a; . "$1"; set +a; phase=$2   # exported, so that the config's DORAYAKI_* rules reach the builder
: "${STAGE_DIR:?}" "${ON_DIR:?}" "${NAME:?}" "${PREV:?}" "${CODES:?}" "${TABLE_FROM:?}" "${E051_DIR:?}"
LANES=${LANES:-3}; WORKERS=${WORKERS:-3}; MIN_FREE_GB=${MIN_FREE_GB:-300}; PROJECTS=${PROJECTS:-}
W=data/tiled-work/$NAME; TABLE=$STAGE_DIR/color-match-$NAME.json; LOG=$STAGE_DIR/$NAME.log
mkdir -p "$STAGE_DIR" "$STAGE_DIR/las" "$E051_DIR"
log() { echo "$(date '+%F %T') [$phase] $*" | tee -a "$LOG"; }
lock=$STAGE_DIR/$NAME.running
if [ -f "$lock" ] && ps -p "$(cat "$lock")" >/dev/null 2>&1; then echo "a phase of $NAME is running (pid $(cat "$lock"))"; exit 1; fi
echo $$ > "$lock"; trap 'rm -f "$lock"' EXIT
free_check() { f=$(df -k "$STAGE_DIR" | tail -1 | awk '{print int($4/1048576)}'); [ "$f" -ge "$MIN_FREE_GB" ] || { log "only $f GB free, wanted $MIN_FREE_GB"; exit 1; }; log "$f GB free"; }
produce() {
  INCREMENTAL=1 LANES=$LANES WORKERS=$WORKERS ON_DIR=$STAGE_DIR/on LAS_DIR=$STAGE_DIR/las REMOVE_LAS=1 DORAYAKI_COLOR_MATCH=$TABLE \
    caffeinate -i -s npm run -s produce:opennagasaki -- "$NAME" "$CODES" >> "$LOG" 2>&1
}
log "start ($(git rev-parse --short HEAD))"
case "$phase" in
  table)
    if [ -n "$PROJECTS" ]; then npm run -s color:stats -- "$ON_DIR/index.json" "$ON_DIR/zips" "$TABLE" --extend "$TABLE_FROM" --projects "$PROJECTS" >> "$LOG" 2>&1
    else cp "$TABLE_FROM" "$TABLE"; fi
    ;;
  scatter)
    [ -f "$TABLE" ] || { log "no $TABLE: run table first"; exit 1; }
    # produce:opennagasaki finds zips under its ON_DIR; the stage keeps its own reports beside links to the downloads
    mkdir -p "$STAGE_DIR/on/runs"; for f in zips zips-hidden fetch.pid order.txt; do [ -e "$STAGE_DIR/on/$f" ] || ln -s "$ON_DIR/$f" "$STAGE_DIR/on/$f"; done
    free_check
    if [ ! -f "$W/.cloned" ]; then
      mkdir -p "$W"; cp -cR "data/tiled-work/$PREV/shards" "$W/"; cp -c "data/tiled-work/$PREV"/scatter-*.json "$W/"; touch "$W/.cloned"
      log "cloned $PREV"
    fi
    SCATTER_ONLY=1 produce
    ;;
  colors)
    export E051_DIR E051_SHARDS="$PWD/$W/shards" E051_CODES="$CODES" E051_INDEX="$ON_DIR/index.json"
    S=$PWD/scripts/color-seams
    for step in p0 p1 "export" measure gamut; do
      log "$step"
      if [ "$step" = "export" ]; then python3 "$S/export.py" 0.5; else python3 "$S/$step.py"; fi > "$E051_DIR/$step.log" 2>&1 || { log "$step failed: $E051_DIR/$step.log"; exit 1; }
    done
    ;;
  build)
    [ -f "$E051_DIR/color-offsets.json" ] || { log "no color offsets: run colors first"; exit 1; }
    free_check
    DORAYAKI_COLOR_OFFSETS="$E051_DIR/color-offsets.json" produce
    ;;
  *) echo "unknown phase $phase"; exit 2 ;;
esac
log "end"
