/**
 * How far the selection looks for a view. `visibleBounds` (michiyuki) cuts a tilted view at 20 km unless told otherwise; from a camera
 * kilometres up that is less than the way to the ground at the bottom of the screen, so no tile was chosen at all (nagasaki-all opens
 * about 119 km up). The reach therefore grows with the camera's height over the view's centre.
 */
import { cameraModel, visibleBounds, type View } from "michiyuki";

/** michiyuki's own default, kept for every camera lower than 2.5 km over what it looks at. */
export const MIN_REACH_M = 20_000;
/** Metres looked ahead per metre of camera height. */
export const REACH_PER_HEIGHT = 8;

export function reachOf(view: View): number {
  return Math.max(MIN_REACH_M, REACH_PER_HEIGHT * (cameraModel(view).position[2] - view.centreZ));
}

export const viewBounds = (view: View): [number, number, number, number] => visibleBounds(view, reachOf(view));
