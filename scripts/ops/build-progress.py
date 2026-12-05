#!/usr/bin/env python3
"""
Progress and remaining time of a running build:tiled work area.

  python3 -I build-progress.py <work area>

Tile jobs run biggest first, so the count of tiles done misleads (stage 4: 45 h by count, 13 h by bytes, 18.4 h in fact, NOTES.md
2026-12-05). With enough finished 10-minute windows a fit of minutes per tile and per GB is printed too.
"""
import os, sys, time

def main():
    work = sys.argv[1]
    done = {f.split(".")[0]: os.stat(os.path.join(work, "done", f)).st_mtime for f in os.listdir(os.path.join(work, "done"))}
    size = {d.name: sum(e.stat().st_size for e in os.scandir(d.path)) / 1e9 for d in os.scandir(os.path.join(work, "shards"))}
    if not done:
        print(f"0 of {len(size)} tiles")
        return
    t0, t1 = min(done.values()), max(done.values())
    finished = sum(size.get(n, 0) for n in done)
    rest = [n for n in size if n not in done]
    rest_gb = sum(size[n] for n in rest)
    minutes = max((t1 - t0) / 60, 1e-9)
    print(f"{len(done)} of {len(size)} tiles; {finished:.0f} of {finished + rest_gb:.0f} GB ({100 * finished / (finished + rest_gb):.1f} %); "
          f"last tile {time.strftime('%F %T', time.localtime(t1))}")
    print(f"remaining by bytes {rest_gb / (finished / minutes) / 60:.1f} h, by count {len(rest) / (len(done) / minutes) / 60:.1f} h")
    windows = {}
    for n, t in done.items():
        k = int((t - t0) // 600)
        c = windows.setdefault(k, [0, 0.0]); c[0] += 1; c[1] += size.get(n, 0)
    rows = [v for k, v in sorted(windows.items()) if 0 < k < max(windows)]
    if len(rows) >= 6:
        # least squares for minutes = a * tiles + b * GB, each window 10 minutes
        saa = sum(r[0] * r[0] for r in rows); sbb = sum(r[1] * r[1] for r in rows); sab = sum(r[0] * r[1] for r in rows)
        sa = sum(r[0] * 10 for r in rows); sb = sum(r[1] * 10 for r in rows)
        det = saa * sbb - sab * sab
        if det > 0:
            a, b = (sa * sbb - sb * sab) / det, (sb * saa - sa * sab) / det
            if a >= 0 and b >= 0:
                print(f"remaining by fit {(a * len(rest) + b * rest_gb) / 60:.1f} h ({a:.4f} min a tile, {b:.3f} min a GB); then gather")

if __name__ == "__main__":
    main()
