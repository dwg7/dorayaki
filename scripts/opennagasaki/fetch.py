#!/usr/bin/env python3
"""
Gentle, resumable downloader for Open Nagasaki LAS zips (CC BY 4.0), one file at a time.

  python3 -I fetch.py <index.json> <dest dir> [--order <file of codes>] [--first <code-prefix>,...] [--pause 60] [--min-free-gb 30]

<index.json> is the download page's own sheet list (data_info.php response: {"result": {"01JE3513": {"path": "data/<date>/<municipality>/<file>.las", "size": ...}}}),
saved by hand from the browser. The zip of a sheet is <base><date>/<municipality>/<file>.las.zip.

Rules (the site states no rate limit; these are deliberately polite):
- one download at a time (a lock beside the index), `--pause` seconds (default 60) between files;
- when the origin cannot be reached (name not resolved, no connection, HTTP 429 or 5xx) nothing is given up: the downloader holds on
  the same file, asking again after 5, 10, 20, 40, then every 60 minutes. Announced maintenance and outages end this way by themselves;
- a failure of one file while the origin answers (another HTTP error, a corrupt zip) is tried 6 times, then the file is skipped;
- a file already present is skipped (so a restart takes up skipped files again), a partial `.part` is resumed (curl -C -);
  every finished file passes `unzip -tq`;
- it stops when the destination has less than `--min-free-gb` free (default 30);
- progress goes to <dest>/fetch.log and <dest>/status.json (state, last successful download: health.py reads it); it can be killed and
  started again at any time.

--base and --waits exist for tests.
"""
import fcntl, json, os, shutil, socket, subprocess, sys, time, urllib.parse

BASE = "https://opennagasaki.nerc.or.jp/storage/"
WAITS = [300, 600, 1200, 2400, 3600]
TRIES = 6
# curl: 5, 6 name not resolved; 7 no connection; 18 partial transfer; 28 timeout; 35 TLS; 52 empty reply; 55, 56 send or receive failed; 92 HTTP/2 stream
NETWORK = {5, 6, 7, 18, 28, 35, 52, 55, 56, 92}

def stamp():
    return time.strftime("%Y-%m-%d %H:%M:%S")

def log(dest, msg):
    line = stamp() + " " + msg
    print(line, flush=True)
    with open(os.path.join(dest, "fetch.log"), "a") as f:
        f.write(line + "\n")

def reachable(url):
    """One TCP connection to the origin: no request is sent."""
    u = urllib.parse.urlsplit(url)
    try:
        socket.create_connection((u.hostname, u.port or (443 if u.scheme == "https" else 80)), timeout=30).close()
        return True
    except OSError:
        return False

def classify(returncode, stderr, url):
    """'hold' (the origin's or the network's trouble) or 'file' (this file's)."""
    if returncode == 22:
        code = next((w for w in stderr.replace(",", " ").split() if w.isdigit() and len(w) == 3), "")
        return "hold" if code == "429" or code.startswith("5") else "file"
    if returncode in NETWORK:
        # A transfer that breaks off on a reachable origin counts against the file, or a file the server always cuts would block all the others.
        return "file" if returncode in (18, 28, 56, 92) and reachable(url) else "hold"
    return "file"

