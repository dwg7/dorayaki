#!/usr/bin/env python3
"""
A copy of a PMTiles v3 archive whose metadata is cut to what src/tileset-metadata.ts writes: the per-tile list and the build
machine's file paths go. Tiles and directories are copied byte for byte (checked). The source is only read.

  python3 -I slim-metadata.py <in.pmtiles> <out.pmtiles>
"""
import gzip, hashlib, json, os, struct, sys

CHUNK = 8 << 20

def slim(meta):
    d = meta.get("dorayaki")
    if not isinstance(d, dict) or "stats" not in d:
        return meta
    s = d["stats"]
    summary = {k: d[k] for k in ("verticalDatum", "centre", "maxzoom") if k in d}
    summary.update(points=s["points"], tileCount=s["tiles"], maxzoomTiles=s["maxzoomTiles"], tileBytes=s["tileBytes"], perZoom=s["perZoom"])
    return {**meta, "dorayaki": summary}

def copy(src, offset, length, dst=None):
    """Copies a section (or only reads it) and returns its SHA-256."""
    h = hashlib.sha256()
    src.seek(offset)
    left = length
    while left:
        b = src.read(min(CHUNK, left))
        if not b:
            sys.exit("short read")
        h.update(b)
        if dst:
            dst.write(b)
        left -= len(b)
    return h.hexdigest()

def sections(header):
    return dict(zip(("root", "meta", "leaf", "data"), (struct.unpack_from("<QQ", header, at) for at in (8, 24, 40, 56))))

def main():
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    source, out = sys.argv[1:3]
    if os.path.exists(out):
        sys.exit(f"{out} exists")
    with open(source, "rb") as f:
        header = bytearray(f.read(127))
        if header[:7] != b"PMTiles" or header[7] != 3 or header[97] not in (1, 2):
            sys.exit("not a PMTiles v3 archive with plain or gzip internals")
        s = sections(header)
        f.seek(s["meta"][0])
        raw = f.read(s["meta"][1])
        text = gzip.decompress(raw) if header[97] == 2 else raw
        new = json.dumps(slim(json.loads(text)), ensure_ascii=False, separators=(",", ":")).encode()
        packed = gzip.compress(new, mtime=0) if header[97] == 2 else new
        lengths = {"root": s["root"][1], "meta": len(packed), "leaf": s["leaf"][1], "data": s["data"][1]}
        at = 127
        offsets = {}
        for name in ("root", "meta", "leaf", "data"):
            offsets[name] = at
            at += lengths[name]
        for name, where in zip(("root", "meta", "leaf", "data"), (8, 24, 40, 56)):
            struct.pack_into("<QQ", header, where, offsets[name], lengths[name])
        digests = {}
        with open(out + ".tmp", "wb") as w:
            w.write(header)
            digests["root"] = copy(f, *s["root"], dst=w)
            w.write(packed)
            digests["leaf"] = copy(f, *s["leaf"], dst=w)
            digests["data"] = copy(f, *s["data"], dst=w)
    with open(out + ".tmp", "rb") as w:
        t = sections(w.read(127))
        for name in ("root", "leaf", "data"):
            if copy(w, *t[name]) != digests[name]:
                sys.exit(f"{name} differs after writing")
    os.replace(out + ".tmp", out)
    print(f"metadata {len(text)} -> {len(new)} B ({s['meta'][1]} -> {len(packed)} B stored); "
          f"archive {os.path.getsize(source)} -> {os.path.getsize(out)} B; root, leaf directories and tile data identical")
    print(f"tile data SHA-256 {digests['data']}")

if __name__ == "__main__":
    main()
