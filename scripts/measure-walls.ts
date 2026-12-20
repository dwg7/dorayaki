/** E083, E084: the inferred walls of the synthetic fixtures against their true walls. `npm run measure:walls` */
import { fixtureWalls, wallError } from "../src/fixtures/wall-error.js";
import { wallFixture, WALL_FIXTURE_NAMES } from "../src/fixtures/walls.js";

console.table(Object.fromEntries(WALL_FIXTURE_NAMES.map((name) => {
  const fixture = wallFixture(name);
  const walls = fixtureWalls(fixture);
  const e = wallError(fixture, walls.splats);
  return [name, { splats: e.splats, "median m": +e.median.toFixed(3), "p95 m": +e.p95.toFixed(3), stray: e.stray, covered: +e.covered.toFixed(3), ...walls.stats }];
})));
