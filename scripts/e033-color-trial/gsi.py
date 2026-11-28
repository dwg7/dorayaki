"""Fetch GSI seamless photo tiles (z17) over each test area's points, one at a time with a pause; a mosaic PNG and its tile origin per area."""
import io, json, math, sys, time, urllib.request
import numpy as np
from PIL import Image

d = sys.argv[1]
Z = 17
def tile(lng, lat):
    n = 2 ** Z
    return (lng + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
for area in ("a", "b"):
    p = np.fromfile(f"{d}/points-{area}.f64").reshape(-1, 9)
    x0, y0 = tile(p[:, 0].min(), p[:, 1].max()); x1, y1 = tile(p[:, 0].max(), p[:, 1].min())
    tx0, ty0, tx1, ty1 = int(x0), int(y0), int(x1), int(y1)
    W, H = (tx1 - tx0 + 1) * 256, (ty1 - ty0 + 1) * 256
    mosaic = Image.new("RGB", (W, H))
    count = 0
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            url = f"https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{Z}/{tx}/{ty}.jpg"
            req = urllib.request.Request(url, headers={"User-Agent": "dorayaki-color-trial"})
            try:
                with urllib.request.urlopen(req, timeout=30) as r: im = Image.open(io.BytesIO(r.read())).convert("RGB")
                mosaic.paste(im, ((tx - tx0) * 256, (ty - ty0) * 256)); count += 1
            except Exception as e:
                print("miss", tx, ty, e)
            time.sleep(0.3)
    mosaic.save(f"{d}/gsi-{area}.png")
    json.dump(dict(z=Z, tx0=tx0, ty0=ty0), open(f"{d}/gsi-{area}.json", "w"))
    print(area, count, "tiles", W, H)
