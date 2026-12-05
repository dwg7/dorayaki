#!/bin/bash
# Start, stop and watch the Open Nagasaki downloader (fetch.py).  ON_DIR=<dir> downloader.sh start|stop|status
# ON_DIR holds index.json, order.txt (or ORDER=<file>) and zips/. `start` copies the scripts to ON_DIR/bin, so the running processes do
# not depend on a checkout that may be switched or removed, then starts the downloader and a watcher that starts it again if it dies
# (not after a reboot: run `start` again then).
set -eu
: "${ON_DIR:?set ON_DIR to the download directory}"
cmd=${1:-status}
here=$(cd "$(dirname "$0")" && pwd)
ORDER=${ORDER:-$ON_DIR/order.txt}
PAUSE=${PAUSE:-15}
MIN_FREE_GB=${MIN_FREE_GB:-30}
alive() { [ -f "$1" ] && ps -p "$(cat "$1")" >/dev/null 2>&1; }
run_fetch() {
  cd "$ON_DIR"
  nohup caffeinate -i -s python3 -I "$ON_DIR/bin/fetch.py" "$ON_DIR/index.json" "$ON_DIR/zips" --order "$ORDER" --pause "$PAUSE" --min-free-gb "$MIN_FREE_GB" ${FETCH_ARGS:-} >> "$ON_DIR/fetch.out" 2>&1 &
  echo $! > "$ON_DIR/fetch.pid"
}
case "$cmd" in
  start)
    if alive "$ON_DIR/fetch.pid" || alive "$ON_DIR/watch.pid"; then echo "already running (downloader or watcher); stop first"; exit 1; fi
    mkdir -p "$ON_DIR/bin"
    for f in fetch.py health.py downloader.sh; do [ "$here" = "$ON_DIR/bin" ] || cp "$here/$f" "$ON_DIR/bin/$f"; done
    run_fetch
    ORDER="$ORDER" PAUSE="$PAUSE" MIN_FREE_GB="$MIN_FREE_GB" nohup bash "$ON_DIR/bin/downloader.sh" watch >> "$ON_DIR/watch-downloader.log" 2>&1 &
    echo $! > "$ON_DIR/watch.pid"
    echo "downloader pid $(cat "$ON_DIR/fetch.pid"), watcher pid $(cat "$ON_DIR/watch.pid")"
    ;;
  watch)
    while true; do
      sleep 600
      if tail -1 "$ON_DIR/fetch.out" | grep -q " end: "; then echo "$(date '+%F %T') downloader finished; watcher ends"; exit 0; fi
      if ! alive "$ON_DIR/fetch.pid"; then run_fetch; echo "$(date '+%F %T') downloader was not running; started (pid $(cat "$ON_DIR/fetch.pid"))"; fi
      python3 -I "$ON_DIR/bin/health.py" "$ON_DIR/zips" >/dev/null || echo "$(date '+%F %T') $(python3 -I "$ON_DIR/bin/health.py" "$ON_DIR/zips" | head -1)"
    done
    ;;
  stop)
    # the watcher first, or it starts the downloader again
    if alive "$ON_DIR/watch.pid"; then
      w=$(cat "$ON_DIR/watch.pid"); kids=$(pgrep -P "$w" || true)
      kill "$w" 2>/dev/null || true
      for c in $kids; do kill "$c" 2>/dev/null || true; done
    fi
    if alive "$ON_DIR/fetch.pid"; then
      p=$(cat "$ON_DIR/fetch.pid")
      for c in $(pgrep -P "$p" || true); do pkill -P "$c" 2>/dev/null || true; kill "$c" 2>/dev/null || true; done
      kill "$p" 2>/dev/null || true
    fi
    sleep 2
    if pgrep -fl "fetch.py $ON_DIR/index" ; then echo "still running: see above"; exit 1; fi
    echo stopped
    ;;
  status)
    alive "$ON_DIR/fetch.pid" && echo "downloader running (pid $(cat "$ON_DIR/fetch.pid"))" || echo "downloader NOT running"
    alive "$ON_DIR/watch.pid" && echo "watcher running (pid $(cat "$ON_DIR/watch.pid"))" || echo "watcher not running"
    python3 -I "$here/health.py" "$ON_DIR/zips"
    ;;
  *) echo "usage: ON_DIR=<dir> downloader.sh start|stop|status"; exit 2 ;;
esac
