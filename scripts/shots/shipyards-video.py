#!/usr/bin/env python3
"""E039: assembles the shipyards video from rendered frames (python3 scripts/shots/shipyards-video.py <plan.json> <frames dir> <out.mp4>).

The recipe (documents/demo.md, "A video of a tour"):
  npm run video:plan -- demo/shots/shipyards.json demo/build/plan-ship.json --segments "$(python3 scripts/shots/shipyards-video.py --segments)"
  npm run video:frames -- <frames dir>            # the receiver, in another terminal
  open http://127.0.0.1:8000/demo/?fixture=nagasaki&shots=shipyards&budget=400&splats=40000000&render=/demo/build/plan-ship.json
  python3 scripts/shots/shipyards-video.py demo/build/plan-ship.json <frames dir> <out.mp4>

Each clip of the plan becomes a part; the parts are joined by short cross-fades; a title over the first part, a place name over each,
the attribution throughout (the point clouds' licence asks for it), and the source at the end. Text is drawn by PIL (Hiragino) into
transparent PNGs that ffmpeg overlays (this ffmpeg has no drawtext). Needs ffmpeg and PIL.
"""
import json, os, subprocess, sys, tempfile

# The tour ranges (seconds of demo/shots/shipyards.json) and their length in the video (seconds), with the place shown.
CLIPS = [
    (30, 140, 12, "Sasebo shipyard"),
    (345, 376, 8, "Huis Ten Bosch: the hotel"),
    (385, 422, 6, "Huis Ten Bosch: the Domtoren"),
    (585, 628, 7, "Hario radio towers"),
    (638, 680, 7, "Hario Strait and the Saikai bridges"),
    (845, 933, 11, "Oshima shipyard"),
    (933, 953.2, 5, ""),
]
FADE = 0.5      # cross-fade between parts (s)
W, H = 1920, 1080
if sys.argv[1:] == ["--segments"]:
    print(",".join(f"{a}-{b}:{s}" for a, b, s, _ in CLIPS)); sys.exit(0)
plan_path, frames, out = sys.argv[1:4]
plan = json.load(open(plan_path))
fps = plan["fps"]
assert len(plan["clips"]) == len(CLIPS), "the plan's clips are not this script's"

from PIL import Image, ImageDraw, ImageFilter, ImageFont
SANS = "/System/Library/Fonts/ヒラギノ角ゴシック W3.ttc"
BOLD = "/System/Library/Fonts/ヒラギノ角ゴシック W6.ttc"
tmp = tempfile.mkdtemp(prefix="dorayaki-video-")

def card(name, lines, anchor):
    """A transparent 1920x1080 PNG with lines of (text, font file, size, colour), a soft shadow under them; anchor 'title', 'place', 'credit'."""
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d, ds = ImageDraw.Draw(img), ImageDraw.Draw(shadow)
    fonts = [ImageFont.truetype(f, s) for _, f, s, _ in lines]
    heights = [f.getbbox(t)[3] - f.getbbox(t)[1] for (t, *_), f in zip(lines, fonts)]
    gap = 14
    total = sum(heights) + gap * (len(lines) - 1)
    y = {"title": H - 150 - total, "place": 70, "credit": H - 22 - total}[anchor]
    if anchor == "credit":
        # A dark band under the credit, so it reads over bright ground too.
        wmax = max(f.getbbox(t)[2] for (t, *_), f in zip(lines, fonts))
        ImageDraw.Draw(img).rounded_rectangle((W - 30 - wmax - 14, y - 9, W - 16, y + total + 9), radius=6, fill=(0, 0, 0, 120))
    for (text, _, _, colour), f, h in zip(lines, fonts, heights):
        wdt = f.getbbox(text)[2]
        x = {"title": 90, "place": 90, "credit": W - 30 - wdt}[anchor]
        top = y - f.getbbox(text)[1]
        ds.text((x + 2, top + 3), text, font=f, fill=(0, 0, 0, 200))
        d.text((x, top), text, font=f, fill=colour)
        y += h + gap
    shadow = shadow.filter(ImageFilter.GaussianBlur(6))
    path = os.path.join(tmp, name + ".png")
    Image.alpha_composite(shadow, img).save(path)
    return path

