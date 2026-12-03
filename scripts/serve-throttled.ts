/**
 * E050: a local tile server with a slow, shared link, for reproducing a pile-up of tile requests without loading the origin server.
 * It serves a PMTiles archive as z/x/y (204 for a tile the archive lacks) and a TileJSON, sends every response through one link
 * of `--mbps` megabytes a second shared evenly by the responses being sent (as a tunnel shares its line), after `--latency` seconds
 * each, and lets at most `--slots` responses be sent at once (the others wait in arrival order, as in a server's worker queue; 0: no
 * limit). Each request is logged (arrival, first byte, end, bytes sent of bytes in the tile, whether the client went away first).
 *
 *   npm run serve:throttled -- <archive.pmtiles> [--port 8090] [--mbps 4] [--latency 0.1] [--slots 0] [--log out.jsonl]
 *
 * It speaks HTTP/1.1, so a browser opens at most 6 connections to it and queues the other requests itself; through Cloudflare the origin
 * is reached over HTTP/2, where every request the page starts reaches the server at once.
 * E052: the archive itself too, with HTTP range requests (`GET /archive.pmtiles`, any name ending in .pmtiles), over the same link.
 *
 * GET /tilejson.json, GET /{z}/{x}/{y}, GET /stats (the counts so far, as JSON), POST /stats/reset. Listens on 127.0.0.1 only.
 */
import { createWriteStream, fstatSync, openSync, readSync, type WriteStream } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { PMTiles, type RangeResponse, type Source } from "pmtiles";

const args = process.argv.slice(2);
const opt = (name: string, fallback: string): string => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args.splice(i, 2)[1]! : fallback;
};
const port = Number(opt("port", "8090"));
const mbps = Number(opt("mbps", "4"));
const latencyS = Number(opt("latency", "0.1"));
const slots = Number(opt("slots", "0"));
const logPath = opt("log", "");
const [archive] = args;
if (!archive) { console.error("usage: serve-throttled <archive.pmtiles> [--port 8090] [--mbps 4] [--latency 0.1] [--slots 0] [--log out.jsonl]"); process.exit(1); }

class NodeFileSource implements Source {
  private readonly fd: number;
  constructor(private readonly path: string) { this.fd = openSync(path, "r"); }
  getKey(): string { return this.path; }
  size(): number { return fstatSync(this.fd).size; }
  async getBytes(offset: number, length: number): Promise<RangeResponse> {
    const buf = Buffer.alloc(length);
    readSync(this.fd, buf, 0, length, offset);
    return { data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + length) };
  }
}
const file = new NodeFileSource(archive);
const fileBytes = file.size();
const pm = new PMTiles(file);
const header = await pm.getHeader();
const log: WriteStream | undefined = logPath ? createWriteStream(logPath, { flags: "a" }) : undefined;
const t0 = performance.now();
const ms = (): number => Math.round(performance.now() - t0);

interface Sending { res: ServerResponse; body: Uint8Array; sent: number; entry: Entry }
interface Entry { key: string; arriveMs: number; firstMs?: number; endMs?: number; bytes: number; sent: number; aborted: boolean }
const active: Sending[] = [];
const waiting: Array<() => void> = [];
const stats = { requests: 0, completed: 0, aborted: 0, bytesSent: 0, bytesAbandoned: 0, maxOpen: 0, open: 0 };

function finish(s: Sending, aborted: boolean): void {
  const i = active.indexOf(s);
  if (i >= 0) active.splice(i, 1);
  s.entry.endMs = ms();
  s.entry.aborted = aborted;
  if (aborted) { stats.aborted++; stats.bytesAbandoned += s.sent; } else stats.completed++;
  log?.write(JSON.stringify(s.entry) + "\n");
  waiting.shift()?.();
}

