/**
 * E054: the site's entry page (docs/index.html), made by the site build from the ledger of places (places.ts): one line on what this
 * is, a picture with the main button, the tours, a card per place (Japan, world; variants as links on the card; early and synthetic
 * data folded) and every credit in full. The pictures are demo/thumbs (scripts/thumbs.mjs). The viewer is viewer.html; an address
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

const viewOf = (p: Place): string => `viewer.html?fixture=${p.id}`;
const picture = (name: string, alt: string): string => `<img src="thumbs/${name}.jpg" width="640" height="400" loading="lazy" alt="${esc(alt)}" />`;
/** The name of a tour's picture: `thumbs/tour-<name>.jpg` (scripts/thumbs.mjs). */
export const tourName = (tour: string): string => /\/tours\/([^/]+)\//.exec(tour)?.[1] ?? tour;

export interface Tour { place: Place; tour: string; title: string; seconds?: number | undefined }

/** The tours of the listed places, each script once (a variant that plays the same one does not repeat it). */
export function toursOf(places: readonly Place[]): Tour[] {
  const seen = new Set<string>();
  return places.flatMap((place) => [...(place.tour ? [{ tour: place.tour, label: place.tourLabel, seconds: place.tourSeconds }] : []), ...(place.moreTours ?? [])]
    .filter((t) => !seen.has(t.tour) && seen.add(t.tour))
    .map((t) => ({ place, tour: t.tour, title: (t.label ?? place.title).replace(/^Play the (tour|movie): /, ""), seconds: t.seconds })));
}

const length = (seconds: number | undefined): string => (seconds === undefined ? "" : seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`);

function tourCard(t: Tour): string {
  const meta = [t.place.title, length(t.seconds)].filter((m) => m !== "").join(" · ");
  return `      <li class="card"><a class="tour" href="${viewOf(t.place)}&amp;shots=${t.tour}">${picture(`tour-${tourName(t.tour)}`, t.title)}<strong>${esc(t.title)}</strong><span>${esc(meta)}</span></a></li>`;
}

function card(p: Place, variants: readonly Place[]): string {
  const also = variants.length === 0 ? "" : `\n        <p class="also">Also: ${variants.map((v) => `<a href="${viewOf(v)}">${esc(v.variantLabel ?? v.title)}</a>`).join(" · ")}</p>`;
  const note = p.note ? `\n        <details class="about"><summary>About this data</summary><p>${esc(p.note)}</p></details>` : "";
  return `      <li class="card">
        <a href="${viewOf(p)}">${picture(p.id, p.title)}<h3>${esc(p.title)}</h3></a>
        <p>${esc(p.summary)}</p>${also}
        <p class="credit">${esc(p.source ?? "")}</p>${note}
      </li>`;
}

/** Every credit in full, once, with the places that carry it. */
function sources(places: readonly Place[]): string {
  const by = new Map<string, string[]>();
  for (const p of places) by.set(p.attribution, [...(by.get(p.attribution) ?? []), p.title]);
  return [...by].map(([credit, titles]) => `      <p><b>${esc(titles.join(", "))}</b><br />${credit}</p>`).join("\n");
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
  const tours = toursOf(shown);
  const early = shown.filter((p) => p.early);
  const sections = GROUPS.map(([group, title]) => {
    const list = shown.filter((p) => p.group === group && !p.variantOf && !p.early);
    return list.length === 0 ? "" : `    <h2>${title}</h2>\n    <ul class="cards">\n${list.map((p) => card(p, shown.filter((v) => v.variantOf === p.id))).join("\n")}\n    </ul>\n`;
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
      body { margin: 0; min-height: 100vh; color: #eef0ea; background: #141917; }
      main { max-width: 980px; margin: 0 auto; padding: 40px 16px 48px; }
      h1 { margin: 0; font-size: clamp(36px, 8vw, 56px); line-height: 1; letter-spacing: -0.04em; }
      .lead { margin: 10px 0 18px; font-size: clamp(16px, 2.4vw, 19px); color: #f0c27f; }
      img { display: block; width: 100%; height: auto; border-radius: 10px; background: #1d2421; }
      .hero { position: relative; display: block; }
      .main { position: absolute; left: 16px; bottom: 16px; padding: 10px 20px; border-radius: 9px; background: #eab969; color: #17190f; font-weight: 700; text-decoration: none; }
      .main:hover { background: #ffdc97; }
      h2 { margin: 34px 0 12px; font-size: 15px; letter-spacing: 0.12em; text-transform: uppercase; color: #aeb9b0; }
      .cards { list-style: none; margin: 0; padding: 0; display: grid; gap: 18px 14px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
      .card a:hover img { filter: brightness(1.12); }
      .card h3 { margin: 8px 0 0; font-size: 18px; }
      .card p { margin: 2px 0 0; font-size: 14px; color: #cfd5cd; }
      .card .also { font-size: 13px; }
      .card .credit { font-size: 11px; color: #98a39a; }
      .about { margin-top: 2px; font-size: 12px; color: #98a39a; }
      .about summary { font-size: 12px; }
      .about p { font-size: 12px; }
      .tour { display: block; text-decoration: none; }
      .tour strong { display: block; margin-top: 8px; font-size: 15px; line-height: 1.35; }
      .tour span { display: block; font-size: 12px; color: #98a39a; }
      a { color: #f0c27f; }
      /* A phone: two columns, or the page is twice as long as the list it replaced. */
      @media (max-width: 560px) {
        .cards { grid-template-columns: 1fr 1fr; gap: 14px 10px; }
        .card h3, .tour strong { font-size: 14px; }
        .card p { font-size: 12px; }
      }
      details.more { margin-top: 30px; }
      summary { cursor: pointer; color: #aeb9b0; }
      details.more a { margin-right: 14px; }
      .sources { font-size: 12px; line-height: 1.5; color: #98a39a; overflow-wrap: anywhere; }
      .sources b { color: #cfd5cd; font-weight: 600; }
      footer { margin-top: 40px; padding-top: 14px; border-top: 1px solid #ffffff1c; font-size: 12px; color: #98a39a; }
    </style>
  </head>
  <body>
  <main>
    <h1>Dorayaki</h1>
    <p class="lead">Real places as Gaussian splats, carried in ordinary map tiles.</p>
${main ? `    <div class="hero"><a href="viewer.html?fixture=${main.id}"><img src="thumbs/hero.jpg" width="1280" height="640" alt="Sasebo seen from above its harbour, drawn with splats" /></a><a class="main" href="viewer.html?fixture=${main.id}">Open ${esc(main.title)}</a></div>\n` : ""}${tours.length ? `    <h2>Tours</h2>\n    <ul class="cards">\n${tours.map(tourCard).join("\n")}\n    </ul>\n` : ""}${sections}    <details class="more">
      <summary>Early samples and synthetic data</summary>
      <p>${early.map((p) => `<a href="${viewOf(p)}">${esc(p.title)}</a>`).join("")}</p>
      <p>Test shapes generated from source code: ${o.synthetic.map((id) => `<a href="viewer.html?fixture=${id}">${esc(id)}</a>`).join("")}</p>
    </details>
    <h2>Data sources</h2>
    <div class="sources">
${sources(shown)}
      <p>The pictures on this page are views of these data in the viewer, over the basemap bvmap-nightsky (dwg7/bvmap), made from 国土地理院最適化ベクトルタイル (Geospatial Information Authority of Japan).</p>
    </div>
    <footer>An experiment, not a standard · <a href="https://github.com/dwg7/dorayaki">source code and experiment records</a></footer>
  </main>
  </body>
</html>
`;
}