WHITE, SOFT = (255, 255, 255, 255), (235, 235, 235, 230)
title = card("title", [("Dorayaki", BOLD, 92, WHITE),
                       ("Gaussian splats in ordinary map tiles — an experiment", SANS, 40, SOFT),
                       ("Sasebo to Oshima, Nagasaki: Open Nagasaki's airborne point clouds", SANS, 32, SOFT)], "title")
credit = card("credit", [("点群: 長崎県 オープンナガサキ (CC BY 4.0) を加工して作成 | 地図: 国土地理院最適化ベクトルタイル", SANS, 22, SOFT)], "credit")
end = card("end", [("Dorayaki", BOLD, 72, WHITE), ("github.com/dwg7/dorayaki", SANS, 40, SOFT)], "title")
places = [card(f"place{i}", [(p, SANS, 44, WHITE)], "place") if p else None for i, (*_, p) in enumerate(CLIPS)]

# Inputs: each clip's frames, then the cards (looped stills).
args = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error"]
lengths = []
for i, c in enumerate(plan["clips"]):
    args += ["-framerate", str(fps), "-i", os.path.join(frames, f"{i:02d}", "%05d.jpg")]
    lengths.append(len(c["times"]) / fps)
cards = [title, credit, end] + [p for p in places if p]
for p in cards: args += ["-loop", "1", "-framerate", str(fps), "-i", p]
n = len(plan["clips"])
idx = {p: n + k for k, p in enumerate(cards)}
f = []
# Place names on their clip: in after 0.4 s, out 1 s before its end.
for i in range(n):
    src = f"[{i}:v]format=yuva420p,setpts=PTS-STARTPTS"
    if places[i]:
        k, L = idx[places[i]], lengths[i]
        f.append(f"[{k}:v]format=rgba,trim=duration={L},fade=in:st=0.4:d=0.5:alpha=1,fade=out:st={max(0.5, L - 1.4)}:d=0.5:alpha=1[p{i}]")
        f.append(f"{src}[c{i}r];[c{i}r][p{i}]overlay=0:0:shortest=1,format=yuv420p[c{i}]")
    else:
        f.append(f"{src},format=yuv420p[c{i}]")
# Cross-fades.
prev, t = "c0", lengths[0]
for i in range(1, n):
    off = t - FADE
    f.append(f"[{prev}][c{i}]xfade=transition=fade:duration={FADE}:offset={off:.3f}[x{i}]")
    prev, t = f"x{i}", t + lengths[i] - FADE
total = t
# Title over the start, the end card over the last 3.5 s, the credit throughout; fade in from and out to black.
f.append(f"[{idx[title]}:v]format=rgba,trim=duration=5,fade=in:st=0.6:d=0.6:alpha=1,fade=out:st=4.2:d=0.7:alpha=1[ti]")
f.append(f"[{idx[end]}:v]format=rgba,trim=duration=3.5,fade=in:st=0:d=0.6:alpha=1,setpts=PTS+{total - 3.5:.3f}/TB[en]")
f.append(f"[{idx[credit]}:v]format=rgba,trim=duration={total:.3f}[cr]")
f.append(f"[{prev}][ti]overlay=0:0:eof_action=pass[v1];[v1][en]overlay=0:0:eof_action=pass[v2];[v2][cr]overlay=0:0:shortest=1,"
         f"fade=in:st=0:d=0.5,fade=out:st={total - 0.8:.3f}:d=0.8,format=yuv420p[v]")
args += ["-filter_complex", ";".join(f), "-map", "[v]", "-c:v", "libx264", "-preset", "slow", "-crf", "22", "-pix_fmt", "yuv420p",
         "-movflags", "+faststart", "-r", str(fps), out]
subprocess.run(args, check=True)
print(f"{out}: {total:.1f} s, {n} parts")
