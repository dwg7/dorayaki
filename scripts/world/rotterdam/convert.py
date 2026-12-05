# AHN5 37HN1 sub-tiles -> LAS 1.2 PDRF 3 in UTM 31N, each cropped to its nominal 1000 x 1250 m cell, RGB x 256.
#   python3 -I convert.py <data dir>      (laz/ -> las/; needs PDAL, set PDAL=<path> if it is not on PATH)
import json, math, os, subprocess, sys
D = os.path.abspath(sys.argv[1])
PDAL = os.environ.get("PDAL", "pdal")
os.makedirs(f"{D}/las", exist_ok=True)
cells = {}
for i in range(1, 26):
    f = f"{D}/laz/37HN1_{i:02d}.LAZ"
    b = json.loads(subprocess.check_output([PDAL, "info", "--summary", f]))["summary"]["bounds"]
    x = math.floor((b["minx"] + b["maxx"]) / 2 / 1000) * 1000
    y = math.floor((b["miny"] + b["maxy"]) / 2 / 1250) * 1250
    assert (x, y) not in cells.values(), (f, x, y)
    cells[f] = (x, y)
for f, (x, y) in cells.items():
    out = f"{D}/las/{os.path.basename(f)[:-4]}.las"
    if os.path.exists(out): continue
    p = {"pipeline": [{"type": "readers.las", "filename": f},
        {"type": "filters.range", "limits": f"X[{x}:{x+1000}),Y[{y}:{y+1250})"},
        {"type": "filters.reprojection", "in_srs": "EPSG:28992+5709", "out_srs": "EPSG:25831+5709"},
        {"type": "filters.assign", "value": ["Red = Red * 256", "Green = Green * 256", "Blue = Blue * 256"]},
        {"type": "writers.las", "filename": out + ".part.las", "minor_version": 2, "dataformat_id": 3,
         "scale_x": 0.001, "scale_y": 0.001, "scale_z": 0.001, "offset_x": "auto", "offset_y": "auto", "offset_z": "auto"}]}
    r = subprocess.run([PDAL, "pipeline", "--stdin"], input=json.dumps(p).encode(), capture_output=True)
    if r.returncode: sys.exit(r.stderr.decode())
    os.rename(out + ".part.las", out)
    print(os.path.basename(out), x, y, os.path.getsize(out), flush=True)
