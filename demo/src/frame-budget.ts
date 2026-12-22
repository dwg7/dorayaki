/**
 * E085 (proposal documents/frame-time-budget.md): a splat budget that follows the frame time. A pure controller: it is handed the GPU
 * time of the layer's draw and the number of splats drawn, keeps a smoothed cost per splat and turns a target frame time into a number
 * of splats, lowered fast and raised slowly with a dead band so that the selection it feeds does not take back detail it has just loaded.
 * It knows nothing about the browser, the layer or the selection (testable in Node).
 */

export interface FrameBudgetOptions {
  /** The frame time to aim at, in milliseconds (`?frame=`): what the splats and the map take together. */
  readonly targetMs: number;
  /** What the map takes without the splats, in milliseconds (4 to 7 on the M1 and M4: E064, E074). */
  readonly mapMs?: number;
  /** The budget before anything is measured, and the one used where nothing can be (today's 4,000,000). */
  readonly initial: number;
  /** The smallest and largest budget in splats. */
  readonly min?: number;
  readonly max: number;
  /** Time constant of the cost's average, in seconds (default 1). */
  readonly smoothSeconds?: number;
  /** The budget changes only after this many seconds since the last change (default 1). */
  readonly holdSeconds?: number;
  /** A candidate within this fraction of the budget is ignored (default 0.1). */
  readonly deadBand?: number;
  /** The largest rise a change may make, as a factor (default 1.1); a fall is not limited. */
  readonly riseFactor?: number;
  /** Frames with fewer splats than this say little about the cost per splat and are ignored (default 100,000). */
  readonly minSample?: number;
}

export class FrameBudget {
  private readonly o: Required<FrameBudgetOptions>;
  private current: number;
  private costNs: number | undefined;
  private lastSampleAt: number | undefined;
  private lastChangeAt: number | undefined;
  private frozen = false;

  constructor(options: FrameBudgetOptions) {
    if (!(options.targetMs > 0)) throw new RangeError("targetMs must be positive");
    this.o = { mapMs: 5, min: 500_000, smoothSeconds: 1, holdSeconds: 1, deadBand: 0.1, riseFactor: 1.1, minSample: 100_000, ...options };
    this.current = clamp(options.initial, this.o.min, this.o.max);
  }

  /** The budget in splats to hand to the selection now. */
  get splats(): number { return Math.round(this.current); }

  /** The smoothed cost of a splat in nanoseconds, or undefined before the first usable sample. */
  get nsPerSplat(): number | undefined { return this.costNs; }

  /** While frozen (a tour is playing) the budget does not change and samples are not taken; `reset` or `thaw` ends it. */
  freeze(): void { this.frozen = true; }
  thaw(): void { this.frozen = false; }

  /** Forget the cost (the look changed: the cost per splat differs by a factor of two) and go back to `initial`. */
  reset(): void {
    this.costNs = undefined;
    this.lastSampleAt = undefined;
    this.lastChangeAt = undefined;
    this.current = clamp(this.o.initial, this.o.min, this.o.max);
  }

  /** One frame: `gpuMs` the layer's GPU time, `splats` the number drawn, `nowMs` a clock in milliseconds. */
  observe(gpuMs: number, splats: number, nowMs: number): void {
    if (this.frozen || !(gpuMs > 0) || !(splats >= this.o.minSample)) return;
    const sample = (gpuMs * 1e6) / splats;
    if (this.costNs === undefined || this.lastSampleAt === undefined) {
      this.costNs = sample;
    } else {
      const dt = Math.max(0, nowMs - this.lastSampleAt) / 1000;
      const a = 1 - Math.exp(-dt / this.o.smoothSeconds);
      this.costNs += a * (sample - this.costNs);
    }
    this.lastSampleAt = nowMs;
    if (this.lastChangeAt !== undefined && nowMs - this.lastChangeAt < this.o.holdSeconds * 1000) return;
    const room = Math.max(this.o.targetMs - this.o.mapMs, 1);
    const candidate = clamp((room * 1e6) / this.costNs, this.o.min, this.o.max);
    const atLimit = candidate === this.o.min || candidate === this.o.max; // the dead band must not stop it short of a limit
    if (candidate === this.current || (!atLimit && Math.abs(candidate / this.current - 1) < this.o.deadBand)) return;
    this.current = candidate < this.current ? candidate : Math.min(candidate, this.current * this.o.riseFactor);
    this.lastChangeAt = nowMs;
  }
}

function clamp(x: number, lo: number, hi: number): number { return Math.min(hi, Math.max(lo, x)); }
