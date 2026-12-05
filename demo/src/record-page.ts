/**
 * `?record=1` (documents/recording.md): the page side of field-record.ts. It times animation frames in which the map redrew, takes
 * a sample every second, notes lost WebGL contexts and hidden tabs, counts the requests the map says it will make, and adds the one
 * button that saves everything as a JSON file on the user's machine. It sends nothing and changes nothing that is drawn or chosen.
 */
import type { Map as MapLibreMap } from "maplibre-gl";
import { resourceKind, type FieldRecord } from "./field-record.js";

export interface RecordPage {
  map: MapLibreMap;
  splatMarks: readonly string[];
  /** The conditions a frame is counted under, e.g. `hand-terrain`. */
  group(): string;
  /** What is drawn, held and asked for now. */
  sample(): Record<string, unknown>;
  /** The machine and the page's settings, read when saving. */
  info(): Record<string, unknown>;
  /** More for the summary, read when saving. */
  extra(): Record<string, unknown>;
}

export function attachRecorder(record: FieldRecord, page: RecordPage): void {
  const { map } = page;
  let drawn = false, last = 0;
  map.on("render", () => { drawn = true; });
  const tick = (now: number): void => {
    // Only intervals in which the map redrew say how long a frame takes; a still map, or a tab coming back, would add idle time.
    if (drawn && last > 0 && now - last < 1000 && document.visibilityState === "visible") record.frame(now - last, page.group());
    drawn = false;
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  map.on("webglcontextlost", () => record.event(performance.now(), "webglcontextlost"));
  map.on("webglcontextrestored", () => record.event(performance.now(), "webglcontextrestored"));
  document.addEventListener("visibilitychange", () => record.event(performance.now(), document.visibilityState));
  // Returning nothing leaves every request as it is.
  map.setTransformRequest((url) => { record.mapRequest(resourceKind(url, page.splatMarks)); return undefined; });

  const button = document.createElement("button");
  button.type = "button";
  button.id = "save-record";
  button.style.cssText = "position:fixed;right:52px;top:10px;z-index:1000;padding:8px 14px;font:600 13px system-ui,sans-serif;color:#fff;background:#b3261e;border:0;border-radius:6px;cursor:pointer";
  button.textContent = "Save record";
  document.body.append(button);
  const started = performance.now();
  setInterval(() => {
    record.second({ ms: Math.round(performance.now()), ...page.sample() });
    const s = Math.round((performance.now() - started) / 1000);
    button.textContent = `Save record (${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")})`;
  }, 1000);
  button.addEventListener("click", () => {
    const at = new Date();
    const file = {
      format: "dorayaki-field-record-1",
      savedAt: at.toISOString(),
      seconds: Math.round(performance.now() / 1000),
      info: page.info(),
      summary: { ...record.summary(), ...page.extra() },
      samples: record.seconds,
      tileRequests: record.requests,
      events: record.events,
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
    link.download = `dorayaki-record-${at.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-")}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
  });
}
