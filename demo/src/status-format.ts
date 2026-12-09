/**
 * What is left of the panel's status figures: the tour control's waiting state (E029). The tile figures themselves
 * (loaded, drawn, waiting) are no longer this page's: michiyuki's TileControl on the map shows the tiles on their
 * way, and the streamer reports its count to it from main.ts.
 */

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
