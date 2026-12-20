/**
 * E033: the color-match table for the builder (DORAYAKI_COLOR_MATCH). For each survey project of an Open Nagasaki index, up to
 * `--per-project` sheets spread over the project (by sheet code, among sheets of 20 to 300 MB) are read from their zips (`unzip -p`,
 * nothing extracted), about 300,000 points of each sampled evenly; each point's height above its local ground decides its class;
 * points with no color (65535 in all three channels) are left out of the statistics;
 * the Lab mean and spread per class and project go into the table with the sheet-to-project map of the whole index.
 *
 * E045: `--extend <table.json>` keeps the statistics of every project already in that table, byte for byte, and samples only the projects
 * it lacks (a new stage of the growing prefecture: the projects already built keep their numbers, D28); its sheet map is kept and the
 * index's sheets are added. `--min-mb` and `--max-mb` (default 20 and 300) bound the LAS size of a sampled sheet; `--projects a,b` samples only those projects.
 *
 *   npm run color:stats -- <index.json> <zips dir> <out.json> [--reference sasebo-si_saza-chou] [--per-project 12] [--extend table.json] [--projects a,b] [--min-mb 20] [--max-mb 300]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { GroundGrid, heightClass, LabAccumulator, type ColorMatchTable } from "../src/pointcloud/color-match.js";
import { forEachLasRecord, parseLasHeader } from "../src/pointcloud/las.js";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => { const i = args.indexOf(name); if (i < 0) return fallback; const [, v] = args.splice(i, 2); return v!; };
const reference = opt("--reference", "sasebo-si_saza-chou");
const perProject = Number(opt("--per-project", "12"));
const extendPath = opt("--extend", "");
const only = new Set(opt("--projects", "").split(",").filter((p) => p !== ""));
const minBytes = Number(opt("--min-mb", "20")) * 1e6, maxBytes = Number(opt("--max-mb", "300")) * 1e6;
const [indexPath, zips, out] = args;
if (!indexPath || !zips || !out) { console.error("usage: color-stats <index.json> <zips dir> <out.json> [--reference name] [--per-project n] [--extend table.json] [--projects a,b] [--min-mb 20] [--max-mb 300]"); process.exit(1); }
const base: ColorMatchTable | undefined = extendPath ? JSON.parse(readFileSync(extendPath, "utf8")) as ColorMatchTable : undefined;
if (base && base.reference !== reference) throw new Error(`--extend: the table's reference is ${base.reference}, not ${reference}`);

/** The sheets of an index: the object whose values carry `mesh_id` and `path`, however deep (the index files differ in wrapping). */
type Entry = { mesh_id: string; path: string; size: string };
function findSheets(o: unknown): Record<string, Entry> | undefined {
  if (typeof o !== "object" || o === null) return undefined;
  const vals = Object.values(o as Record<string, unknown>);
  if (vals.length > 0 && vals.every((v) => typeof v === "object" && v !== null && "mesh_id" in v && "path" in v)) return o as Record<string, Entry>;
  for (const v of vals) { const r = findSheets(v); if (r) return r; }
  return undefined;
}
const sheets = findSheets(JSON.parse(readFileSync(indexPath, "utf8")));
if (!sheets) throw new Error(`${indexPath}: no sheets found`);
const projectOf = (e: Entry): string => e.path.split("/")[2] ?? e.path;
const byProject = new Map<string, string[]>();
for (const [code, e] of Object.entries(sheets)) {
  const p = projectOf(e);
  if (!byProject.has(p)) byProject.set(p, []);
  const size = Number(e.size);
  if (size >= minBytes && size <= maxBytes && existsSync(`${zips}/${code}.zip`)) byProject.get(p)!.push(code);
}

const table: ColorMatchTable = { reference, projects: { ...base?.projects }, sheets: { ...Object.fromEntries(Object.entries(sheets).map(([c, e]) => [c, projectOf(e)])), ...base?.sheets } };
for (const [project, codes] of byProject) {
  if (base?.projects[project]) { console.log(`${project}: kept from ${extendPath}`); continue; }
  if (only.size > 0 && !only.has(project)) continue;
  codes.sort();
  const chosen = codes.length <= perProject ? codes : Array.from({ length: perProject }, (_, i) => codes[Math.floor(((i + 0.5) * codes.length) / perProject)]!);
  if (chosen.length === 0) { console.log(`${project}: no sheet to sample`); continue; }
  const acc = new LabAccumulator();
  for (const code of chosen) {
    const bytes = execFileSync("unzip", ["-p", `${zips}/${code}.zip`], { maxBuffer: 2 ** 31 - 1 });
    const u8 = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const h = parseLasHeader(u8);
    const stride = Math.max(1, Math.floor(h.count / 300_000));
    // Two passes over the records: every point for the local ground, then every `stride`-th for the statistics.
    const recs = u8.subarray(h.offsetToPoints);
    const ground = new GroundGrid(h.min[0], h.min[1], h.max[0], h.max[1]);
    forEachLasRecord(recs, h, h.count, (e, n, z) => ground.add(e, n, z));
    ground.finish();
    let i = 0;
    forEachLasRecord(recs, h, h.count, (e, n, z, _c, r, g, b) => { if (i++ % stride === 0 && !(r === 65535 && g === 65535 && b === 65535)) acc.add(r >> 8, g >> 8, b >> 8, heightClass(ground.above(e, n, z))); });
    console.log(`${project} ${code}: ${h.count} points`);
  }
  table.projects[project] = acc.stats();
  const s = table.projects[project]!;
  const f = (l: number[]): string => l.map((v) => v.toFixed(1)).join(" ");
  console.log(`${project} (${chosen.length} sheets): ground L a b ${f(s.ground.mean)} (n ${s.ground.count}); raised ${f(s.raised.mean)} (n ${s.raised.count}); all ${f(s.all.mean)}`);
}
if (!table.projects[reference]) throw new Error(`the reference project ${reference} has no statistics`);
writeFileSync(out, JSON.stringify(table, null, 1) + "\n");
console.log(`wrote ${out}: ${Object.keys(table.projects).length} projects, ${Object.keys(table.sheets).length} sheets, reference ${reference}`);
