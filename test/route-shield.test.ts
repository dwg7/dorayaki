import assert from "node:assert/strict";
import { test } from "node:test";

import { fillKeepingAlpha, recolorRouteShield, ROUTE_SHIELD } from "../demo/src/route-shield.js";

test("fillKeepingAlpha sets every pixel's color and keeps its alpha (the shape and its soft edge)", () => {
  const out = fillKeepingAlpha(new Uint8Array([160, 166, 160, 255, 198, 202, 198, 121, 0, 0, 0, 0]), "0054a6");
  assert.deepEqual([...out], [0, 84, 166, 255, 0, 84, 166, 121, 0, 84, 166, 0]);
});

test("recolorRouteShield replaces the shield image in place, and reports a style without it", () => {
  const updated: Array<{ id: string; data: number[] }> = [];
  const map = {
    getImage: (id: string) => (id === ROUTE_SHIELD ? { data: { width: 1, height: 1, data: new Uint8Array([160, 166, 160, 200]) } } : undefined),
    updateImage: (id: string, image: { data: Uint8Array }) => updated.push({ id, data: [...image.data] }),
  };
  assert.equal(recolorRouteShield(map, "0054a6"), true);
  assert.deepEqual(updated, [{ id: ROUTE_SHIELD, data: [0, 84, 166, 200] }]);
  assert.equal(recolorRouteShield({ ...map, getImage: () => undefined }, "0054a6"), false);
});
