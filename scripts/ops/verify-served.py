#!/usr/bin/env python3
"""
Compare what a tile server answers with the local tiles of the build.

  python3 -I verify-served.py <tileset url> <local tile dir> --version <v> [--per-zoom 1] [--seed 1]

<tileset url> answers the TileJSON; tiles are at <tileset url>/{z}/{x}/{y}. Takes --per-zoom random tiles of every zoom, one request
at a time. Exit 1 on any difference.
"""
import gzip, json, os, random, sys, urllib.request

def get(url):
    r = urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "tile-check", "Accept-Encoding": "identity"}), timeout=60)
    body = r.read()
    return gzip.decompress(body) if r.headers.get("Content-Encoding") == "gzip" else body

def main():
    args = sys.argv[1:]
    def opt(name, default):
        if name in args:
            i = args.index(name); v = args[i + 1]; del args[i:i + 2]; return v
        return default
    version = opt("--version", "")
    per = int(opt("--per-zoom", "1"))
    rng = random.Random(int(opt("--seed", "1")))
    base, local = args
    q = f"?v={version}" if version else ""
    served = json.loads(get(base + q))
    built = json.load(open(os.path.join(local, "tilejson.json")))
    bad = 0
    for key in ("minzoom", "maxzoom"):
        if served.get(key) != built.get(key):
            print(f"TileJSON {key}: served {served.get(key)}, built {built.get(key)}"); bad += 1
    if any(abs(a - b) > 1e-5 for a, b in zip(served["bounds"], built["bounds"])):
        print(f"TileJSON bounds: served {served['bounds']}, built {built['bounds']}"); bad += 1
    checked = 0
    for z in range(built["minzoom"], built["maxzoom"] + 1):
        xs = os.listdir(os.path.join(local, str(z)))
        for _ in range(per):
            x = rng.choice(sorted(xs))
            y = rng.choice(sorted(os.listdir(os.path.join(local, str(z), x)))).split(".")[0]
            want = open(os.path.join(local, str(z), x, y + ".mlt"), "rb").read()
            got = get(f"{base}/{z}/{x}/{y}{q}")
            checked += 1
            if got != want:
                print(f"DIFFERENT {z}/{x}/{y}: served {len(got)} B, built {len(want)} B"); bad += 1
    print(f"{checked} tiles and the TileJSON checked, {bad} differences")
    sys.exit(1 if bad else 0)

if __name__ == "__main__":
    main()
