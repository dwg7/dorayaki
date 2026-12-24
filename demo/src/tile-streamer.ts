/**
 * Loads the tiles of the selected zoom that are in view, and hands the whole
 * set over at once when every tile of it has arrived, so the layer keeps drawing
 * the previous set (no holes) until then. With `staged`, the very first
 * delivery (nothing drawn yet, or after `reset`) is preceded by the next coarser
 * zoom's tiles of the same view, which are smaller and arrive sooner, so the
 * view is not empty while the target zoom loads. A newer request supersedes an older
 * one; tiles already in flight or already held are reused. With `maxInflight` (E050) loads beyond the cap wait in a queue, the view's
 * set first, and what nobody wants any more leaves the queue or is aborted. No DOM, network or
 * WebGL here: the caller supplies how to load one tile (and gets null for a
 * tile that does not exist).
 */
import type { TileAddress } from "../../src/tile-geometry.js";
import { asIndex, type TileIndex } from "./tile-index.js";
import { selectZoom } from "./tile-selection.js";
import { viewTiles, type LngLatArray, type LngLatBoundsArray } from "./tile-view.js";

export interface StreamedTile<T> { tile: TileAddress; data: T }

export interface TileStreamerOptions<T> {
  /** Every tile that may exist (from the TileJSON or the fixture). */
  candidates: TileIndex | readonly TileAddress[];
  /** Load one tile; null when it does not exist. The signal aborts a load the streamer cancelled (E050). */
  load: (tile: TileAddress, signal?: AbortSignal) => Promise<T | null>;
  /** Called with the complete set for the latest request. */
  onReady: (tiles: Array<StreamedTile<T>>, zoom: number) => void;
  /** Called when a request starts and whenever one of its tiles arrives. */
  onProgress?: (info: { zoom: number; wanted: number; done: number }) => void;
  /**
   * Called whenever a load starts or ends, with the loads on their way (requested, not yet arrived: the view's set, prefetches and
   * a tour's route alike). With `onProgress` it tells a stalled fetch (loads waiting, none arriving) from a set that is all here.
   */
  onInflight?: (count: number) => void;
  /**
   * Choose the tiles to hold for a view instead of the tiles of one zoom: `maxZoom`, when given, asks for a set that
   * goes no finer than that (used for the staged first delivery). The zoom reported with a set is its finest tile's.
   */
  select?: (displayZoom: number, bounds: LngLatBoundsArray, maxZoom?: number) => TileAddress[];
  /** Show the next coarser zoom first when nothing has been delivered yet (default false). */
  staged?: boolean;
  /** Most tiles held at once, the nearest to the view's centre (default 9: a 3 x 3 block). */
  limit?: number;
  /**
   * Hand over what has arrived while a set is still loading, at most every this many milliseconds (off by default). Tiles of the
   * new set that are present are shown; a tile shown before stays while any new tile overlapping it is still on its way, so the
   * view has no hole (coarse and fine may overlap for a moment). Without it a set is shown only when complete, and a camera that
   * keeps moving while tiles take seconds to arrive shows nothing new at all (2026-11-27: a whole Sasebo tour over stars).
   */
  progressive?: number;
  /** Tiles kept after they leave the set (most recent first), so a camera coming back or a prefetch finds them (default 0); tiles protected with `protect` do not count. */
  cache?: number;
  /**
   * Waits (ms) before each new try of a load that failed (default 500, 1000, 2000, 4000: five tries in about 7.5 s). E050: each wait
   * is drawn between half and one and a half times its value, so clients that lost their loads at the same moment (an origin restart)
   * do not all ask again at the same moment.
   */
  retryDelaysMs?: readonly number[];
  /**
   * E050: most loads started at once (default: no limit). The others wait in a queue, the present view's set first, then a tour's
   * requests (`request`), then prefetches, each in the order asked; a queued tile nobody wants any more (no longer in the view's set,
   * protected, or named by a prefetch in the last second) leaves the queue without being fetched. Without it every tile asked for is
   * fetched at once, and a camera that keeps moving piles up hundreds of loads for views long gone (hfu, 2026-12-01).
   */
  maxInflight?: number;
  /**
   * E050: while tiles wanted now wait for a slot, abort started loads nobody wants any more, the oldest first, to free their slots
   * (default false; only with `maxInflight`). A cancelled load is not tried again and not remembered: a later set asks for it anew.
   */
  cancelStale?: boolean;
  /**
   * E066a: within the view's set (and within any other need) the coarsest tiles are asked for, and started, first, then the nearer finer
   * ones, instead of the nearest first (default false; only with `maxInflight`). Coarse tiles are small and cover much ground: a camera
   * that moves faster than the link delivers fine tiles has something drawn sooner. A change of order only.
   */
  coarseFirst?: boolean;
  /**
   * E066: with `progressive`, hand over what has arrived every `progressive` ms even while the camera keeps moving (default false). Each
   * change of the wanted set used to restart the timer, so a camera that moved at every frame (a tour, a scripted pan) saw nothing new until
   * it stopped (E063: 30 s with nothing drawn); the timer now runs on, and what it hands over is the latest wanted set.
   */
  liveDelivery?: boolean;
  /**
   * E066b: the tiles of a coarse zoom to keep under the view, given the tiles wanted (they are the same tiles for a long stretch of a
   * pan). They are asked for before everything else, are not cancelled while they cover the view, and are kept apart from the cache; the
   * consumer draws them beside the delivered set (`coverTiles()`), and hands a delivery over when one arrives. Needs `liveDelivery`.
   */
  coverOf?: (wanted: readonly TileAddress[]) => TileAddress[];
}

