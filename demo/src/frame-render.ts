/**
 * E039: a video of a tour, frame by frame, with no tile missing: for each frame the camera jumps to the plan's tour second, the
 * renderer waits until the view's tile set is complete (the splat streamer's whole set handed over, the basemap's and the terrain's
 * tiles loaded), lets two frames draw, and sends the canvas as a JPEG to a local receiver (`scripts/video-frames.ts`). The plan comes
 * from `npm run video:plan`. The demo opens it with `?render=<plan.json>&shots=<script>`; documents/demo.md has the recipe.
 */
import { mapViewOf, sampleTimeline, timelineOnMap, type PlayerMap, type ShotScript } from "./shot-player.js";

export interface RenderPlan { fps: number; clips: Array<{ from: number; to: number; times: number[] }> }

export interface RenderMap extends PlayerMap {
  areTilesLoaded(): boolean;
  triggerRepaint(): void;
  once(type: "render", listener: () => void): unknown;
}

export interface RenderOptions {
  /** True when the splat streamer has handed over the whole set the present view wants. */
  settled: () => boolean;
  /** Where frames go: `${post}${clip}/${frame}` (POST, image/jpeg). */
  post: string;
  /** Longest wait for one frame's tiles (ms); then the frame is taken as it is and counted. */
  timeoutMs?: number;
  onStatus?: (text: string) => void;
}

const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

export async function renderFrames(map: RenderMap, script: ShotScript, plan: RenderPlan, options: RenderOptions): Promise<{ frames: number; late: number }> {
  const { timeline, restore } = timelineOnMap(map, script);
  const canvas = map.getCanvas() as HTMLCanvasElement;
  const timeout = options.timeoutMs ?? 60_000;
  let frames = 0, late = 0;
  const started = performance.now();
  try {
    for (const [c, clip] of plan.clips.entries()) {
      for (const [f, t] of clip.times.entries()) {
        map.jumpTo(mapViewOf(sampleTimeline(timeline, t).camera, canvas.clientHeight, map.getMaxPitch()));
        // Two frames for the move to reach the streamer and the map's own sources, then wait for both to be complete.
        await nextFrame(); await nextFrame();
        const t0 = performance.now();
        while (!(options.settled() && map.areTilesLoaded())) {
          if (performance.now() - t0 > timeout) { late++; console.warn(`render: clip ${c} frame ${f} (t ${t}) taken incomplete`); break; }
          await new Promise((r) => setTimeout(r, 50));
        }
        // Draw twice with everything in place (the layer uploads the new tiles on its first draw), then take the canvas.
        for (let k = 0; k < 2; k++) { map.triggerRepaint(); await new Promise<void>((r) => map.once("render", () => r())); }
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("empty canvas"))), "image/jpeg", 0.95));
        const r = await fetch(`${options.post}${c}/${String(f).padStart(5, "0")}`, { method: "POST", body: blob, headers: { "content-type": "image/jpeg" } });
        if (!r.ok) throw new Error(`receiver: HTTP ${r.status}`);
        frames++;
        const done = frames, all = plan.clips.reduce((n, x) => n + x.times.length, 0), s = (performance.now() - started) / 1000;
        options.onStatus?.(`render: ${done} / ${all} frames, ${late} incomplete, ${s.toFixed(0)} s, about ${((s / done) * (all - done) / 60).toFixed(0)} min left`);
      }
    }
  } finally {
    restore();
  }
  return { frames, late };
}
