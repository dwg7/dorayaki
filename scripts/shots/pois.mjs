// E037: the names of things in an area, from GSI's optimized vector tiles (bvmap, layer Anno) as stars serves them: the same names the
// demo draws in front of the splats (main.ts: town and district names, spot heights and nameless symbols left out).
//   node scripts/shots/pois.mjs <west> <south> <east> <north> [zoom 16] > pois.json
// Prints one object per name (deduplicated by name, the first point kept): { name, code, lng, lat }.
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader as Protobuf } from "pbf";

const [w, s, e, n] = process.argv.slice(2, 6).map(Number);
const z = Number(process.argv[6] ?? 16);
if (![w, s, e, n].every(Number.isFinite)) {
  console.error("usage: node scripts/shots/pois.mjs <west> <south> <east> <north> [zoom]");
  process.exit(1);
}
const SOURCE = "https://stars.optgeo.org/bvmap";
const tx = (lng) => Math.floor(((lng + 180) / 360) * 2 ** z);
const ty = (lat) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };
// Left out, as in the demo: town and district names, spot heights, nameless symbols, road numbers.
const thing = (c) => !(c === 210 || c === 220 || c === 7201 || (c >= 3200 && c < 3300) || (c >= 6300 && c < 6400) || c === 2901 || c === 2903 || c === 2904 || c === 7701);

const out = new Map();
for (let x = tx(w); x <= tx(e); x++) for (let y = ty(n); y <= ty(s); y++) {
  const res = await fetch(`${SOURCE}/${z}/${x}/${y}`);
  if (!res.ok) continue;
  const tile = new VectorTile(new Protobuf(new Uint8Array(await res.arrayBuffer())));
  const anno = tile.layers.Anno;
  if (!anno) continue;
  for (let i = 0; i < anno.length; i++) {
    const f = anno.feature(i);
    const name = f.properties.vt_text, code = Number(f.properties.vt_code);
    if (typeof name !== "string" || !name || !thing(code) || f.type !== 1 || out.has(name)) continue;
    const g = f.toGeoJSON(x, y, z).geometry;
    const [lng, lat] = g.type === "Point" ? g.coordinates : g.coordinates[0];
    if (lng < w || lng > e || lat < s || lat > n) continue;
    out.set(name, { name, code, lng: +lng.toFixed(6), lat: +lat.toFixed(6) });
  }
}
console.log(JSON.stringify([...out.values()], null, 1));