/** E050: what a queued load is for, in the order slots are given: (E066b) the cover under the view, the view's own set, a tour's route, a prefetch. */
const Need = { Cover: -1, View: 0, Route: 1, Ahead: 2 } as const;
type Need = (typeof Need)[keyof typeof Need];
/** How long a prefetched tile stays wanted after a prefetch last named it (the tour names its look-ahead every 0.5 s). */
const AHEAD_KEEP_MS = 1000;

/** What a load that failed every try resolves to inside the streamer. */
const FAILED = Symbol("failed");
/** What a load the streamer cancelled resolves to (E050): neither a tile nor missing; never remembered or held. */
const CANCELLED = Symbol("cancelled");
type Outcome<T> = StreamedTile<T> | null | typeof CANCELLED;

interface Job<T> {
  tile: TileAddress;
  need: Need;
  /** When it was asked for (performance.now()). */
  since: number;
  /** Set once started. */
  controller?: AbortController;
  /** Starts the load (queued jobs only). */
  start: () => void;
  /** Settles the job's promise as cancelled (queued jobs only; a started one settles through its abort). */
  drop: () => void;
}

const key = (t: TileAddress): string => `${t.z}/${t.x}/${t.y}`;
/** Whether two tiles cover any common ground (the same tile, or one inside the other). */
function overlaps(a: TileAddress, b: TileAddress): boolean {
  const [lo, hi] = a.z <= b.z ? [a, b] : [b, a];
  const d = hi.z - lo.z;
  return hi.x >> d === lo.x && hi.y >> d === lo.y;
}

export class TileStreamer<T> {
  private readonly zooms: number[];
  private readonly limit: number;
  private held = new Map<string, StreamedTile<T> | null>();
  /** Recently arrived tiles outside the present set (insertion order = age), up to `cache`. */
  private readonly recent = new Map<string, StreamedTile<T> | null>();
  /** The tiles handed over last. */
  private shown: Array<StreamedTile<T>> = [];
  private partialTimer: ReturnType<typeof setTimeout> | undefined;
  /** E066b: the cover's keys now, and the cover tiles that have arrived. */
  private coverKeys = new Set<string>();
  private readonly coverHeld = new Map<string, StreamedTile<T>>();
  /** Loads asked for and not yet settled, queued or started. */
  private readonly inflight = new Map<string, Promise<Outcome<T>>>();
  /** E050: the job of each load in `inflight` (started ones have a controller). */
  private readonly jobs = new Map<string, Job<T>>();
  /** E050: keys of the present set (and of the staged first delivery while it is pending). */
  private presentKeys = new Set<string>();
  /** E050: when a prefetch last named each tile. */
  private readonly aheadNamed = new Map<string, number>();
  /** E050: loads cancelled so far (dropped from the queue, aborted after starting). */
  readonly cancelled = { queued: 0, started: 0 };
  /** Tiles whose last load failed every try: handed over as missing, never known, so the next set that wants them loads them again. */
  private readonly failed = new Set<string>();
  private generation = 0;
  private lastSignature = "";
  /** Whether any set has been handed over since the start or the last reset. */
  private delivered = false;

