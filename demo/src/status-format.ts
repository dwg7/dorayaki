/**
 * The panel's status figures in a bounded width, so the panel keeps its size while a tour plays (the old free-text line
 * grew and shrank with every set, and the panel flickered). No DOM here: the cells are laid out by main.ts in a grid with
 * tabular figures.
 */

/** Megabytes with one decimal: "21.9 MB". At most 8 characters up to 9,999.9 MB. */
export function formatMegabytes(bytes: number): string {
  return `${(bytes / 1e6).toFixed(1)} MB`;
}

/** Splat counts in three significant figures or so: "842", "35.1 k", "1.83 M". At most 7 characters below 1,000 M. */
export function formatSplats(n: number): string {
  if (n < 1e3) return String(Math.round(n));
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e5 ? 1 : 0)} k`;
  return `${(n / 1e6).toFixed(n < 1e8 ? 2 : 0)} M`;
}

/**
 * E029: the control's state while the tour's tiles are fetched before it plays (michiyuki's `host` state, which its own control no
 * longer knows by name). The rate is unsteady in the first seconds (the first bytes wait for the first responses): no estimate before
 * 4 s. `wait` is the estimated seconds still to wait (Infinity: no rate yet).
 */
export function bufferingState(elapsed: number, wait: number): { kind: "host"; text: string; button: "Stop"; busy: true; title: string } {
  const known = Number.isFinite(wait) && elapsed >= 4;
  const left = !known ? "measuring the line" : wait > 60 ? "more than a minute" : `about ${Math.max(1, Math.ceil(wait))} s more`;
  return { kind: "host", text: `Loading tiles before the tour · ${Math.floor(elapsed)} s, ${left}`, button: "Stop", busy: true, title: "Waiting for the tour's tiles before playing (E029)" };
}

/** Tile counts: "15 tiles", "1 tile". */
export function formatTiles(n: number): string {
  return `${n} ${n === 1 ? "tile" : "tiles"}`;
}
