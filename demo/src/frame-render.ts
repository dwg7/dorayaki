/**
 * E039: a video of a tour, frame by frame, with no tile missing: for each frame the camera jumps to the plan's tour second, the
 * renderer waits until the view's tile set is complete (the splat streamer's whole set handed over, the basemap's and the terrain's
 * tiles loaded), lets two frames draw, and sends the canvas as a JPEG to a local receiver (`scripts/video-frames.ts`). The plan comes
 * from `npm run video:plan`. The demo opens it with `?render=<plan.json>&shots=<script>`; documents/demo.md has the recipe.
 */
import { mapViewOf, sampleTimeline, timelineOnMap, type GroundAt, type MapView, type PlayerMap, type ShotScript } from "michiyuki";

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
  /** Fetch ahead the tiles of these views (the frames AHEAD_FRAMES on), while this frame waits: the fetches overlap. */
  ahead?: (views: readonly MapView[]) => void;
  /** Hide (true) or show the splat layer: hidden while a frame waits, so the map does not draw millions of splats on every tile's arrival. */
  hide?: (hidden: boolean) => void;
  /** D32: the ground the player sets look-at heights from (the demo's one ground); without it, the map's terrain. */
  groundAt?: GroundAt;
  /**
   * `?hold=1`: one level of detail over each clip. The renderer first visits the clip's views, the host records what each chose
   * (`record`), then holds their finest combination (`apply`) while the clip's frames are drawn; `release` before the next clip.
   */
  hold?: { release(): void; record(): void; apply(): void };
}

/** With `hold`, every this many frames (and the last) is visited to learn which tiles the clip needs. */
const HOLD_STEP = 6;

/** Which frames on are fetched ahead while a frame waits. */
const AHEAD_FRAMES = [10];

const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

export async function renderFrames(map: RenderMap, script: ShotScript, plan: RenderPlan, options: RenderOptions): Promise<{ frames: number; late: number }> {
  const { timeline, restore } = timelineOnMap(map, script, options.groundAt);
  const canvas = map.getCanvas() as HTMLCanvasElement;
  const timeout = options.timeoutMs ?? 60_000;
  let frames = 0, late = 0;
  const sending: Array<Promise<void>> = [];
  const started = performance.now();
  const viewAt = (time: number): MapView => mapViewOf(sampleTimeline(timeline, time).camera, canvas.clientHeight, map.getMaxPitch());
  /** Waits until the view's tiles are complete; false after the timeout. */
  const complete = async (): Promise<boolean> => {
    const t0 = performance.now();
    while (!(options.settled() && map.areTilesLoaded())) {
      if (performance.now() - t0 > timeout) return false;
      await new Promise((r) => setTimeout(r, 25));
    }
    return true;
  };
  try {
    for (const [c, clip] of plan.clips.entries()) {
      if (options.hold) {
        options.hold.release();
        options.hide?.(true);
        const visit = clip.times.filter((_, f) => f % HOLD_STEP === 0 || f === clip.times.length - 1);
        for (const [i, t] of visit.entries()) {
          options.onStatus?.(`render: clip ${c}, looking ahead ${i + 1} / ${visit.length}`);
          map.jumpTo(viewAt(t));
          await nextFrame();
          if (!(await complete())) console.warn(`render: clip ${c} view at ${t} s looked at incomplete`);
          options.hold.record();
        }
        options.hold.apply();
      }
      for (const [f, t] of clip.times.entries()) {
        options.hide?.(true);
        map.jumpTo(viewAt(t));
        if (options.ahead) options.ahead(AHEAD_FRAMES.map((k) => clip.times[f + k]).filter((x): x is number => x !== undefined).map(viewAt));
        // One frame for the move to reach the map's own sources (the streamer has it at once), then wait for both to be complete.
        // A frame drawn with 300 tiles takes about 0.2 s, so as few as possible.
        await nextFrame();
        if (!(await complete())) { late++; console.warn(`render: clip ${c} frame ${f} (t ${t}) taken incomplete`); }
        // Draw with everything in place (the layer uploads new tiles in the same draw), then take the canvas.
        options.hide?.(false);
        map.triggerRepaint(); await new Promise<void>((r) => map.once("render", () => r()));
        const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("empty canvas"))), "image/jpeg", 0.95));
        // Sent without waiting (the receiver is local); at most a few in flight.
        sending.push(fetch(`${options.post}${c}/${String(f).padStart(5, "0")}`, { method: "POST", body: blob, headers: { "content-type": "image/jpeg" } })
          .then((r) => { if (!r.ok) throw new Error(`receiver: HTTP ${r.status}`); }));
        if (sending.length >= 4) await sending.shift();
        frames++;
        const done = frames, all = plan.clips.reduce((n, x) => n + x.times.length, 0), s = (performance.now() - started) / 1000;
        options.onStatus?.(`render: ${done} / ${all} frames, ${late} incomplete, ${s.toFixed(0)} s, about ${((s / done) * (all - done) / 60).toFixed(0)} min left`);
      }
    }
    await Promise.all(sending);
  } finally {
    options.hide?.(false);
    restore();
  }
  return { frames, late };
}
