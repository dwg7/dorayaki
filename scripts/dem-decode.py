#!/usr/bin/env python3
"""Decode one Terrarium DEM tile (WebP or PNG) to raw heights for Node (scripts/dem-terrain.ts, E044).

Usage: python3 scripts/dem-decode.py <tile file>

Writes width * height little-endian float32 heights (metres, R * 256 + G + B / 256 - 32768), row by row from the north-west, to
stdout, after a header of two little-endian uint32 (width, height). Needs Pillow with WebP. Reads the file as data only.
"""
import struct
import sys

from PIL import Image

im = Image.open(sys.argv[1]).convert("RGB")
w, h = im.size
out = bytearray(struct.pack("<II", w, h))
heights = [r * 256 + g + b / 256 - 32768 for r, g, b in im.getdata()]
out += struct.pack(f"<{w * h}f", *heights)
sys.stdout.buffer.write(out)
