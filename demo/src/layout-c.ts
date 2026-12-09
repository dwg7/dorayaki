/**
 * Layout C (the default since 2026-11-29, `?ui=panel` for the old panel; proposed 2026-11-28 with hfu, after Open MCT, built by hand first):
 * the left column holds the controls, the bottom holds one display, and the item chosen on the left decides which display the
 * bottom shows. By default the map is the whole window's background and the two panes float over it, translucent (`?float=0`: the
 * grid, the map only in what is left). On a narrow screen the left column becomes a row of
 * icons at the top and the chosen item's controls move into the bottom sheet, above its display.
 *
 * This module only moves the page's existing elements (they keep their ids, so main.ts is unchanged apart from where the tour
 * control is mounted) into a new shell. Items: Data (tilesets), Look (drawing), Tour (camera tour), Free (the camera by hand),
 * Tiles (what is loaded). `?view=<item>` picks the first one.
 */

export type ViewKey = "data" | "look" | "tour" | "free" | "tiles";

interface Item { key: ViewKey; icon: string; label: string; group: string; controls: HTMLElement; display: HTMLElement }

/** The bottom's three heights (px): closed (only its handle), a thin strip (the display's first line), and standard. */
const HEIGHTS = { closed: 14, thin: 34, standard: 146 } as const;
type Height = keyof typeof HEIGHTS;
const NARROW = "(max-width: 700px)";

