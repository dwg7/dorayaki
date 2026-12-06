# CEDD 2020 LiDAR of one 1:1000 sheet -> LAS 1.2 PDRF 3 in UTM 50N: HK 1980 Grid reprojected, heights lowered 1.23 m (Hong Kong
# Principal Datum to about mean sea level), colors by class (placeholders, the LAS has none). Needs PDAL (PDAL=<path>).
#   python3 -I convert.py <source LAS (all classes)> <out.las>
import json, os, subprocess, sys
src, out = map(os.path.abspath, sys.argv[1:3])
# 16-bit RGB by class: 1 unclassified, 2 ground, 3 to 5 vegetation (low to high), 6 building
COLORS = {1: (38400, 38400, 38400), 2: (43520, 38400, 30720), 3: (30720, 40960, 23040), 4: (20480, 35840, 17920), 5: (12800, 28160, 12800), 6: (51200, 51200, 53760)}
assign = ["Z = Z - 1.23"] + [f"{band} = {v} WHERE Classification == {c}" for c, rgb in COLORS.items() for band, v in zip(("Red", "Green", "Blue"), rgb)]
pipeline = [{"type": "readers.las", "filename": src, "override_srs": "EPSG:2326"},
    {"type": "filters.reprojection", "out_srs": "EPSG:32650"},
    {"type": "filters.assign", "value": assign},
    {"type": "writers.las", "filename": out, "minor_version": 2, "dataformat_id": 3,
     "scale_x": 0.001, "scale_y": 0.001, "scale_z": 0.001, "offset_x": "auto", "offset_y": "auto", "offset_z": "auto"}]
r = subprocess.run([os.environ.get("PDAL", "pdal"), "pipeline", "--stdin"], input=json.dumps({"pipeline": pipeline}).encode(), capture_output=True)
if r.returncode:
    sys.exit(r.stderr.decode())
