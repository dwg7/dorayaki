/**
 * E039: the receiver of the demo's frame renderer (`?render=`, demo/src/frame-render.ts): a local HTTP server that writes each POSTed
 * frame to <out dir>/<clip>/<frame>.jpg. Listens on 127.0.0.1 only.
 *
 *   npm run video:frames -- <out dir> [--port 8010]
 *
 * Then the clips: ffmpeg -framerate <fps> -i <out dir>/<clip>/%05d.jpg ... (documents/demo.md has the whole recipe).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const args = process.argv.slice(2);
const p = args.indexOf("--port");
const port = p >= 0 ? Number(args.splice(p, 2)[1]) : 8010;
const [out] = args;
if (!out) { console.error("usage: video-frames <out dir> [--port 8010]"); process.exit(1); }

let count = 0;
createServer((req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "POST, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type");
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
  const m = /^\/frame\/(\d+)\/(\d+)$/.exec(req.url ?? "");
  if (req.method !== "POST" || !m) { res.writeHead(404).end(); return; }
  const chunks: Buffer[] = [];
  req.on("data", (c: Buffer) => chunks.push(c));
  req.on("end", () => {
    const dir = join(out, m[1]!.padStart(2, "0"));
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${m[2]!.padStart(5, "0")}.jpg`), Buffer.concat(chunks));
    if (++count % 100 === 0) console.log(`${count} frames`);
    res.writeHead(204).end();
  });
}).listen(port, "127.0.0.1", () => console.log(`video-frames: writing to ${out}, listening on http://127.0.0.1:${port}/frame/`));
