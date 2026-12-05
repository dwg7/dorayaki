#!/usr/bin/env python3
"""
Health of the downloader, judged by the last successful download, never by a live process.

  python3 -I health.py <zips dir> [--max-hours 3]

Prints one summary line (to quote in reports) and the last log lines; exit 1 when the downloader has not finished and nothing has been
downloaded for more than --max-hours.
"""
import json, os, sys, time

def main():
    args = sys.argv[1:]
    max_hours = 3.0
    if "--max-hours" in args:
        i = args.index("--max-hours"); max_hours = float(args[i + 1]); del args[i:i + 2]
    dest = args[0]
    last_ok = None
    lines = []
    with open(os.path.join(dest, "fetch.log")) as f:
        for line in f:
            lines.append(line.rstrip("\n"))
            if line[20:23] == "ok ":
                last_ok = line.rstrip("\n")
    try:
        st = json.load(open(os.path.join(dest, "status.json")))
    except (OSError, ValueError):
        st = {}
    age = (time.time() - time.mktime(time.strptime(last_ok[:19], "%Y-%m-%d %H:%M:%S"))) / 3600 if last_ok else None
    finished = bool(lines) and " end: " in lines[-1]
    stale = not finished and (age is None or age > max_hours)
    when = f"{last_ok[:19]} ({last_ok.split()[4]}, {age:.1f} h ago)" if last_ok else "never"
    held = f", holding since {st['holding_since']}" if st.get("state") == "holding" else ""
    print(f"{'STALE' if stale else 'ok'}: last successful download {when}; {st.get('done', '?')} of {st.get('total', '?')}, "
          f"skipped in this run {st.get('failed', '?')}, state {st.get('state', 'unknown')}{held}")
    for line in lines[-3:]:
        print("  " + line[:220])
    sys.exit(1 if stale else 0)

if __name__ == "__main__":
    main()