  constructor(private readonly opts: TileStreamerOptions<T>) {
    this.zooms = [...asIndex(opts.candidates).zooms];
    this.limit = opts.limit ?? 9;
  }

  /** Forget everything held (the consumer lost its copies, e.g. after a lost WebGL context); the next update reloads. */
  reset(): void {
    this.held = new Map();
    this.recent.clear();
    this.shown = [];
    this.lastSignature = "";
    this.delivered = false;
  }

  /** A tile that has arrived (held or recent), or undefined. */
  private known(k: string): StreamedTile<T> | null | undefined {
    if (this.failed.has(k)) return undefined;
    return this.held.has(k) ? this.held.get(k) : this.recent.get(k);
  }

  private remember(k: string, r: StreamedTile<T> | null): void {
    const max = this.opts.cache ?? 0;
    if (max <= 0 && !this.protectedKeys.has(k)) return;
    this.recent.delete(k);
    this.recent.set(k, r);
    this.trim();
  }

  /**
   * The oldest recent tiles go first beyond the cache size; tiles protected for a tour (E029) are kept besides and do not count. E043:
   * when they counted, a tour protecting more than `cache` tiles left no room at all, and a tile the look-ahead fetched was dropped as
   * soon as it arrived and fetched again half a second later.
   */
  private trim(): void {
    const max = this.opts.cache ?? 0;
    let free = 0;
    for (const k of this.recent.keys()) if (!this.protectedKeys.has(k)) free++;
    for (const old of [...this.recent.keys()]) {
      if (free <= max) break;
      if (!this.protectedKeys.has(old)) { this.recent.delete(old); free--; }
    }
  }

  private chosen: readonly TileAddress[] = [];
  /** E056: the tiles the last change of the selection asked for. */
  selection(): readonly TileAddress[] {
    return this.chosen;
  }

  /** E066b: the cover tiles that have arrived and still cover the view (draw them under the delivered set). */
  coverTiles(): Array<StreamedTile<T>> {
    return [...this.coverHeld.values()];
  }

  /** E066b: hand over on the timer that runs, whichever request an arrival belongs to (the delivered set is the latest wanted one). */
  private scheduleLive(): void {
    const every = this.opts.progressive;
    if (every === undefined || this.partialTimer !== undefined) return;
    this.partialTimer = setTimeout(() => {
      this.partialTimer = undefined;
      const now = this.chosen, keys = new Set(now.map(key));
      const set = this.partialOf(now);
      for (const [k, r] of this.held) if (!keys.has(k)) { this.remember(k, r); this.held.delete(k); } // out of the set: into the cache
      if (set.length === 0 && this.coverHeld.size === 0) return;
      this.shown = set;
      this.delivered = true;
      this.opts.onReady(set, now.length > 0 ? Math.max(...now.map((t) => t.z)) : 0);
    }, every);
  }

  /** E056: every tile held with its data, in the present set or kept after it. */
  residents(): Array<StreamedTile<T>> {
    const all = new Map<string, StreamedTile<T>>();
    for (const m of [this.recent, this.held]) for (const [k, r] of m) if (r) all.set(k, r);
    return [...all.values()];
  }

  /** Tiles kept besides the cache until `protect` is called again (E029: the tiles of a tour that is playing). */
  private protectedKeys = new Set<string>();
  protect(keys: Iterable<string>): void {
    this.protectedKeys = new Set(keys);
    this.trim();
    this.pump();
  }

  /** Whether a tile has arrived, is on its way, or neither (E029's scheduler). */
  state(k: string): "have" | "inflight" | "none" {
    return this.known(k) !== undefined ? "have" : this.inflight.has(k) ? "inflight" : "none";
  }

  /** Loads on their way: asked for and not arrived, queued (E050) or started. */
  get inflightCount(): number {
    return this.inflight.size;
  }

  /** Loads started and not arrived (E050; the same as `inflightCount` without `maxInflight`). */
  get activeCount(): number {
    let n = 0;
    for (const j of this.jobs.values()) if (j.controller && !j.controller.signal.aborted) n++;
    return n;
  }

  /** How long the oldest load on its way has waited since it was asked for (ms; 0 when none is). */
  oldestInflightMs(now: number = performance.now()): number {
    let oldest = Infinity;
    for (const j of this.jobs.values()) oldest = Math.min(oldest, j.since);
    return Number.isFinite(oldest) ? Math.max(0, now - oldest) : 0;
  }

