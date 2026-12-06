# One swissSURFACE3D sheet (LAS 1.2 format 1, LV95 + LN02, no color) colored from SWISSIMAGE -> LAS 1.2 PDRF 3 in UTM 32N, and the
# ground class as a 1 m raster in EPSG:3857 for the terrain (E062). Needs PDAL (PDAL=<path>).
#   python3 -I convert.py <source.las> <orthophoto.tif> <out.las> <out ground.tif>
import json, os, subprocess, sys
src, ortho, out, ground = map(os.path.abspath, sys.argv[1:5])
read = {"type": "readers.las", "filename": src, "override_srs": "EPSG:2056"}
def run(stages):
    r = subprocess.run([os.environ.get("PDAL", "pdal"), "pipeline", "--stdin"], input=json.dumps({"pipeline": stages}).encode(), capture_output=True)
    if r.returncode:
        sys.exit(r.stderr.decode())
run([read, {"type": "filters.colorization", "raster": ortho, "dimensions": "Red:1:256.0, Green:2:256.0, Blue:3:256.0"},
     {"type": "filters.reprojection", "out_srs": "EPSG:25832"},
     {"type": "writers.las", "filename": out, "minor_version": 2, "dataformat_id": 3,
      "scale_x": 0.001, "scale_y": 0.001, "scale_z": 0.001, "offset_x": "auto", "offset_y": "auto", "offset_z": "auto"}])
run([read, {"type": "filters.range", "limits": "Classification[2:2]"}, {"type": "filters.reprojection", "out_srs": "EPSG:3857"},
     {"type": "writers.gdal", "filename": ground, "resolution": 1.0, "radius": 1.0, "output_type": "mean", "data_type": "float32", "nodata": -9999}])
