// Sample points of the test sheets (about 500k per sheet), with lat/lng (zone 1), height, 8-bit color and project, into a Float64 binary per area.
// Reads the zips with `unzip -p` into memory (nothing extracted to disk).
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { readLas } from "../../build-test/src/pointcloud/las.js";
import { jprcsToLatLng } from "../../build-test/src/geodesy/jprcs.js";

const base = "/Volumes/dorayaki/opennagasaki";
const index = Object.values(JSON.parse(readFileSync(`${base}/index-01je.json`, "utf8")))[0];
const projects = ["sasebo-si_saza-chou", "higasisonogi_kawatana_hasami", "saikai-si", "hirado-si_matsuura-si"];
const areas = { a: ["01JE7721", "01JE7722", "01JE7723", "01JE7724"], b: ["01JE8522", "01JE8611", "01JE7544"] };
const out = process.argv[2];
for (const [area, codes] of Object.entries(areas)) {
  const rows = [];
  for (const code of codes) {
    const proj = projects.indexOf(index[code].path.split("/")[2]);
    const bytes = execFileSync("unzip", ["-p", `${base}/zips/${code}.zip`], { maxBuffer: 2 ** 31 });
    const p = readLas(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const stride = Math.max(1, Math.floor(p.count / 500000)); // about 500k per sheet (densities differ by project)
    for (let i = 0; i < p.count; i += stride) {
      const g = jprcsToLatLng(1, p.y[i], p.x[i]);
      rows.push(g.lng, g.lat, p.x[i], p.y[i], p.z[i], p.rgb[3 * i] >> 8, p.rgb[3 * i + 1] >> 8, p.rgb[3 * i + 2] >> 8, proj);
    }
    console.log(area, code, projects[proj], p.count);
  }
  writeFileSync(`${out}/points-${area}.f64`, new Float64Array(rows));
}