def main():
    args = sys.argv[1:]
    def opt(name, default):
        if name in args:
            i = args.index(name); v = args[i + 1]; del args[i:i + 2]; return v
        return default
    first = [p for p in opt("--first", "").split(",") if p]
    order_file = opt("--order", "")
    order = {c.strip().upper(): i for i, c in enumerate(open(order_file).read().split()) if c.strip()} if order_file else {}
    pause = float(opt("--pause", "60"))
    min_free = float(opt("--min-free-gb", "30"))
    base = opt("--base", BASE)
    waits = [float(w) for w in opt("--waits", ",".join(map(str, WAITS))).split(",")]
    index_path, dest = args
    os.makedirs(dest, exist_ok=True)
    lock = open(os.path.join(os.path.dirname(os.path.abspath(index_path)), "fetch.lock"), "w")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        sys.exit("another downloader holds fetch.lock: one download at a time")
    raw = json.load(open(index_path))
    entries = raw.get("result", raw)
    sheets = []
    for code, e in entries.items():
        path = e.get("path", "")
        # Iki City's entries name no file: the path ends with the sheet code, and the zip is at path + ".zip" like the others.
        if not path.startswith("data/") or not (path.lower().endswith(".las") or path.endswith("/" + code)):
            continue
        sheets.append((code, base + path[len("data/"):] + ".zip", int(e.get("size") or 0)))
    def rank(s):
        # Codes listed in --order come first, in that order; then the --first prefixes; then the rest by code.
        if s[0].upper() in order:
            return (-1, order[s[0].upper()], "")
        for i, p in enumerate(first):
            if s[0].upper().startswith(p.upper()):
                return (i, 0, s[0])
        return (len(first), 0, s[0])
    sheets.sort(key=rank)
    log(dest, f"{len(sheets)} sheets in the index, {sum(s[2] for s in sheets)/1e9:.1f} GB of LAS; first: {first}")
    done = sum(1 for s in sheets if os.path.exists(os.path.join(dest, s[0] + ".zip")))
    failed = 0
    status_path = os.path.join(dest, "status.json")
    try:
        last_ok = json.load(open(status_path)).get("last_ok")
    except (OSError, ValueError):
        last_ok = None
    def status(state, code, **more):
        with open(status_path + ".tmp", "w") as f:
            json.dump({"state": state, "done": done, "failed": failed, "total": len(sheets), "last": code, "last_ok": last_ok, "time": stamp(), **more}, f)
        os.replace(status_path + ".tmp", status_path)
    for n, (code, url, las_size) in enumerate(sheets, 1):
        final = os.path.join(dest, code + ".zip")
        part = final + ".part"
        if os.path.exists(final):
            continue
        tries = holds = 0
        held_since = None
        while True:
            free = shutil.disk_usage(dest).free / 1e9
            if free < min_free:
                log(dest, f"stop: {free:.1f} GB free < {min_free} GB")
                status("stopped: disk", code)
                log(dest, f"end: {done} present, {failed} skipped, of {len(sheets)}")
                return
            status("holding" if held_since else "downloading", code, **({"holding_since": held_since} if held_since else {}))
            t0 = time.time()
            r = subprocess.run(["curl", "-sS", "--fail", "-C", "-", "--retry", "0", "--connect-timeout", "30",
                                "--max-time", "7200", "-o", part, url], capture_output=True, text=True)
            if r.returncode == 0 and subprocess.run(["unzip", "-tq", part], capture_output=True).returncode == 0:
                os.rename(part, final)
                done += 1
                last_ok = stamp()
                log(dest, f"ok {n}/{len(sheets)} {code} {os.path.getsize(final)} B in {time.time()-t0:.0f} s")
                status("downloading", code)
                break
            if r.returncode == 0 and os.path.exists(part):
                os.remove(part)  # complete but corrupt: start over
            error = f"curl={r.returncode} {r.stderr.strip()[:200]}"
            if classify(r.returncode, r.stderr, url) == "hold":
                wait = waits[min(holds, len(waits) - 1)]
                holds += 1
                held_since = held_since or stamp()
                log(dest, f"hold {code} (origin not usable since {held_since}) {error}; waiting {wait:g} s")
                status("holding", code, holding_since=held_since)
            else:
                tries += 1
                held_since = None
                if tries >= TRIES:
                    failed += 1
                    log(dest, f"skip {code} after {TRIES} tries: {error}")
                    status("downloading", code)
                    break
                wait = waits[min(tries - 1, len(waits) - 1)]
                log(dest, f"fail {code} try {tries} {error}; waiting {wait:g} s")
                status("waiting", code)
            time.sleep(wait)
        time.sleep(pause)
    status("finished", "")
    log(dest, f"end: {done} present, {failed} skipped, of {len(sheets)}")

if __name__ == "__main__":
    main()
