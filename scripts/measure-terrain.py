#!/usr/bin/env python3
"""E042: MapLibre's terrain at each map zoom against the terrain at zoom 16.6 and against the data's ground.

Usage: python3 scripts/measure-terrain.py <samples.json> [--dem URL] [--cache DIR] [--shift 2] [--out result.json]

<samples.json> comes from `npm run terrain:samples` ([lng, lat, ground] per sample, ground = the lowest splat of a
2 m cell). The terrain is modelled as MapLibre GL JS 6.16 builds it for the demo's DEM source (raster-dem, tileSize
512, Terrarium, lowered by --shift metres): at map zoom Z the terrain tiles are DEM tiles of zoom min(maxzoom,
floor(Z) - 1) (the terrain's deltaZoom of 1, seen in the browser on 2026-11-29), read bilinearly. So every map zoom in
[Z, Z + 1) has the same terrain, and the bands are reported by integer map zoom. Zoom 16.6 (the reference of NOTES.md
2026-11-16) reads DEM zoom 15.

Prints, for each map zoom band, the percentiles of terrain(Z) - terrain(16.6) and of terrain(Z) - ground, and of
DEM(16) - shift - ground (the DEM itself against the data). Needs Pillow with WebP. DEM tiles are cached in --cache.
"""
import json
import math
import os
import sys
import time
import urllib.request

from PIL import Image

args = sys.argv[1:]


def opt(name, fallback):
    return args[args.index(name) + 1] if name in args else fallback


samples_path = args[0]
dem_url = opt("--dem", "https://stars.optgeo.org/mapterhorn-japan-bridge")
cache = opt("--cache", "data/e042/dem")
shift = float(opt("--shift", "2"))
out_path = opt("--out", None)
DEM_MAX = 16
SIZE = 512

tiles = {}


def tile(z, x, y):
    key = (z, x, y)
    if key in tiles:
        return tiles[key]
    path = os.path.join(cache, str(z), str(x), f"{y}.webp")
    if not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        req = urllib.request.Request(f"{dem_url}/{z}/{x}/{y}", headers={"User-Agent": "dorayaki-measure-terrain"})
        with urllib.request.urlopen(req) as r:
            data = r.read()
        with open(path, "wb") as f:
            f.write(data)
        time.sleep(0.05)
    im = Image.open(path).convert("RGB")
    assert im.size == (SIZE, SIZE), (key, im.size)
    tiles[key] = im.load()
    return tiles[key]


def height(px, x, y):
    r, g, b = px[x, y]
    return r * 256 + g + b / 256 - 32768


def dem(lng, lat, z):
    """Bilinear DEM height at zoom z (pixel p = fraction * 512, clamped inside the tile; MapLibre backfills the border)."""
    n = 2 ** z
    fx = (lng + 180) / 360 * n
    fy = (1 - math.log(math.tan(math.pi / 4 + math.radians(lat) / 2)) / math.pi) / 2 * n
    tx, ty = int(fx), int(fy)
    px = tile(z, tx, ty)
    x = min(SIZE - 1.0, max(0.0, (fx - tx) * SIZE - 0.5))
    y = min(SIZE - 1.0, max(0.0, (fy - ty) * SIZE - 0.5))
    x0, y0 = int(x), int(y)
    x1, y1 = min(SIZE - 1, x0 + 1), min(SIZE - 1, y0 + 1)
    u, v = x - x0, y - y0
    top = height(px, x0, y0) * (1 - u) + height(px, x1, y0) * u
    bottom = height(px, x0, y1) * (1 - u) + height(px, x1, y1) * u
    return top * (1 - v) + bottom * v


def terrain(lng, lat, map_zoom):
    return dem(lng, lat, min(DEM_MAX, math.floor(map_zoom) - 1)) - shift


def pct(values, ps=(1, 5, 25, 50, 75, 95, 99, 99.5, 99.9)):
    s = sorted(values)
    out = {}
    for p in ps:
        k = (len(s) - 1) * p / 100
        lo = math.floor(k)
        hi = min(len(s) - 1, lo + 1)
        out[f"p{p}"] = round(s[lo] + (s[hi] - s[lo]) * (k - lo), 2)
    out["min"] = round(s[0], 2)
    out["max"] = round(s[-1], 2)
    return out


doc = json.load(open(samples_path))
pts = doc["samples"]
# Land only: where the DEM at full resolution is above sea level (the sea is flat at every zoom and needs no lift).
land = [(q[0], q[1], q[2]) for q in pts if dem(q[0], q[1], DEM_MAX) > 0.5]
print(f"{samples_path}: {len(pts)} samples, {len(land)} on land (DEM z16 > 0.5 m)")
ref = [terrain(lng, lat, 16.6) for lng, lat, _ in land]
result = {"samples": len(pts), "land": len(land), "shift": shift, "bands": {}}
dem_vs_ground = [dem(lng, lat, DEM_MAX) - shift - g for lng, lat, g in land]
result["dem16_minus_ground"] = pct(dem_vs_ground)
print(f"DEM z16 - {shift:g} - ground: {result['dem16_minus_ground']}")
for z in range(8, 17):
    t = [terrain(lng, lat, z + 0.5) for lng, lat, _ in land]
    d_ref = [a - b for a, b in zip(t, ref)]
    d_ground = [a - g for a, (_, _, g) in zip(t, land)]
    band = {"dem_zoom": min(DEM_MAX, z - 1), "minus_ref": pct(d_ref), "minus_ground": pct(d_ground)}
    result["bands"][f"{z}"] = band
    print(f"map zoom {z}.x (DEM z{band['dem_zoom']}): -ref {band['minus_ref']}")
    print(f"{'':28s}-ground {band['minus_ground']}")
if pts and len(pts[0]) > 3:
    # How high the data stands above the terrain the view sees: the highest splat of a cell minus terrain(Z), every cell
    # (sea cells included: a ship or a crane over the water counts). The near-ground margin of tile selection (E039) is this.
    result["top_minus_terrain"] = {}
    for z in range(12, 18):
        above = [q[3] - terrain(q[0], q[1], z + 0.5) for q in pts]
        result["top_minus_terrain"][f"{z}"] = pct(above)
        print(f"top - terrain at map zoom {z}.x: {result['top_minus_terrain'][f'{z}']}")
if out_path:
    json.dump(result, open(out_path, "w"), indent=1)
