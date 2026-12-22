/**
 * E085: the GPU time of the layer's draw, from `EXT_disjoint_timer_query_webgl2` where the browser has it. One frame may be drawn in two
 * callbacks (the surface look's prerender and render), so a frame is the sum of the spans between `begin` and `end`, closed by `commit`.
 * Results come back a few frames later; a frame in which the GPU was disjoint (power or clock change) is dropped.
 */
interface Pending { queries: WebGLQuery[]; splats: number }

export class GpuFrameTimer {
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private open: WebGLQuery[] = [];
  private active = false;
  private readonly pending: Pending[] = [];

  constructor(private readonly gl: WebGL2RenderingContext, private readonly onFrame: (gpuMs: number, splats: number) => void) {
    this.ext = gl.getExtension("EXT_disjoint_timer_query_webgl2") as GpuFrameTimer["ext"];
  }

  get supported(): boolean { return this.ext !== null; }

  begin(): void {
    if (!this.ext || this.active) return;
    const q = this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open.push(q);
    this.active = true;
  }

  end(): void {
    if (!this.ext || !this.active) return;
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    this.active = false;
  }

  /** The frame is complete: `splats` were drawn in it. Also collects the results that are ready. */
  commit(splats: number): void {
    if (!this.ext) return;
    if (this.open.length > 0) this.pending.push({ queries: this.open, splats });
    this.open = [];
    this.poll();
    while (this.pending.length > 8) this.drop(this.pending.shift()!); // the GPU is far behind: do not grow without bound
  }

  private poll(): void {
    const gl = this.gl;
    while (this.pending.length > 0) {
      const head = this.pending[0]!;
      if (!head.queries.every((q) => gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) as boolean)) return;
      this.pending.shift();
      const disjoint = gl.getParameter(this.ext!.GPU_DISJOINT_EXT) as boolean;
      const ns = head.queries.reduce((n: number, q: WebGLQuery) => n + Number(gl.getQueryParameter(q, gl.QUERY_RESULT)), 0);
      this.drop(head);
      if (!disjoint) this.onFrame(ns / 1e6, head.splats);
    }
  }

  private drop(p: Pending): void { for (const q of p.queries) this.gl.deleteQuery(q); }

  dispose(): void {
    for (const p of this.pending) this.drop(p);
    for (const q of this.open) this.gl.deleteQuery(q);
    this.pending.length = 0;
    this.open = [];
  }
}
