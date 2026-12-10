# Rendering a tour video: runbook and field notes

This is the worked example of the E039 procedure in
[demo.md](demo.md) ("A video of a tour") for the `yamanote-akiba`
tour (107.1 s of tour, compressed to a 30 s video), with the
environment requirements and the pitfalls found on 2026-12-06.
The procedure itself is demo.md's; this note only adds what a
first run on a new machine needs to know.

## Requirement: a GPU

Run this where WebGL runs on hardware. Measured on a shared-CPU
VM (1.5 vCPU, no GPU, Chromium headless shell with SwiftShader):

- 1280x720, splat cap 25M: frames did render, at about 100 s per
  frame. The 30 s / 30 fps plan below is 899 frames, so about
  24 hours. Not viable.
- Lighter settings (640x360 / 12M splats, 480x270 / 2M splats,
  an empty local basemap style) produced no frames at all in
  several minutes each; the page's main thread stays busy and
  even interactive playback screenshots timed out.

The frame renderer waits for each frame's complete tile set
(60 s timeout, then it takes the frame incomplete and counts
it), so per-frame cost is tile delivery plus one full draw.
On the VM both were slow; on a GPU machine neither should be.

## Steps

1. Build the site: `npm run site`. Serve `docs/` over HTTP
   (for example `python3 -m http.server 8000 --directory docs`).
2. Make the plan:
   `npm run video:plan -- demo/shots/yamanote-akiba.json demo/build/plan-yamanote.json --seconds 30 --fps 30`
   and copy the plan JSON into `docs/` so the page can fetch it.
   For this tour the plan is 899 frames, demand-driven rate
   2.7-5.1x, video-side bearing at most 14.6 deg/s, pitch at
   most 2.1 deg/s, ground flow at most 1.29 rad/s.
   A `--fps 10` plan (300 frames) is the cheaper variant.
3. Start the frame receiver:
   `npm run video:frames -- <frames-dir>` (listens on
   127.0.0.1:8010).
4. Open the built viewer in a browser with a real GPU:
   `viewer.html?fixture=ueno-akiba&view=tiles&shots=yamanote-akiba&budget=250&splats=25000000&render=/plan-yamanote.json&size=1280x720`
   Wait until the title reads `render: done`.
5. Stitch:
   `ffmpeg -framerate 30 -i <frames-dir>/00/%05d.jpg -c:v libx264 -pix_fmt yuv420p yamanote-akiba-30s.mp4`

## Pitfalls

- **Serve the built site, not the dev page.** Under `demo/`, a
  published fixture resolves to a local
  `tiles/<id>/tilejson.json`, which exists only after a local
  tile build; the run dies on a 404 before the first frame.
  The built site (`docs/viewer.html`) uses the fixture's
  archive URL instead.
- **Data comes from the network.** The `ueno-akiba` archive is
  about 102 MB at z.yuiseki.net, and the default basemap style
  comes from stars.optgeo.org. On a restricted network,
  download the archive beforehand. A minimal local style
  passed with `?basemap=<url>` removes the basemap dependency
  (the splats then draw on a flat background).
- **Status is the page title.** `render: N / 899 frames,
  K incomplete, ... min left` is the progress signal; a healthy
  run advances it every frame.
- **A headless page can turn "hidden" and stop for ever.** Seen
  twice on 2026-12-11 in runs of tens of minutes (headless Brave on
  macOS): the title stops advancing, no tile is in flight,
  `document.hidden` is true and `requestAnimationFrame` no longer
  fires. A driver over the DevTools protocol can prevent it with
  `Emulation.setFocusEmulationEnabled` and a
  `requestAnimationFrame` that falls back to a timer
  (`Page.addScriptToEvaluateOnNewDocument`); three clips ran
  through with both. Watch the title and restart from the last
  complete clip if it stops.

## Level of detail in a video

Frames are complete, but the budgeted selection changes as the
camera moves, and where a finer tile replaces a coarser one the
picture changes from one frame to the next (the 1187 s Nagasaki
shipyards video of 2026-12-11 has about a dozen such moments).
`?hold=1` holds one set over each clip. Measured on the same
frames (mean change of a 320x180 grey frame above its neighbours'
median): at 329 s, 15 frames over 3 and a largest value of 8.1
without it, none over 3 and 0.2 with it; at 388 s, 12 and 8.1
against none and 0.1.
