/**
 * EqualTiles stage 1 (experiment): every tile of a small EqualTiles (HEALPix) build drawn on the ordinary Web Mercator map, and
 * the z17 build of the same points to compare. No tile selection, no lower orders, no basemap.
 *
 * demo/equaltiles.html?set=hp|z17&look=soft|flat&grid=1#zoom/lat/lng/bearing/pitch
 */
import { Map as MapLibreMap, NavigationControl, type CustomLayerInterface, type CustomRenderMethodInput } from "maplibre-gl";

import { packedSurfelBlock } from "../../src/surfel-block.js";
import { extractSurfelBlocks } from "../../src/mlt-frame.js";
import { tileWidthMetres } from "../../src/tile-geometry.js";
import { exactMercator, hpxFrame } from "../../src/equaltiles/frame.js";
import { createSurfelProgram, drawSurfels, uploadPacked, type SurfelBuffers, type SurfelProgram } from "./gpu-surfels.js";
import { metricToMercatorMatrix, multiplyMat4, type Mat4 } from "./tile-matrix.js";

const params = new URLSearchParams(location.search);
const set = params.get("set") === "z17" ? "z17" : "hp";
const soft = params.get("look") !== "flat";
const grid = params.get("grid") === "1";
const HP = "tiles/nyc-midtown-hp";
const Z17 = "tiles/nyc-midtown";

interface Drawn {
  bytes: Uint8Array;
  model: Mat4;
  widthMetres: number;
  xy: [number, number, number, number];
  outline: [number, number][];
  buffers?: SurfelBuffers;
}

/** A tile's bytes, undefined where there is none. Retried: the plain local file server resets a connection now and then. */
async function tileBytes(url: string, tries = 4): Promise<Uint8Array | undefined> {
  try {
    const r = await fetch(url);
    return r.ok ? new Uint8Array(await r.arrayBuffer()) : undefined;
  } catch (e) {
    if (tries <= 1) throw e;
    await new Promise((done) => setTimeout(done, 200));
    return tileBytes(url, tries - 1);
  }
}

const lngLat = ([x, y]: [number, number]): [number, number] => [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI];

async function loadHp(): Promise<Drawn[]> {
  const index = (await (await fetch(`${HP}/index.json`)).json()) as { order: number; tiles: { face: number; ix: number; iy: number }[] };
  return Promise.all(index.tiles.map(async (t) => {
    const address = { order: index.order, face: t.face, ix: t.ix, iy: t.iy };
    const f = hpxFrame(address);
    const s = 1 / f.metresPerUnit;
    return {
      bytes: (await tileBytes(`${HP}/${index.order}/${t.face}/${t.ix}/${t.iy}.mlt`))!,
      model: Float64Array.of(s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, f.originX, f.originY, 0, 1),
      widthMetres: Math.hypot(f.uv[0], f.uv[1]),
      xy: [...f.uv] as [number, number, number, number],
      outline: ([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as const).map(([u, v]) => lngLat(exactMercator(address, u, v))),
    };
  }));
}

async function loadZ17(): Promise<Drawn[]> {
  const { bounds } = (await (await fetch(`${Z17}/tilejson.json`)).json()) as { bounds: [number, number, number, number] };
  const n = 2 ** 17;
  const tx = (lng: number) => Math.floor(((lng + 180) / 360) * n);
  const ty = (lat: number) => Math.floor((0.5 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / (2 * Math.PI)) * n);
  const jobs: Promise<Drawn | undefined>[] = [];
  for (let x = tx(bounds[0]); x <= tx(bounds[2] - 1e-7); x++) {
    for (let y = ty(bounds[3] - 1e-7); y <= ty(bounds[1] + 1e-7); y++) {
      jobs.push(tileBytes(`${Z17}/17/${x}/${y}.mlt`).then((bytes) => {
        if (!bytes) return undefined;
        const t = { z: 17, x, y };
        const w = tileWidthMetres(t);
        return {
          bytes, model: metricToMercatorMatrix(t, w), widthMetres: w, xy: [w, 0, 0, w] as [number, number, number, number],
          outline: ([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]] as const).map(([u, v]) => lngLat([(x + u) / n, (y + v) / n])),
        };
      }));
    }
  }
  return (await Promise.all(jobs)).filter((t): t is Drawn => t !== undefined);
}

function splatLayer(tiles: Drawn[]): CustomLayerInterface {
  let program: SurfelProgram;
  return {
    id: "splats",
    type: "custom",
    renderingMode: "3d",
    onAdd(_map, gl) {
      const g = gl as WebGL2RenderingContext;
      program = createSurfelProgram(g);
      for (const t of tiles) {
        const p = packedSurfelBlock(extractSurfelBlocks(t.bytes)[0]!);
        t.buffers = uploadPacked(g, p.records, p.count, p.zOrigin, p.zStep, p.scaleLog2Min);
      }
    },
    render(gl, options: CustomRenderMethodInput) {
      // The two passes of the demo's soft look (E018), or one opaque pass.
      for (const pass of soft ? (["core", "soft"] as const) : (["flat"] as const)) {
        for (const t of tiles) {
          drawSurfels(gl as WebGL2RenderingContext, program, t.buffers!, {
            matrix: Float32Array.from(multiplyMat4(options.defaultProjectionData.mainMatrix, t.model)),
            tileWidthMetres: t.widthMetres,
            xy: t.xy,
            extent: pass === "soft" ? 1.8 : 1,
            falloff: 6.5,
            depthTest: true,
            pass,
          });
        }
      }
    },
  };
}

const map = new MapLibreMap({
  container: "map",
  center: [-73.9838, 40.7535],
  zoom: 16.4,
  bearing: 29,
  pitch: 60,
  maxPitch: 85,
  hash: true,
  style: { version: 8, sources: {}, layers: [{ id: "bg", type: "background", paint: { "background-color": "#2e342e" } }] },
  attributionControl: { customAttribution: "Points: 2017 NYC lidar, City of New York. Colors: NY State orthoimagery 2018. Experiment by Dorayaki." },
});
map.addControl(new NavigationControl({ visualizePitch: true }));
map.on("load", async () => {
  const tiles = await (set === "hp" ? loadHp() : loadZ17());
  map.addLayer(splatLayer(tiles));
  if (grid) {
    map.addSource("grid", { type: "geojson", data: { type: "FeatureCollection", features: tiles.map((t) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: t.outline } })) } });
    map.addLayer({ id: "grid", type: "line", source: "grid", paint: { "line-color": "#ff5555", "line-width": 1.5 } });
  }
  document.getElementById("label")!.textContent = `${set === "hp" ? "EqualTiles order 15" : "Web Mercator z17"}: ${tiles.length} tiles`;
});
