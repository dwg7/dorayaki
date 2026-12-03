/**
 * E054: the viewer's small foldable panel on the map: what one is looking at, its credit, that the address keeps the view, and the
 * way back to the places (on the site). Folded or not is remembered per viewer; folded at first on a narrow screen.
 */
import type { Place } from "./places.js";

const CSS = `
#ui-place { position: absolute; z-index: 2; top: 10px; left: 10px; max-width: min(300px, calc(100% - 70px)); max-height: 60%; overflow: auto;
  padding: 5px 10px; border: 1px solid var(--ui-border-float); border-radius: 8px; background: var(--ui-pane-float);
  -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); font-size: 12px; line-height: 1.45; }
#ui-shell.float #ui-place { left: calc(var(--ui-left) + 10px); max-width: min(300px, calc(100% - var(--ui-left) - 70px)); }
#ui-place summary { cursor: pointer; font-weight: 600; font-size: 13px; }
#ui-place p { margin: 6px 0 2px; }
#ui-place .credit { font-size: 11px; color: var(--ui-soft); overflow-wrap: anywhere; }
#ui-place .note { color: #d98a14; }
`;
const KEY = "dorayaki.place-panel";

export interface PlacePanelOptions {
  /** The address of the places page, relative to the viewer (the site's); without it no link (the dev page). */
  entry?: string;
}

/** Adds the panel to `host` (the element holding the map). */
export function mountPlacePanel(host: HTMLElement, place: Pick<Place, "title" | "summary" | "attribution" | "note">, o: PlacePanelOptions = {}): void {
  document.head.append(Object.assign(document.createElement("style"), { textContent: CSS }));
  const box = Object.assign(document.createElement("details"), { id: "ui-place" });
  let stored: string | null = null;
  try { stored = localStorage.getItem(KEY); } catch { /* a convenience */ }
  box.open = stored === null ? !window.matchMedia("(max-width: 700px)").matches : stored === "open";
  box.addEventListener("toggle", () => { try { localStorage.setItem(KEY, box.open ? "open" : "closed"); } catch { /* a convenience */ } });
  const add = <K extends keyof HTMLElementTagNameMap>(tag: K, text: string, className = ""): HTMLElementTagNameMap[K] => {
    const e = Object.assign(document.createElement(tag), { textContent: text, className });
    box.append(e);
    return e;
  };
  add("summary", place.title);
  add("p", place.summary);
  if (place.note) add("p", place.note, "note");
  if (place.attribution) add("p", "", "credit").innerHTML = place.attribution; // HTML from the ledger only (places.ts)
  add("p", "The address keeps this view: copy it to share it.", "credit");
  if (o.entry) add("p", "").append(Object.assign(document.createElement("a"), { href: o.entry, textContent: "All places" }));
  host.append(box);
}