const CSS = `
html, body { height: 100%; margin: 0; }
/* Colours as tokens: light by default, dark (\`.dark\`) with the dark basemap (hfu, 2026-11-29: bvmap-nightsky wants white on black). */
#ui-shell { --ui-fg: #2a2a28; --ui-strong: #1f1f1d; --ui-soft: #5d5c56; --ui-muted: #8a887f; --ui-pane: #f4f3ef; --ui-sheet: #fff;
  --ui-pane-float: rgba(244, 243, 239, 0.62); --ui-sheet-float: rgba(255, 255, 255, 0.62); --ui-border: #dcdad3; --ui-rule: #e4e2db;
  --ui-border-float: rgba(0, 0, 0, 0.12); --ui-hover: rgba(0, 0, 0, 0.05); --ui-current: rgba(0, 0, 0, 0.09); --ui-btn: #fff;
  --ui-btn-border: #c9c7bf; --ui-track: rgba(0, 0, 0, 0.08); --ui-link: #1a5fb4; color-scheme: light; }
#ui-shell.dark { --ui-fg: #dfe3dc; --ui-strong: #fff; --ui-soft: #c2c8c0; --ui-muted: #8e978f; --ui-pane: #1c211e; --ui-sheet: #181c1a;
  --ui-pane-float: rgba(20, 24, 22, 0.66); --ui-sheet-float: rgba(16, 19, 17, 0.66); --ui-border: #2f3632; --ui-rule: #2a302c;
  --ui-border-float: rgba(255, 255, 255, 0.10); --ui-hover: rgba(255, 255, 255, 0.07); --ui-current: rgba(255, 255, 255, 0.14);
  --ui-btn: rgba(255, 255, 255, 0.08); --ui-btn-border: rgba(255, 255, 255, 0.22); --ui-track: rgba(255, 255, 255, 0.14); --ui-link: #9cc4ff; color-scheme: dark; }
#ui-shell { position: fixed; inset: 0; display: grid; grid-template-columns: var(--ui-left) minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) var(--ui-bottom);
  font: 13px/1.45 system-ui, sans-serif; color: var(--ui-fg); background: var(--ui-pane); --ui-left: 196px; --ui-bottom: ${HEIGHTS.standard}px; }
#ui-shell a { color: var(--ui-link); }
#ui-shell #status-bar, #ui-shell #queue-bar { background: var(--ui-track); }
/* MapLibre's own controls in the same colours. */
#ui-shell.dark .maplibregl-ctrl-group { background: var(--ui-pane-float); -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
#ui-shell.dark .maplibregl-ctrl-group button + button { border-top-color: var(--ui-border-float); }
#ui-shell.dark .maplibregl-ctrl-icon { filter: invert(1); }
#ui-shell.dark .maplibregl-ctrl-attrib { background: var(--ui-sheet-float); color: var(--ui-soft); }
#ui-shell.dark .maplibregl-ctrl-attrib a { color: var(--ui-soft); }
#ui-shell.dark .maplibregl-ctrl-attrib-button { filter: invert(1); }
#ui-shell.icons { --ui-left: 44px; }
#ui-left { grid-row: 1 / 3; grid-column: 1; display: flex; flex-direction: column; border-right: 1px solid var(--ui-border); background: var(--ui-pane); min-height: 0; }
#ui-head { display: flex; align-items: center; justify-content: space-between; padding: 8px 8px 6px 12px; }
#ui-head b { font-weight: 600; }
/* The title is a link back to the site's front page; it keeps the head's own colour and no underline, so it reads as the title. */
#ui-head a { color: inherit; text-decoration: none; }
#ui-about { padding: 0 12px 6px; font-size: 11px; line-height: 1.35; color: var(--ui-muted); }
#ui-shell.icons #ui-head b, #ui-shell.icons #ui-about, #ui-shell.icons .ui-label, #ui-shell.icons .ui-group, #ui-shell.icons #ui-controls { display: none; }
#ui-shell.icons #ui-head { justify-content: center; padding: 8px 0 6px; }
.ui-btn { font: inherit; border: 1px solid var(--ui-btn-border); background: var(--ui-btn); border-radius: 5px; padding: 1px 7px; cursor: pointer; color: inherit; }
#ui-nav { display: flex; flex-direction: column; gap: 1px; padding: 0 6px; }
.ui-group { font-size: 11px; color: var(--ui-muted); margin: 8px 8px 2px; }
.ui-item { display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 6px; cursor: pointer; border: 0; background: none; font: inherit; color: var(--ui-soft); text-align: left; }
.ui-item:hover { background: var(--ui-hover); }
.ui-item[aria-current="true"] { background: var(--ui-current); color: var(--ui-strong); }
.ui-icon { width: 18px; text-align: center; font-size: 14px; }
#ui-controls { flex: 1; overflow: auto; padding: 8px 12px 12px; border-top: 1px solid var(--ui-rule); margin-top: 8px; }
#ui-controls label { display: block; margin: 3px 0; }
#ui-controls select { font: inherit; }
#ui-main { grid-row: 1; grid-column: 2; position: relative; min-width: 0; min-height: 0; }
#ui-main #map { position: absolute; inset: 0; height: auto; }
#ui-bottom { grid-row: 2; grid-column: 2; position: relative; background: var(--ui-sheet); border-top: 1px solid var(--ui-border); overflow: hidden; display: flex; flex-direction: column; }
/* hfu (2026-11-29): the bottom pane's button as large as the left pane's (the same .ui-btn, the same chevron turned down or up). */
#ui-handle { position: absolute; right: 8px; top: 6px; z-index: 1; }
#ui-handle span { display: inline-block; transform: rotate(90deg); }
#ui-handle.up span { transform: rotate(-90deg); }
#ui-display { flex: 1; overflow: auto; padding: 6px 36px 8px 12px; min-height: 0; }
.ui-title { font-weight: 600; margin-bottom: 3px; }
.ui-hint { color: var(--ui-muted); font-size: 12px; }
.ui-num { font-variant-numeric: tabular-nums; }
.ui-gap { margin-top: 8px; }
#legend:empty::before { content: "Colors as stored in the tiles."; color: var(--ui-muted); }
/* Floating (hfu, 2026-11-29; the default with layout C, \`?float=0\` for the grid): the map is the whole window's background, the left
   and bottom panes lie over it, translucent, and MapLibre's corner controls stay clear of them. */
@media not ${NARROW} {
  #ui-shell.float #ui-main { grid-row: 1 / 3; grid-column: 1 / 3; z-index: 0; }
  #ui-shell.float #ui-left, #ui-shell.float #ui-bottom { z-index: 1; -webkit-backdrop-filter: blur(12px) saturate(1.2); backdrop-filter: blur(12px) saturate(1.2); }
  #ui-shell.float #ui-left { background: var(--ui-pane-float); border-right-color: var(--ui-border-float); }
  #ui-shell.float #ui-bottom { background: var(--ui-sheet-float); border-top-color: var(--ui-border-float); }
  #ui-shell.float .maplibregl-ctrl-top-left, #ui-shell.float .maplibregl-ctrl-bottom-left { left: var(--ui-left); }
  #ui-shell.float .maplibregl-ctrl-bottom-left, #ui-shell.float .maplibregl-ctrl-bottom-right { bottom: var(--ui-bottom); }
}
@media ${NARROW} {
  #ui-shell, #ui-shell.icons { grid-template-columns: minmax(0, 1fr); grid-template-rows: 40px minmax(0, 1fr) var(--ui-bottom); --ui-left: 0px; }
  #ui-left { grid-row: 1; grid-column: 1; flex-direction: row; border-right: 0; border-bottom: 1px solid var(--ui-border); align-items: center; }
  #ui-head, #ui-about { display: none; }
  #ui-nav { flex-direction: row; flex: 1; justify-content: space-around; padding: 0 4px; }
  .ui-group, .ui-label { display: none; }
  .ui-item { padding: 6px 10px; }
  #ui-main { grid-row: 2; grid-column: 1; }
  #ui-bottom { grid-row: 3; grid-column: 1; border-top-left-radius: 12px; border-top-right-radius: 12px; overflow-y: auto; }
  #ui-bottom #ui-display { flex: none; overflow: visible; }
  #ui-bottom #ui-controls { flex: none; border-top: 0; margin: 0; padding: 6px 36px 0 12px; overflow: visible; }
}
`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: Array<Node | string>): HTMLElementTagNameMap[K] => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
const byId = (id: string): HTMLElement | null => document.getElementById(id);

