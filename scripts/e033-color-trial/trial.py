"""E033 (small trial): four ways to bring one project's colors to another's, scored at a land seam.

M0 none; M1 Reinhard (Lab mean and spread of the whole project matched to the reference project's); M2 the same per height class
(ground: under 0.5 m above the local ground, raised: over 2 m, the rest by the whole); M3 Reinhard on the seam band only (points
within R m of the other project); M4 GSI seamless photo as reference (an affine RGB fit of each project's ground points to the photo
at the same place, every project including the reference). Scores: seam dE (ground and raised, medians in Lab of the two sides of
the band), dE to the photo (ground points, per project, median), and images of the seam.
"""
import json, math, sys
import numpy as np
from PIL import Image, ImageDraw

D, OUT = sys.argv[1], sys.argv[2]
REF = 0
BANDS = {"a": 80, "b": 500}  # metres: a is a land seam; b's projects face each other across about 150 m of water

def srgb_to_lab(rgb):
    c = np.clip(rgb / 255.0, 0, 1)
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    M = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ M.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.stack([116 * f[:, 1] - 16, 500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2])], 1)

def lab_to_srgb(lab):
    fy = (lab[:, 0] + 16) / 116; fx = fy + lab[:, 1] / 500; fz = fy - lab[:, 2] / 200
    f = np.stack([fx, fy, fz], 1)
    xyz = np.where(f ** 3 > 216 / 24389, f ** 3, (116 * f - 16) / (24389 / 27)) * np.array([0.95047, 1.0, 1.08883])
    Mi = np.linalg.inv(np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]]))
    c = np.clip(xyz @ Mi.T, 0, 1)
    c = np.where(c <= 0.0031308, 12.92 * c, 1.055 * c ** (1 / 2.4) - 0.055)
    return np.clip(c * 255, 0, 255)

def dilate(m, r):
    out = m.copy()
    for _ in range(r):
        o = out.copy()
        o[1:] |= out[:-1]; o[:-1] |= out[1:]; o[:, 1:] |= out[:, :-1]; o[:, :-1] |= out[:, 1:]
        out = o
    return out

def window_min(a, r):
    out = a.copy()
    for _ in range(r):
        o = out.copy()
        o[1:] = np.minimum(o[1:], out[:-1]); o[:-1] = np.minimum(o[:-1], out[1:])
        o[:, 1:] = np.minimum(o[:, 1:], out[:, :-1]); o[:, :-1] = np.minimum(o[:, :-1], out[:, 1:])
        out = o
    return out

def reinhard(lab_src, lab_ref):
    ms, ss = lab_src.mean(0), lab_src.std(0) + 1e-6
    mr, sr = lab_ref.mean(0), lab_ref.std(0)
    return lambda lab: (lab - ms) / ss * sr + mr

