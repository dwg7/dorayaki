/**
 * The camera: tours over a map, from a plan in words and screen terms to a camera at every second, checked before it plays.
 * This is the only module to import from outside `camera/`; nothing in `camera/` imports anything outside it (documents/camera-api.md;
 * test/camera-core.test.ts keeps both). Proposed: no package, no version, the names may change.
 *
 * `tour.ts` is the short way in (`compileTour`, `reviseTour`); the rest are the layers it is made of.
 */
export * from "./tour.js";
export * from "./camera.js";
export * from "./track-motion.js";
export * from "./shot-player.js";
export * from "./shot-control.js";
export * from "./director-plan.js";
export * from "./plan-revise.js";
export * from "./flight-log.js";
export * from "./tour-lint.js";
export * from "./ground.js";
