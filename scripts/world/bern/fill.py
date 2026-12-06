# Fill the holes of a ground raster (under buildings, water) from their rims, as gdal_fillnodata -md 300 -si 2 does.
#   python3 fill.py <ground.tif> <out.tif>      (a Python with GDAL's bindings)
import sys
from osgeo import gdal
gdal.UseExceptions()
src, out = sys.argv[1:3]
d = gdal.GetDriverByName("GTiff").CreateCopy(out, gdal.Open(src))
b = d.GetRasterBand(1)
gdal.FillNodata(b, None, 300, 2)
d = None