  /** Start loading these tiles now (E029), whatever their number; held, recent and in-flight ones are skipped. */
  request(tiles: readonly TileAddress[]): void {
    for (const t of tiles) if (this.state(key(t)) === "none") void this.loadOne(t, Need.Route);
  }

  /** E050: whether anyone still wants a tile: the present set, a tour's protection, a prefetch in the last second. */
  private wanted(k: string, now: number): boolean {
    if (this.presentKeys.has(k) || this.protectedKeys.has(k)) return true;
    const named = this.aheadNamed.get(k);
    return named !== undefined && now - named <= AHEAD_KEEP_MS;
  }

  /**
   * E050: drop queued loads nobody wants, cancel started ones nobody wants while wanted ones wait for a slot (oldest first, with
   * `cancelStale`), then start queued loads, the view's first, while slots are free.
   */
  private pump(): void {
    const now = performance.now();
    for (const [k, t] of this.aheadNamed) if (now - t > AHEAD_KEEP_MS) this.aheadNamed.delete(k);
    const cap = this.opts.maxInflight;
    if (cap === undefined) return;
    const queued: Array<Job<T>> = [], stale: Array<Job<T>> = [];
    let active = 0;
    for (const [k, j] of this.jobs) {
      const keep = this.wanted(k, now);
      if (j.controller?.signal.aborted) continue; // cancelled, settling: its slot is free already
      if (j.controller) { active++; if (!keep) stale.push(j); }
      else if (keep) queued.push(j);
      else { this.cancelled.queued++; j.drop(); }
    }
    queued.sort((a, b) => a.need - b.need || (this.opts.coarseFirst ? a.tile.z - b.tile.z : 0) || a.since - b.since);
    const short = queued.length - (cap - active); // wanted loads that find no free slot
    if (this.opts.cancelStale && short > 0 && stale.length > 0) {
      stale.sort((a, b) => a.since - b.since);
      for (const j of stale.slice(0, short)) {
        this.cancelled.started++;
        j.controller!.abort();
        active--;
      }
    }
    for (const j of queued) {
      if (active >= cap) break;
      j.start();
      active++;
    }
  }

  /**
   * Start one load (or join the one in flight; a more urgent need moves a queued one up); the result is remembered as soon as it
   * arrives. With `maxInflight` it may wait in the queue first (E050).
   */
  private loadOne(t: TileAddress, need: Need = Need.View): Promise<Outcome<T>> {
    const k = key(t);
    const existing = this.inflight.get(k);
    // A load that was aborted may take a while to notice (a read that does not look at its signal): it resolves as cancelled, so
    // a caller who joined it would never get the tile (A to B and back to A: 0 of 6 delivered). Start a new load instead; the old
    // one settles without touching the new job (review B, F1).
    if (existing && !this.jobs.get(k)?.controller?.signal.aborted) {
      const j = this.jobs.get(k);
      if (j && need < j.need) j.need = need;
      return existing;
    }
    let resolveJob!: (r: Outcome<T>) => void;
    const p = new Promise<Outcome<T>>((r) => { resolveJob = r; });
    const settle = (): void => {
      if (this.jobs.get(k) === job) { this.inflight.delete(k); this.jobs.delete(k); }
      this.opts.onInflight?.(this.inflight.size);
    };
    // A load that fails (a reset connection, a server error) is tried again after each delay; after the last it counts as
    // missing for this set but is not remembered, so a later set asks again. 2026-11-30: a failed load stayed in flight as a
    // rejected promise, every set holding its tile was never handed over, and the frame renderer waited for it forever.
    // E050: a cancelled load is neither tried again nor remembered.
    const delays = this.opts.retryDelaysMs ?? [500, 1000, 2000, 4000];
    const run = (signal: AbortSignal): Promise<T | null | typeof FAILED | typeof CANCELLED> => {
      const attempt = (n: number): Promise<T | null | typeof FAILED | typeof CANCELLED> => this.opts.load(t, signal).catch((e: unknown) => {
        if (signal.aborted) return CANCELLED;
        if (n >= delays.length) { console.warn(`tile ${k}: load failed ${n + 1} times, left out of this set:`, e); return FAILED; }
        return new Promise<void>((r) => {
          const timer = setTimeout(r, delays[n]! * (0.5 + Math.random()));
          signal.addEventListener("abort", () => { clearTimeout(timer); r(); }, { once: true });
        }).then(() => (signal.aborted ? CANCELLED : attempt(n + 1)));
      }).then((data) => (signal.aborted ? CANCELLED : data));
      return attempt(0);
    };
    const job: Job<T> = {
      tile: t, need, since: performance.now(),
      start: () => {
        job.controller = new AbortController();
        this.failed.delete(k);
        void run(job.controller.signal).then((data) => {
          settle();
          if (data === CANCELLED) { resolveJob(CANCELLED); return; }
          if (data === FAILED) { this.failed.add(k); resolveJob(null); return; }
          const r = data === null ? null : { tile: t, data };
          this.remember(k, r);
          resolveJob(r);
        }).finally(() => this.pump());
      },
      drop: () => { settle(); resolveJob(CANCELLED); },
    };
    this.inflight.set(k, p);
    this.jobs.set(k, job);
    this.opts.onInflight?.(this.inflight.size);
    if (this.opts.maxInflight === undefined) job.start(); else this.pump();
    return p;
  }

