#!/usr/bin/env python3
"""A ground model as Terrarium tiles for the demo's terrain (E048).

Usage: python3 scripts/ground-dem.py <ground.tif> <out dir> [--zooms 8-16] [--outside 0]

<ground.tif> is a float32 height raster in EPSG:3857 (metres; nodata where unknown), for example a point cloud's ground class rasterized by
PDAL and filled by gdal_fillnodata (documents/world.md, Hong Kong). Writes <out dir>/{z}/{x}/{y}.png, 512 px Terrarium PNG tiles
(height + 32768 = R * 256 + G + B / 256) for every tile of those zooms that touches the raster, read bilinearly; pixels outside the
raster or at nodata get `--outside` metres (0: sea level). Needs GDAL's Python bindings with numpy (Homebrew's gdal has them).
"""
import math
import os
import sys

import numpy as np
from osgeo import gdal

gdal.UseExceptions()
HALF = 20037508.342789244
SIZE = 512


def main() -> None:
    args = sys.argv[1:]
    if len(args) < 2:
        sys.exit(__doc__)
    src, out = args[0], args[1]
    zooms, outside = (8, 16), 0.0
    if "--zooms" in args:
        a, b = args[args.index("--zooms") + 1].split("-")
        zooms = (int(a), int(b))
    if "--outside" in args:
        outside = float(args[args.index("--outside") + 1])
    ds = gdal.Open(src)
    gt = ds.GetGeoTransform()
    w, h = ds.RasterXSize, ds.RasterYSize
    minx, maxy = gt[0], gt[3]
    maxx, miny = minx + gt[1] * w, maxy + gt[5] * h
    count = 0
    for z in range(zooms[0], zooms[1] + 1):
        n = 2 ** z
        span = 2 * HALF / n
        x0, x1 = int((minx + HALF) // span), int((maxx + HALF) // span)
        y0, y1 = int((HALF - maxy) // span), int((HALF - miny) // span)
        for x in range(x0, x1 + 1):
            for y in range(y0, y1 + 1):
                bounds = (-HALF + x * span, HALF - (y + 1) * span, -HALF + (x + 1) * span, HALF - y * span)
                mem = gdal.Warp("", ds, format="MEM", outputBounds=bounds, width=SIZE, height=SIZE, resampleAlg="bilinear",
                                dstSRS="EPSG:3857", srcNodata=-9999, dstNodata=np.nan, outputType=gdal.GDT_Float32)
                a = mem.GetRasterBand(1).ReadAsArray().astype(np.float64)
                a[~np.isfinite(a)] = outside
                v = a + 32768.0
                r = np.floor(v / 256)
                g = np.floor(v - r * 256)
                b = np.floor((v - r * 256 - g) * 256)
                rgb = gdal.GetDriverByName("MEM").Create("", SIZE, SIZE, 3, gdal.GDT_Byte)
                for i, band in enumerate((r, g, b)):
                    rgb.GetRasterBand(i + 1).WriteArray(np.clip(band, 0, 255).astype(np.uint8))
                path = os.path.join(out, str(z), str(x), f"{y}.png")
                os.makedirs(os.path.dirname(path), exist_ok=True)
                gdal.GetDriverByName("PNG").CreateCopy(path, rgb)
                count += 1
    print(f"{count} tiles, zooms {zooms[0]}-{zooms[1]}, raster {w} x {h} px")


if __name__ == "__main__":
    main()
