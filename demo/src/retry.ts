/**
 * Review B, F7: the page's first fetch (a TileJSON, a PMTiles header, an EqualTiles catalog) had no retry and no message: one failed
 * request and the page showed nothing. `withRetries` tries again after each delay; `showStartupError` says what failed, on the page.
 */
export async function withRetries<T>(run: () => Promise<T>, delaysMs: readonly number[] = [500, 1500, 4000], wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<T> {
  for (let n = 0; ; n++) {
    try {
      return await run();
    } catch (e) {
      if (n >= delaysMs.length) throw e;
      console.warn(`startup fetch failed (${e instanceof Error ? e.message : String(e)}), trying again in ${delaysMs[n]} ms`);
      await wait(delaysMs[n]! * (0.75 + Math.random() * 0.5));
    }
  }
}

/** A line on the page, so that a failed start is not a blank map. */
export function showStartupError(what: string, e: unknown): void {
  const el = document.createElement("div");
  el.setAttribute("role", "alert");
  el.style.cssText = "position:fixed;left:50%;top:40%;transform:translateX(-50%);z-index:10;max-width:80vw;padding:12px 16px;background:#300;color:#fff;font:14px system-ui;border-radius:6px";
  el.textContent = `${what}: ${e instanceof Error ? e.message : String(e)}. Reload the page to try again.`;
  document.body.append(el);
}