  /** Fetch the tiles (reusing held, recent and in-flight ones); `arrived` is called once per tile as it becomes available. */
  private fetchSet(wanted: readonly TileAddress[], arrived?: () => void): Promise<Array<Outcome<T>>> {
    // E066a: asked for in the order they should start (a free slot is taken by the first asked), then collected in the set's own order.
    if (this.opts.coarseFirst) for (const t of [...wanted].sort((a, b) => a.z - b.z)) if (this.known(key(t)) === undefined) void this.loadOne(t);
    return Promise.all(wanted.map((t): Promise<Outcome<T>> => {
      const have = this.known(key(t));
      if (have !== undefined) { arrived?.(); return Promise.resolve(have); }
      return this.loadOne(t).then((r) => {
        if (r === CANCELLED) return r; // E050: only a set nobody wants any more loses a tile this way
        this.held.set(key(t), r); arrived?.(); return r; // held at once, for progressive delivery
      });
    }));
  }

  /** Load tiles ahead of need (e.g. where a camera tour is going), without showing them; at most `max` new loads. */
  prefetch(tiles: readonly TileAddress[], max = 8): number {
    let started = 0;
    const now = performance.now();
    for (const t of tiles) {
      if (started >= max) break;
      const k = key(t);
      if (this.known(k) !== undefined) continue;
      this.aheadNamed.set(k, now); // E050: wanted for a second; one already on its way stays wanted
      if (this.inflight.has(k)) continue;
      void this.loadOne(t, Need.Ahead);
      started++;
    }
    return started;
  }

  /** What to show while `wanted` is incomplete: its tiles that have arrived, and earlier tiles still covering ones that have not. */
  private partialOf(wanted: readonly TileAddress[]): Array<StreamedTile<T>> {
    const arrived: Array<StreamedTile<T>> = [];
    const pending: TileAddress[] = [];
    for (const t of wanted) {
      const r = this.known(key(t));
      if (r === undefined) pending.push(t);
      else if (r !== null) arrived.push(r);
    }
    const taken = new Set(arrived.map((r) => key(r.tile)));
    const keep = this.shown.filter((s) => !taken.has(key(s.tile)) && pending.some((t) => overlaps(s.tile, t)));
    return [...arrived, ...keep];
  }

