import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import { buildTimeline, cameraOfMapView, parseShotScript } from "michiyuki";

import { entryHtml, opensViewer } from "../demo/src/entry-page.js";
import { PLACES, placeById, publishedPlaces, tilesetUrls } from "../demo/src/places.js";

test("the ledger: ids unique, a published place has a public address, a credit and an existing tour", () => {
  assert.equal(new Set(PLACES.map((p) => p.id)).size, PLACES.length);
  for (const p of publishedPlaces()) {
    assert.match(p.url ?? "", /^https:\/\/.+\?v=\w+$|^https:\/\/.+\.pmtiles|^https:\/\/.+\/index\.json$|^https:\/\/.+\.equat(\?v=\w+)?$/, p.id); // E071: an EqualTiles catalog
    assert.ok(p.attribution, p.id);
  }
  for (const id of ["hk-central", "bern", "nyc-midtown"]) assert.match(placeById(id)!.flags!.dem!, /^https:\/\/.+\.pmtiles$/, "a published place's own DEM is a public archive");
  for (const p of PLACES) if (p.tour) {
    if (p.tour.startsWith("https://")) assert.match(p.tour, /^https:\/\/.+\.json$/, p.id); // a hosted, version-pinned script
    else assert.ok(existsSync(`demo/shots/${p.tour}.json`), p.tour);
  }
});

test("the site lists only published places; the dev page its local addresses", () => {
  assert.deepEqual(Object.keys(tilesetUrls(true)).sort(), ["ahn-37hn1", "bern", "hk-central", "kawazu", "nagasaki", "nagasaki-equaltiles-a", "numazu", "nyc-midtown", "nyc-midtown-equaltiles", "sasebo", "sasebo-equaltiles", "ueno-akiba"]);
  assert.equal(tilesetUrls(false)["sasebo"], "tiles/sasebo-32q/tilejson.json");
  assert.equal(tilesetUrls(true)["sasebo"], placeById("sasebo")!.url);
  assert.ok(tilesetUrls(false)["ahn-37hn1"] && tilesetUrls(false)["hk-central"]);
});

test("addresses shared before the entry page open the viewer; a plain or tracked address shows the places", () => {
  for (const [q, h] of [["?fixture=kawazu", ""], ["", "#map=20/35.13/138.81/0/60"], ["?fixture=numazu", "#map=20/35/138/0/60"], ["?shots=sasebo", ""], ["?measure=1", ""], ["?utm_source=x&fixture=sasebo", ""]] as const) {
    assert.ok(opensViewer(q, h), q + h);
  }
  for (const [q, h] of [["", ""], ["?", ""], ["?utm_source=li&fbclid=1", ""], ["", "#places"]] as const) assert.ok(!opensViewer(q, h), q + h);
});

test("the entry page: a main button to Nagasaki, cards of published places only, synthetic data folded", () => {
  const html = entryHtml(PLACES, { head: "<title>t</title>", synthetic: ["bridge"] });
  assert.match(html, /class="main" href="viewer\.html\?fixture=nagasaki"/);
  assert.match(html, /<h2>Japan<\/h2>/);
  assert.match(html, /<h2>World<\/h2>[\s\S]*fixture=ahn-37hn1[\s\S]*geotiles[\s\S]*CC0 1\.0/);
  assert.match(html, /fixture=hk-central[\s\S]*placeholders by point class[\s\S]*Outside this sheet there is no data[\s\S]*may not be re-sold/);
  assert.doesNotMatch(html, /sasebo-stars|pmtiles-local|hk-central-pmtiles/); // local and test builds are not listed
  assert.match(html, /<details class="more">[\s\S]*fixture=numazu[\s\S]*fixture=bridge/);
  assert.doesNotMatch(html, /<details open/);
  // The embedded redirect is the tested function, runnable on its own.
  const source = /function opensViewer[\s\S]*?\n      }/.exec(html)![0];
  const embedded = new Function(`${source}; return opensViewer;`)() as typeof opensViewer;
  assert.ok(embedded("?fixture=kawazu", "") && !embedded("", ""));
});

test("the ledger's tour seconds are those of the scripts in demo/shots", () => {
  const start = cameraOfMapView({ lng: 129.7, lat: 33, zoom: 14, bearing: 0, pitch: 60 }, 800);
  let checked = 0;
  for (const p of publishedPlaces()) {
    const tours = [...(p.tour ? [{ tour: p.tour, seconds: p.tourSeconds }] : []), ...(p.moreTours ?? [])];
    for (const t of tours) {
      // A hosted version-pinned script is checked against its local copy where there is one (tours/<name>/<version>/shots.json).
      const name = /\/tours\/([^/]+)\//.exec(t.tour)?.[1] ?? t.tour;
      const file = `demo/shots/${name}.json`;
      if (t.seconds === undefined || !existsSync(file)) continue;
      const duration = buildTimeline(parseShotScript(JSON.parse(readFileSync(file, "utf8"))).shots, start, 800, () => 0).duration;
      assert.equal(Math.round(duration), t.seconds, `${p.id}: ${t.tour}`);
      checked++;
    }
  }
  assert.ok(checked >= 3);
});

test("the entry page: every picture it shows is in demo/thumbs; a variant is a link, not a card", () => {
  const html = entryHtml(PLACES, { head: "", synthetic: ["bridge"] });
  const pictures = [...html.matchAll(/src="thumbs\/([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(pictures.length > 10);
  for (const p of pictures) assert.ok(existsSync(`demo/thumbs/${p}`), p);
  for (const v of publishedPlaces().filter((p) => p.variantOf)) {
    assert.ok(publishedPlaces().some((p) => p.id === v.variantOf), v.id);
    assert.ok(html.includes(`viewer.html?fixture=${v.id}`) && !html.includes(`thumbs/${v.id}.jpg`), v.id);
  }
});