export interface LayoutC {
  /** Puts the tour control's buttons on the left (Tour) and its status and bar in the bottom; shows the Tour item. */
  mountTour(parts: { controls: HTMLElement; display: HTMLElement }): void;
  /** Gives the layout the map: it resizes the map when the panes change and shows the camera under Free. */
  attachMap(map: LayoutMap): void;
  /** Text for the Data display (for example the TileJSON's attribution, once it is known). */
  setData(lines: string[]): void;
}

/** What the layout needs of the MapLibre map. */
export interface LayoutMap {
  resize(): unknown;
  on(type: "move", listener: () => void): unknown;
  getZoom(): number; getPitch(): number; getBearing(): number; getCenter(): { lng: number; lat: number };
  resetNorthPitch(): unknown;
}

/** Builds layout C from the page's elements (call before the map is created, so the map starts at its final size). */
export function applyLayoutC(tileset: string): LayoutC {
  document.head.append(el("style", { textContent: CSS }));
  const mapEl = byId("map")!;
  const panel = byId("panel")!;

  // Data: the tileset links, one per line.
  const fixtures = byId("fixture")!;
  const dataList = el("div");
  for (const n of [...fixtures.childNodes]) if (n.nodeType === Node.ELEMENT_NODE) dataList.append(el("div", {}, n));
  const dataDisplay = el("div", {}, el("div", { className: "ui-title", textContent: tileset }));
  const dataLines = el("div", { className: "ui-hint" });
  dataDisplay.append(dataLines);

  // Look: the drawing switches and the look parameters (the details element opened, its summary hidden).
  const look = el("div");
  for (const id of ["depth", "hideveg", "colormode"]) { const label = byId(id)?.closest("label"); if (label) look.append(label); }
  const tune = byId("tune") as HTMLDetailsElement | null;
  if (tune) { tune.querySelector("summary")?.remove(); look.append(el("div", { className: "ui-gap" }, ...tune.childNodes)); tune.remove(); }
  const legend = byId("legend") ?? el("div", { id: "legend" });
  const lookDisplay = el("div", {}, el("div", { className: "ui-title", textContent: "Look" }), legend);

  // Tiles: the status grid and its bar.
  const tilesDisplay = el("div", {}, el("div", { className: "ui-title", textContent: "Tiles" }));
  for (const id of ["status", "status-bar", "queue", "queue-bar"]) { const e = byId(id); if (e) tilesDisplay.append(e); }
  const tilesControls = el("div", { className: "ui-hint", textContent: "What the layer holds and what the last frame drew, by zoom." });

  // Free: hints and a reset; the bottom shows the camera.
  const camText = el("div", { className: "ui-num" });
  const freeDisplay = el("div", {}, el("div", { className: "ui-title", textContent: "Camera" }), camText);
  const resetBtn = el("button", { className: "ui-btn", type: "button", textContent: "Reset north and pitch" });
  const freeControls = el("div", {}, el("div", { className: "ui-hint", textContent: "Drag to move, wheel to zoom, Ctrl or right drag to rotate and pitch." }), el("div", { className: "ui-gap" }, resetBtn));

  // Tour: filled by mountTour.
  const tourControls = el("div");
  const tourDisplay = el("div");

  const items: Item[] = [
    { key: "data", icon: "▤", label: "Data", group: "View", controls: dataList, display: dataDisplay },
    { key: "look", icon: "◐", label: "Look", group: "View", controls: look, display: lookDisplay },
    { key: "tour", icon: "➤", label: "Tour", group: "Move", controls: tourControls, display: tourDisplay },
    { key: "free", icon: "✥", label: "Free", group: "Move", controls: freeControls, display: freeDisplay },
    { key: "tiles", icon: "▦", label: "Tiles", group: "Check", controls: tilesControls, display: tilesDisplay },
  ];

  // The shell.
  const shell = el("div", { id: "ui-shell" });
  const params = new URLSearchParams(location.search);
  if (params.get("float") !== "0") shell.classList.add("float");
  // Dark with the dark basemap (the default, bvmap-nightsky), light with bvmap-starlight; `?theme=light|dark` overrides.
  const theme = params.get("theme") ?? (params.get("basemap") === "starlight" ? "light" : "dark");
  if (theme === "dark") shell.classList.add("dark");
  const nav = el("nav", { id: "ui-nav" });
  const controls = el("div", { id: "ui-controls" });
  const collapse = el("button", { className: "ui-btn", type: "button", title: "Icons only", textContent: "‹" });
  // One line on what this is, for a visitor who came by a shared link (the place itself: place-panel.ts).
  const about = el("div", { id: "ui-about" }, "Gaussian splats in ordinary map tiles, an experiment · ", el("a", { href: "https://github.com/dwg7/dorayaki", textContent: "source" }));
  const left = el("div", { id: "ui-left" }, el("div", { id: "ui-head" }, el("a", { href: "https://dwg7.unopengis.org/dorayaki/" }, el("b", { textContent: "Dorayaki" })), collapse), about, nav, controls);
  const main = el("div", { id: "ui-main" }, mapEl);
  const display = el("div", { id: "ui-display" });
  const handle = el("button", { id: "ui-handle", className: "ui-btn", type: "button" }, el("span", { textContent: "›" }));
  const bottom = el("div", { id: "ui-bottom" }, handle, display);
  shell.append(left, main, bottom);
  panel.remove();
  document.body.prepend(shell);

  let map: LayoutMap | undefined;
  const resize = (): void => { map?.resize(); };

  // Items on the left; the chosen one fills the controls pane and the bottom.
  const buttons = new Map<ViewKey, HTMLButtonElement>();
  let group = "";
  for (const it of items) {
    if (it.group !== group) { group = it.group; nav.append(el("div", { className: "ui-group", textContent: group })); }
    const b = el("button", { className: "ui-item", type: "button", title: it.label }, el("span", { className: "ui-icon", textContent: it.icon }), el("span", { className: "ui-label", textContent: it.label }));
    b.setAttribute("aria-label", it.label);
    b.addEventListener("click", () => choose(it.key, true));
    buttons.set(it.key, b);
    nav.append(b);
  }
  for (const it of items) { controls.append(it.controls); display.append(it.display); }
  let current: ViewKey = "tiles";
  let refreshCamera = (): void => {};
  const choose = (key: ViewKey, byUser = false): void => {
    const it = items.find((i) => i.key === key)!;
    current = key;
    for (const [k, b] of buttons) b.setAttribute("aria-current", String(k === key));
    // Every item's parts stay in the document (main.ts finds them by id); only the chosen one is shown.
    for (const i of items) { i.controls.hidden = i !== it; i.display.hidden = i !== it; }
    if (key === "free") refreshCamera();
    if (byUser && shell.classList.contains("icons")) { shell.classList.remove("icons"); resize(); }
    if (byUser && height === "closed") setHeight("standard");
    try { const u = new URL(location.href); u.searchParams.set("view", key); history.replaceState(history.state, "", u); } catch { /* the address is a convenience */ }
  };

  // The bottom's heights: standard -> thin -> closed -> standard.
  let height: Height = "standard";
  const setHeight = (h: Height): void => {
    height = h;
    shell.style.setProperty("--ui-bottom", `${HEIGHTS[h]}px`);
    // The same chevron as the left pane's button, turned to point the way the pane will go.
    handle.classList.toggle("up", h === "closed");
    handle.title = h === "standard" ? "Thinner" : h === "thin" ? "Close" : "Open";
    handle.setAttribute("aria-label", handle.title);
    resize();
  };
  handle.addEventListener("click", () => setHeight(height === "standard" ? "thin" : height === "thin" ? "closed" : "standard"));
  setHeight("standard");

  collapse.addEventListener("click", () => {
    const icons = shell.classList.toggle("icons");
    collapse.textContent = icons ? "›" : "‹";
    collapse.title = icons ? "Labels" : "Icons only";
    resize();
  });

  // Narrow screens: the controls pane goes into the bottom sheet, above the display.
  const narrow = window.matchMedia(NARROW);
  const place = (): void => {
    if (narrow.matches) bottom.insertBefore(controls, display); else left.append(controls);
    resize();
  };
  narrow.addEventListener("change", place);
  place();

  buttons.get("tour")!.style.display = "none"; // until a tour is mounted (`hidden` loses to the item's display: flex)
  const asked = new URLSearchParams(location.search).get("view");
  const valid = (k: string | null): k is ViewKey => items.some((i) => i.key === k);
  choose(valid(asked) && asked !== "tour" ? asked : "tiles");

  return {
    mountTour(parts) {
      tourControls.replaceChildren(parts.controls);
      tourDisplay.replaceChildren(el("div", { className: "ui-title", textContent: "Camera tour" }), parts.display);
      buttons.get("tour")!.style.display = "";
      if (!valid(asked) || asked === "tour") choose("tour");
    },
    attachMap(m) {
      map = m;
      const show = (): void => {
        const c = m.getCenter();
        camText.textContent = `zoom ${m.getZoom().toFixed(2)} · pitch ${m.getPitch().toFixed(0)}° · bearing ${m.getBearing().toFixed(0)}° · ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}`;
      };
      refreshCamera = show;
      m.on("move", () => { if (current === "free") show(); });
      resetBtn.addEventListener("click", () => m.resetNorthPitch());
      // The compact attribution opens itself at first; close it so the long source line does not cover the map.
      setTimeout(() => document.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show")?.classList.remove("maplibregl-compact-show"), 1500);
      show();
      resize();
    },
    setData(lines) { dataLines.replaceChildren(...lines.map((t) => el("div", { textContent: t }))); },
  };
}
