/**
 * E054: the site's entry page (docs/index.html), made by the site build from the ledger of places (places.ts): one line on what this
 * is, one main button, and a card per published place (Japan, world, synthetic data folded). The viewer is viewer.html; an address
 * shared before the two were separate (`?fixture=…`, `#map=…`) is passed on to it unchanged. No DOM here.
 */
import { publishedPlaces, type Place, type PlaceGroup } from "./places.js";

/**
 * Whether an address of the entry page is meant for the viewer: a camera (`#map=`) or any query other than a sharer's tracking
 * parameters. Self-contained: the entry page carries its source.
 */
export function opensViewer(search: string, hash: string): boolean {
  if (/^#(.*&)?map=/.test(hash)) return true;
  return search.replace(/^\?/, "").split("&").some((p) => p !== "" && !/^(utm_[a-z]+|fbclid|gclid|mc_cid|mc_eid|ref)(=|$)/.test(p));
}

const esc = (s: string): string => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const GROUPS: ReadonlyArray<[PlaceGroup, string]> = [["japan", "Japan"], ["world", "World"]];

function card(p: Place): string {
  const view = `viewer.html?fixture=${p.id}`;
  const tours = [...(p.tour ? [{ tour: p.tour, label: p.tourLabel ?? "Play the camera tour", seconds: p.tourSeconds }] : []), ...(p.moreTours ?? [])];
  return `      <li class="card">
        <h3><a href="${view}">${esc(p.title)}</a></h3>
        <p>${esc(p.summary)}</p>${p.note ? `\n        <p class="note">${esc(p.note)}</p>` : ""}
        <p class="credit">${p.attribution}</p>${tours.map((t) => `\n        <p class="tour"><a href="${view}&amp;shots=${t.tour}">${esc(t.seconds === undefined ? t.label : `${t.label} (${t.seconds} s)`)}</a></p>`).join("")}
      </li>`;
}

export interface EntryOptions {
  /** The `<meta>` and `<link>` tags of the head (title, description, link preview), shared with the viewer. */
  head: string;
  /** The synthetic tilesets' ids. */
  synthetic: readonly string[];
  /** The main button's place. */
  main?: string;
}

export function entryHtml(places: readonly Place[], o: EntryOptions): string {
  const shown = publishedPlaces(places);
  const main = shown.find((p) => p.id === (o.main ?? "nagasaki")) ?? shown[0];
  const sections = GROUPS.map(([group, title]) => {
    const list = shown.filter((p) => p.group === group);
    return list.length === 0 ? "" : `    <h2>${title}</h2>\n    <ul class="cards">\n${list.map(card).join("\n")}\n    </ul>\n`;
  }).join("");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <script>
      // An address shared when the viewer was this page (?fixture=, #map=) goes to the viewer unchanged.
      ${opensViewer.toString().replace(/\n/g, "\n      ")}
      if (opensViewer(location.search, location.hash)) location.replace("viewer.html" + location.search + location.hash);
    </script>
${o.head}
    <style>
      :root { color-scheme: dark; font: 16px/1.6 system-ui, sans-serif; }
      body { margin: 0; min-height: 100vh; color: #eef0ea; background: radial-gradient(ellipse at 80% 0%, #5a4326 0, transparent 40%), #141917; }
      main { max-width: 860px; margin: 0 auto; padding: 9vh 16px 48px; }
      h1 { margin: 0; font-size: clamp(40px, 9vw, 68px); line-height: 1; letter-spacing: -0.04em; }
      .lead { max-width: 40em; margin: 16px 0 0; font-size: clamp(17px, 2.6vw, 21px); color: #f0c27f; }
      .main { display: inline-block; margin: 26px 0 14px; padding: 12px 22px; border-radius: 9px; background: #eab969; color: #17190f; font-weight: 700; text-decoration: none; }
      .main:hover { background: #ffdc97; }
      h2 { margin: 30px 0 10px; font-size: 15px; letter-spacing: 0.12em; text-transform: uppercase; color: #aeb9b0; }
      .cards { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); }
      .card { padding: 14px 16px; border: 1px solid #ffffff22; border-radius: 10px; background: #ffffff0a; }
      .card h3 { margin: 0 0 4px; font-size: 19px; }
      .card p { margin: 6px 0 0; font-size: 14px; color: #cfd5cd; }
      .card .credit { font-size: 11px; line-height: 1.45; color: #98a39a; overflow-wrap: anywhere; }
      .card .note { color: #f0c27f; font-size: 13px; }
      a { color: #f0c27f; }
      details { margin-top: 30px; }
      summary { cursor: pointer; color: #aeb9b0; }
      details a { margin-right: 14px; }
      footer { margin-top: 40px; padding-top: 14px; border-top: 1px solid #ffffff1c; font-size: 12px; color: #98a39a; }
    </style>
  </head>
  <body>
  <main>
    <h1>Dorayaki</h1>
    <p class="lead">Real places as Gaussian splats, carried in ordinary map tiles.</p>
${main ? `    <a class="main" href="viewer.html?fixture=${main.id}">Open ${esc(main.title)}</a>\n` : ""}${sections}    <details>
      <summary>Synthetic data</summary>
      <p>Test shapes generated from source code: ${o.synthetic.map((id) => `<a href="viewer.html?fixture=${id}">${esc(id)}</a>`).join("")}</p>
    </details>
    <footer>An experiment, not a standard · <a href="https://github.com/dwg7/dorayaki">source code and experiment records</a></footer>
  </main>
  </body>
</html>
`;
}
