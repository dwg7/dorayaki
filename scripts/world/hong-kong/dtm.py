# CEDD's 0.5 m DTM of a sheet -> a 1 m raster in EPSG:3857, lowered 1.23 m like the points, nodata (-9999) over the sea.
#   python3 dtm.py <source DTM.tif> <out.tif>      (a Python with GDAL's bindings and numpy)
import sys
import numpy as np
from osgeo import gdal
gdal.UseExceptions()
src, out = sys.argv[1:3]
m = gdal.Warp("", src, format="MEM", srcSRS="EPSG:2326", dstSRS="EPSG:3857", xRes=1, yRes=1, targetAlignedPixels=True,
              resampleAlg="bilinear", srcNodata=-9999, dstNodata=-9999, outputType=gdal.GDT_Float32)
d = gdal.GetDriverByName("GTiff").CreateCopy(out, m)
a = d.GetRasterBand(1).ReadAsArray()
a[a != -9999] -= 1.23
d.GetRasterBand(1).WriteArray(a)
d = None
