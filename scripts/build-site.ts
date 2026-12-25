/**
 * Build the static demo site into docs/ for GitHub Pages
 * (dwg7 convention: Pages served from main:docs/, published at
 * https://dwg7.unopengis.org/dorayaki/).
 *
 * Single-file page, no content hashes in file names:
 *   docs/index.html               the entry page: a card per published place
 *   docs/viewer.html              the demo page with all JS (app + MapLibre GL JS)
 *                                 and all CSS inlined
 *   docs/maplibre-gl-worker.mjs   MapLibre's Web Worker (cannot be inlined)
 *   docs/tiles/<tileset>/z/x/y.mlt  synthetic demo tiles
 *   docs/shots/<name>.json        shot scripts, copied from demo/shots/ (?shots=<name>; shot-player.ts)
 *   docs/og.jpg                   the link preview's image (og:image)
 *   docs/.nojekyll                serve files as-is
 * docs/ is wiped and rewritten; it holds only the site.
 *
 * MapLibre GL JS 6 derives its worker URL from its own import.meta.url.
 * Bundled into the page, that is the page URL, so the build defines the
 * worker's page-relative path and the demo passes it to setWorkerUrl
 * (dwg7/cafebabe patterns/maplibre-gl-js-embedding.md). The worker must be
 * self-contained; the build fails if it mentions another maplibre-gl*.mjs
 * (true up to 6.12.x, which imported maplibre-gl-shared.mjs).
 *
 * E054: docs/index.html is the entry page (demo/src/entry-page.ts) and docs/viewer.html the demo; an address shared when the demo was
 * index.html (`?fixture=`, `#map=`) is passed on to the viewer. Which real tilesets the site lists, their addresses and credits come from
 * the ledger of places (demo/src/places.ts): the published ones. The real tiles are not copied into docs/.
 */
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, cpSync } from "node:fs";
import { dirname, join } from "node:path";

import { build } from "esbuild";

import { DEMO_TILESETS, buildDemoTiles, tileUrlPath } from "../demo/src/demo-tile.js";
import { entryHtml } from "../demo/src/entry-page.js";
import { PLACES, publishedPlaces } from "../demo/src/places.js";

const OUT = "docs";
const MAPLIBRE_DIST = "node_modules/maplibre-gl/dist";
const WORKER = "maplibre-gl-worker.mjs";

const former = ["NUMAZU", "KAWAZU", "SASEBO", "NAGASAKI"].map((n) => `DORAYAKI_${n}_TILEJSON`).filter((n) => process.env[n]);
if (former.length > 0) throw new Error(`${former.join(", ")} set: the tilesets' addresses are in demo/src/places.ts since E054; edit them there and unset these`);
for (const p of publishedPlaces()) {
  if (!p.url || !p.attribution) throw new Error(`place ${p.id} is published without ${p.url ? "a credit" : "an address"}`);
  console.log(`${p.title} from ${p.url}`);
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

// 1. One bundle: the demo with MapLibre GL JS inside.
const result = await build({
  entryPoints: ["demo/src/main.ts"],
  bundle: true,
  format: "esm",
  minify: true,
  write: false,
  logLevel: "warning",
  define: {
    __DORAYAKI_SITE__: "true",
    __DORAYAKI_WORKER_URL__: JSON.stringify(WORKER),
  },
});
// The MIT license of the copied HEALPix code (src/equaltiles/healpix.ts) asks for its notice in copies; minifying drops the source's comment.
const notice = readFileSync("src/equaltiles/LICENSE.equaltiles", "utf8").trim();
const js = `/*! Includes src/equaltiles/healpix.ts from EqualTiles.\n${notice}\n*/\n` + result.outputFiles[0]!.text.replaceAll("</script", "<\\/script");

// 2. The worker, which must stand alone.
const worker = readFileSync(join(MAPLIBRE_DIST, WORKER), "utf8");
const deps = [...worker.matchAll(/["'`/](maplibre-gl[a-z-]*\.mjs)["'`?]/g)].map((m) => m[1]).filter((n) => n !== WORKER);
if (deps.length > 0 || /\bfrom\s*["']\.\//.test(worker)) {
  throw new Error(`${WORKER} is not self-contained (mentions ${deps.join(", ") || "a relative import"}); copy its closure`);
}
copyFileSync(join(MAPLIBRE_DIST, WORKER), join(OUT, WORKER));

// 3. Synthetic demo tiles.
let tiles = 0;
for (const tileset of DEMO_TILESETS) {
  for (const { tile, bytes } of buildDemoTiles(tileset)) {
    const path = join(OUT, tileUrlPath(tileset, tile));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
    tiles++;
  }
}

// 4. The viewer: demo/index.html with the stylesheet link, import map and module
//    script replaced by inline CSS and JS.
const css = readFileSync(join(MAPLIBRE_DIST, "maplibre-gl.css"), "utf8");
const tachometerCss = readFileSync("node_modules/maplibre-gl-tile-tachometer-control/src/tile-tachometer.css", "utf8");
let html = readFileSync("demo/index.html", "utf8");
const swaps: Array<[RegExp, string]> = [
  [/\s*<link rel="stylesheet" href="\/node_modules\/maplibre-gl\/dist\/maplibre-gl\.css" \/>/, `\n    <style>${css}</style>`],
  [/\s*<link rel="stylesheet" href="\/node_modules\/maplibre-gl-tile-tachometer-control\/src\/tile-tachometer\.css" \/>/, `\n    <style>${tachometerCss}</style>`],
  [/\s*<script type="importmap">[\s\S]*?<\/script>/, ""],
  [/<script type="module" src="\/demo\/build\/main\.js"><\/script>/, `<script type="module">${js}</script>`],
];
for (const [pattern, replacement] of swaps) {
  if (!pattern.test(html)) throw new Error(`demo/index.html no longer matches ${pattern}`);
  html = html.replace(pattern, () => replacement);
}
if (/(src|href)="\//.test(html)) throw new Error("site viewer.html still has a root-absolute path");
// 4. Shot scripts (pure JSON data), so that ?shots=<name> and the tour button work on Pages as in the dev demo.
mkdirSync(join(OUT, "shots"), { recursive: true });
const shotFiles = readdirSync("demo/shots").filter((f) => f.endsWith(".json"));
for (const f of shotFiles) copyFileSync(join("demo/shots", f), join(OUT, "shots", f));
// The link preview's image (og:image in demo/index.html): Sasebo harbour from the demo, 1200 x 630.
copyFileSync("demo/og.jpg", join(OUT, "og.jpg"));

writeFileSync(join(OUT, "viewer.html"), html);
// The entry page's pictures (scripts/thumbs.mjs).
cpSync("demo/thumbs", join(OUT, "thumbs"), { recursive: true });

// 5. The entry page, with the viewer page's title, description and link preview (what a shared address of the site shows).
const source = readFileSync("demo/index.html", "utf8");
const head = source.match(/ {4}<title>[\s\S]*?<link rel="icon"[^>]*\/>/)?.[0];
if (!head) throw new Error("demo/index.html: no <title> to icon block for the entry page");
const entry = entryHtml(PLACES, { head, synthetic: DEMO_TILESETS });
writeFileSync(join(OUT, "index.html"), entry);
writeFileSync(join(OUT, ".nojekyll"), "");
console.log(`wrote ${OUT}/index.html (${entry.length} chars), ${OUT}/viewer.html (${html.length} chars, JS and CSS inline), ${OUT}/${WORKER}, ${tiles} tiles, ${shotFiles.length} shot script(s), ${OUT}/.nojekyll`);