// The link: every 20 ms, the bytes of 20 ms shared evenly by the responses being sent (what one leaves unused goes to the others).
const TICK_MS = 20;
setInterval(() => {
  let budget = (mbps * 1e6 * TICK_MS) / 1000;
  while (budget > 1 && active.length > 0) {
    const share = budget / active.length;
    for (const s of [...active]) {
      const n = Math.min(Math.ceil(share), s.body.byteLength - s.sent);
      if (n <= 0) continue;
      if (s.entry.firstMs === undefined) s.entry.firstMs = ms();
      s.res.write(s.body.subarray(s.sent, s.sent + n));
      s.sent += n; s.entry.sent = s.sent; stats.bytesSent += n; budget -= n;
      if (s.sent >= s.body.byteLength) { s.res.end(); finish(s, false); }
    }
    if (share < 64) break;
  }
}, TICK_MS);

createServer((req, res) => {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-headers", "range");
  res.setHeader("access-control-expose-headers", "content-range, content-length, etag");
  if (req.method === "OPTIONS") { res.writeHead(204).end(); return; }
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
  if (url.pathname === "/tilejson.json") {
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
      tilejson: "3.0.0", tiles: [`http://127.0.0.1:${port}/{z}/{x}/{y}`], minzoom: header.minZoom, maxzoom: header.maxZoom,
      bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat], center: [header.centerLon, header.centerLat, header.centerZoom],
    }));
    return;
  }
  if (url.pathname === "/stats") {
    if (req.method === "POST") Object.assign(stats, { requests: 0, completed: 0, aborted: 0, bytesSent: 0, bytesAbandoned: 0, maxOpen: stats.open });
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ...stats, sending: active.length, waiting: waiting.length }));
    return;
  }
  const m = /^\/(\d+)\/(\d+)\/(\d+)$/.exec(url.pathname);
  let range: [number, number] | undefined; // E052: first byte and length of a range of the archive
  if (url.pathname.endsWith(".pmtiles")) {
    const r = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
    if (!r || Number(r[1]) >= fileBytes || Number(r[2]) < Number(r[1])) { res.writeHead(416, { "content-range": `bytes */${fileBytes}` }).end(); return; }
    range = [Number(r[1]), Math.min(Number(r[2]), fileBytes - 1) - Number(r[1]) + 1];
  } else if (!m) { res.writeHead(404).end(); return; }
  const [z, x, y] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  const entry: Entry = { key: range ? `bytes ${range[0]}+${range[1]}` : `${z}/${x}/${y}`, arriveMs: ms(), bytes: 0, sent: 0, aborted: false };
  stats.requests++; stats.open++; stats.maxOpen = Math.max(stats.maxOpen, stats.open);
  let gone = false, sending: Sending | undefined;
  res.on("close", () => {
    stats.open--;
    if (sending && sending.entry.endMs === undefined) finish(sending, true);
    else if (!sending && !gone) { gone = true; entry.aborted = true; entry.endMs = ms(); stats.aborted++; log?.write(JSON.stringify(entry) + "\n"); }
  });
  const begin = (): void => {
    if (gone) { waiting.shift()?.(); return; }
    void (range ? file.getBytes(range[0], range[1]) : pm.getZxy(z, x, y)).then((r) => {
      if (gone) { waiting.shift()?.(); return; }
      if (!r || r.data.byteLength === 0) { gone = true; entry.endMs = ms(); stats.completed++; log?.write(JSON.stringify(entry) + "\n"); res.writeHead(204).end(); waiting.shift()?.(); return; }
      const body = new Uint8Array(r.data);
      entry.bytes = body.byteLength;
      const headers: Record<string, string> = { "content-type": "application/octet-stream", "content-length": String(body.byteLength), "cache-control": "no-store" };
      if (range) Object.assign(headers, { "content-range": `bytes ${range[0]}-${range[0] + range[1] - 1}/${fileBytes}`, "accept-ranges": "bytes" });
      else if (header.tileCompression === 2) headers["content-encoding"] = "gzip";
      res.writeHead(range ? 206 : 200, headers);
      sending = { res, body, sent: 0, entry };
      active.push(sending);
    });
  };
  setTimeout(() => { if (slots > 0 && active.length >= slots) waiting.push(begin); else begin(); }, latencyS * 1000);
}).listen(port, "127.0.0.1", () => console.log(`serve-throttled: ${archive} on http://127.0.0.1:${port}/tilejson.json, ${mbps} MB/s shared, ${latencyS} s latency, ${slots || "no"} slot limit`));