results = {}
for area in ("a", "b"):
    p = np.fromfile(f"{D}/points-{area}.f64").reshape(-1, 9)
    lng, lat, ex, no, z, rgb, proj = p[:, 0], p[:, 1], p[:, 2], p[:, 3], p[:, 4], p[:, 5:8], p[:, 8].astype(int)
    other = [k for k in np.unique(proj) if k != REF][0]
    # 1 m raster in plane metres; the local ground: the lowest point within 15 m.
    x0, y1 = ex.min(), no.max()
    ci = ((y1 - no)).astype(int); cj = ((ex - x0)).astype(int)
    H, W = ci.max() + 1, cj.max() + 1
    zmin = np.full((H, W), np.inf); np.minimum.at(zmin, (ci, cj), z)
    ground = window_min(zmin, 15)
    hag = z - ground[ci, cj]
    cls = np.where(hag < 0.5, 0, np.where(hag > 2, 1, 2))  # 0 ground, 1 raised, 2 between
    # Seam band: cells with both projects within BAND m.
    has = [np.zeros((H, W), bool) for _ in range(4)]
    for k in (REF, other): has[k][ci[proj == k], cj[proj == k]] = True
    BAND = BANDS[area]
    band_cells = dilate(has[REF], BAND) & dilate(has[other], BAND)
    print(area, 'band cells', int(band_cells.sum()), flush=True)
    band = band_cells[ci, cj]
    # GSI color at each point.
    g = json.load(open(f"{D}/gsi-{area}.json")); im = np.asarray(Image.open(f"{D}/gsi-{area}.png")).astype(float)
    n = 2 ** g["z"]
    px = ((lng + 180) / 360 * n - g["tx0"]) * 256
    py = ((1 - np.arcsinh(np.tan(np.radians(lat))) / np.pi) / 2 * n - g["ty0"]) * 256
    gsi = im[np.clip(py.astype(int), 0, im.shape[0] - 1), np.clip(px.astype(int), 0, im.shape[1] - 1)]
    lab = srgb_to_lab(rgb); lab_gsi = srgb_to_lab(gsi)

    methods = {"M0 none": rgb.copy()}
    # M1: whole project.
    out = rgb.copy(); f = reinhard(lab[proj == other], lab[proj == REF]); out[proj == other] = lab_to_srgb(f(lab[proj == other])); methods["M1 whole"] = out
    # M2: per height class (ground, raised; the rest by the whole).
    out = methods["M1 whole"].copy()
    for c in (0, 1):
        s, r = (proj == other) & (cls == c), (proj == REF) & (cls == c)
        if s.sum() > 1000 and r.sum() > 1000: out[s] = lab_to_srgb(reinhard(lab[s], lab[r])(lab[s]))
    methods["M2 by class"] = out
    # M3: seam band statistics.
    out = rgb.copy(); s, r = (proj == other) & band, (proj == REF) & band
    out[proj == other] = lab_to_srgb(reinhard(lab[s], lab[r])(lab[proj == other])); methods["M3 seam band"] = out
    # M4: GSI photo as reference, affine RGB per project from ground points (two passes, the worst residuals dropped).
    out = rgb.copy()
    for k in (REF, other):
        m = (proj == k) & (cls == 0)
        A = np.c_[rgb[m], np.ones(m.sum())]; Y = gsi[m]
        X = np.linalg.lstsq(A, Y, rcond=None)[0]
        res = np.linalg.norm(A @ X - Y, axis=1); keep = res < 2 * np.median(res)
        X = np.linalg.lstsq(A[keep], Y[keep], rcond=None)[0]
        out[proj == k] = np.clip(np.c_[rgb[proj == k], np.ones((proj == k).sum())] @ X, 0, 255)
    methods["M4 GSI ref"] = out

    rows = {}
    for name, col in methods.items():
        L = srgb_to_lab(col)
        seam = {}
        for c, cn in ((0, "ground"), (1, "raised"), (-1, "all")):
            sel = (cls == c) if c >= 0 else np.ones(len(cls), bool)
            a_, b_ = band & (proj == REF) & sel, band & (proj == other) & sel
            seam[cn] = float(np.linalg.norm(np.median(L[a_], 0) - np.median(L[b_], 0))) if a_.sum() > 100 and b_.sum() > 100 else float("nan")
        gd = {}
        for k, kn in ((REF, "ref"), (other, "other")):
            m = (proj == k) & (cls == 0)
            gd[kn] = float(np.median(np.linalg.norm(L[m] - lab_gsi[m], axis=1)))
        rows[name] = dict(seam_ground=seam["ground"], seam_raised=seam["raised"], seam_all=seam["all"], gsi_ref=gd["ref"], gsi_other=gd["other"])
    results[area] = dict(other=int(other), band_points=int(band.sum()), points=int(len(p)), rows=rows)

    # Images: the top point's color per 1 m cell in a window around the band, for each method, and the photo resampled there.
    bi, bj = np.nonzero(band_cells)
    cy, cx = int(np.median(bi)), int(np.median(bj))
    h2, w2 = 220, 330
    r0, r1, c0, c1 = max(0, cy - h2), min(H, cy + h2), max(0, cx - w2), min(W, cx + w2)
    order = np.argsort(z)  # later (higher) points overwrite
    tiles = []
    for name, col in list(methods.items()) + [("GSI photo", gsi)]:
        img = np.zeros((H, W, 3), np.uint8)
        img[ci[order], cj[order]] = col[order].astype(np.uint8)
        t = Image.fromarray(img[r0:r1, c0:c1]); ImageDraw.Draw(t).rectangle([0, 0, 120, 16], fill=(0, 0, 0)); ImageDraw.Draw(t).text((4, 2), name, fill=(255, 255, 255))
        tiles.append(t)
    tw, th = tiles[0].size
    sheet = Image.new("RGB", (tw * 3 + 8, th * 2 + 4), (255, 255, 255))
    for i, t in enumerate(tiles): sheet.paste(t, ((i % 3) * (tw + 4), (i // 3) * (th + 4)))
    sheet.save(f"{OUT}/e033-seam-{area}.png")

json.dump(results, open(f"{OUT}/e033-scores.json", "w"), indent=1)
for area, r in results.items():
    print(f"area {area}: other project {r['other']}, {r['points']} points, {r['band_points']} in the seam band")
    print(f"  {'method':14} {'seam ground':>12} {'seam raised':>12} {'seam all':>9} {'photo ref':>10} {'photo other':>12}")
    for n_, x in r["rows"].items():
        print(f"  {n_:14} {x['seam_ground']:12.1f} {x['seam_raised']:12.1f} {x['seam_all']:9.1f} {x['gsi_ref']:10.1f} {x['gsi_other']:12.1f}")
