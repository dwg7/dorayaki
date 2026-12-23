// The source of bundle.equat (README.md): three tiny surfel tiles on face 1 as a face bundle.
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

import { faceFileName, healpixMetadata, makeCatalog } from "../../../src/equaltiles/catalog.js";
import { wrapSurfelBlock } from "../../../src/mlt-frame.js";
import { writePmtilesFile } from "../../../src/pmtiles-file.js";
import { PmtilesCompression, PmtilesTileType } from "../../../src/pmtiles.js";
import { encodeSurfelBlock } from "../../../src/surfel-block.js";

const out = process.argv[2]!;
mkdirSync(out, { recursive: true });
const bounds: [number, number, number, number] = [129.72, 33.17, 129.73, 33.18];
const tiles = [{ z: 5, x: 3, y: 4 }, { z: 6, x: 6, y: 9 }, { z: 6, x: 7, y: 9 }];
writePmtilesFile(`${out}/${faceFileName(1)}`, tiles.map((t, i) => ({
  ...t, read: () => wrapSurfelBlock(encodeSurfelBlock([{ x: 0.5, y: 0.5, z: i, r: 10 * i, g: 2, b: 3, a: 255, sx: 1, sy: 1, sz: 0.1, qw: 1, qx: 0, qy: 0, qz: 0 }])),
})), { tileType: PmtilesTileType.Mlt, bounds, center: [129.725, 33.175, 6], internal: { compression: PmtilesCompression.Gzip, compress: (b) => gzipSync(b) }, metadata: { name: "fixture N1", healpix: healpixMetadata(1, "authalic") } });
writeFileSync(`${out}/index.json`, JSON.stringify(makeCatalog({ made: new Date(0), attribution: "fixture", latitude: "authalic", minOrder: 5, maxOrder: 6, bounds, faces: [{ face: 1, file: faceFileName(1), tiles: 3, bytes: 0 }] })));
