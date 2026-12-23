/**
 *   npm run equaltiles:take -- <bundle dir> <out dir> [from order 13]
 *
 * Then `EQ_PHASE=pyramid npm run equaltiles:build -- - 1 <out dir> <name> <min order>` makes the orders below `from` and writes the
 * bundle again (DORAYAKI_PYRAMID_BELOW=<from>, and DORAYAKI_EQ_LATITUDE=geodetic for a geodetic bundle). EQ_WORK is as for the builder.
 */
import { takeTiles } from "../src/equaltiles/take.js";

const [bundle, out, from] = process.argv.slice(2);
if (!bundle || !out) throw new Error("usage: equaltiles-take <bundle dir> <out dir> [from order 13]");
const taken = takeTiles(bundle, out, process.env.EQ_WORK ?? `${out}/.shards`, Number(from ?? 13));
console.log(JSON.stringify({ tiles: taken.length, bytes: taken.reduce((s, t) => s + t.bytes, 0) }));