  /**
   * Ask for the tiles of the zoom selected for `displayZoom` that intersect `bounds`; when there are more than `limit`,
   * keep those nearest to `centre` (the point the map looks at; default: the centre of `bounds`). True when the set asked for changed.
   */
  update(displayZoom: number, bounds: LngLatBoundsArray, centre?: LngLatArray): boolean {
    const wanted = this.opts.select
      ? this.opts.select(displayZoom, bounds)
      : viewTiles(this.opts.candidates, selectZoom(this.zooms, displayZoom), bounds, this.limit, centre);
    const zoom = this.opts.select ? Math.max(-Infinity, ...wanted.map((t) => t.z)) : selectZoom(this.zooms, displayZoom);
    const signature = wanted.map(key).join(",");
    if (signature === this.lastSignature) return false;
    this.lastSignature = signature;
    const generation = ++this.generation;
    this.presentKeys = new Set(wanted.map(key));
    if (this.opts.coverOf) {
      // E066b: the cover is asked for first and stays wanted (not cancelled, not evicted) while it covers what is wanted now.
      const cover = this.opts.coverOf(wanted);
      this.coverKeys = new Set(cover.map(key));
      for (const k of this.coverKeys) this.presentKeys.add(k);
      for (const k of [...this.coverHeld.keys()]) if (!this.coverKeys.has(k)) this.coverHeld.delete(k);
      for (const t of cover) {
        const k = key(t), have = this.known(k);
        if (have) this.coverHeld.set(k, have);
        else if (have === undefined && !this.inflight.has(k)) void this.loadOne(t, Need.Cover).then((r) => { if (r && r !== CANCELLED && this.coverKeys.has(k)) { this.coverHeld.set(k, r); this.scheduleLive(); } });
      }
    }
    this.chosen = wanted;
    // Tiles of earlier sets that this one does not want leave the held set now, into the cache. They used to stay until a set completed,
    // and with a camera that keeps moving no set does: 800 views held 803 tiles against a cache of 64 (review B, F5).
    for (const [k, r] of this.held) if (!this.presentKeys.has(k)) { this.remember(k, r); this.held.delete(k); }
    let done = 0;
    this.opts.onProgress?.({ zoom, wanted: wanted.length, done });

    // First delivery: the next coarser zoom of this view, if the target is still loading when it arrives.
    const stageZoom = this.opts.staged && !this.delivered ? Math.max(-Infinity, ...this.zooms.filter((z) => z < zoom)) : -Infinity;
    if (Number.isFinite(stageZoom)) {
      const stage = this.opts.select ? this.opts.select(displayZoom, bounds, stageZoom) : viewTiles(this.opts.candidates, stageZoom, bounds, this.limit, centre);
      for (const t of stage) this.presentKeys.add(key(t));
      void this.fetchSet(stage).then((results) => {
        if (results.includes(CANCELLED)) return; // superseded (E050)
        for (const [i, t] of stage.entries()) this.held.set(key(t), results[i] as StreamedTile<T> | null);
        if (generation !== this.generation || this.delivered) return; // superseded, or the target set got there first
        this.delivered = true;
        this.opts.onReady(results.filter((r): r is StreamedTile<T> => r !== null && r !== CANCELLED), stageZoom);
      });
    }

    const live = this.opts.liveDelivery === true;
    if (!live && this.partialTimer !== undefined) { clearTimeout(this.partialTimer); this.partialTimer = undefined; }
    void this.fetchSet(wanted, () => {
      const every = this.opts.progressive;
      if (live) {
        // E066: an arrival, whichever request asked for it, may be for the latest wanted set: hand it over on the timer that is running.
        if (generation === this.generation) this.opts.onProgress?.({ zoom, wanted: wanted.length, done: ++done });
        this.scheduleLive();
        return;
      }
      if (generation !== this.generation) return;
      this.opts.onProgress?.({ zoom, wanted: wanted.length, done: ++done });
      if (every !== undefined && done < wanted.length && this.partialTimer === undefined) {
        this.partialTimer = setTimeout(() => {
          this.partialTimer = undefined;
          if (generation !== this.generation) return;
          const set = this.partialOf(wanted);
          if (set.length === 0) return;
          this.shown = set;
          this.delivered = true;
          this.opts.onReady(set, zoom);
        }, every);
      }
    }).then((results) => {
      // A set with a cancelled tile was superseded (E050: only tiles nobody wants are cancelled); its other tiles are held already.
      if (generation !== this.generation || results.includes(CANCELLED)) return; // superseded: a newer request will deliver
      if (this.partialTimer !== undefined) { clearTimeout(this.partialTimer); this.partialTimer = undefined; }
      const next = new Map<string, StreamedTile<T> | null>();
      for (const [i, t] of wanted.entries()) next.set(key(t), results[i] as StreamedTile<T> | null);
      for (const [k, r] of this.held) if (!next.has(k)) this.remember(k, r); // tiles outside the new set leave the set, into the cache
      this.held = next;
      this.delivered = true;
      this.shown = results.filter((r): r is StreamedTile<T> => r !== null && r !== CANCELLED);
      this.opts.onReady(this.shown, zoom);
    });
    this.pump(); // E050: what the new set no longer wants leaves the queue; its own tiles go first
    return true;
  }
}
