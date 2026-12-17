# A splat budget that follows the frame time (2026-12-17, proposed)

A proposal, written for hfu to decide. Nothing here is implemented. It follows E064 (frame times of the looks), E074 (where the GPU
time of a frame goes), E075 and E076 (two things that did not help). The tile selection it touches belongs to the loading side
(みちゆき); the drawing side (えし) supplies the measurements.

## Recommendation

Keep the selection as it is, and replace the two fixed numbers it is given, 4 million splats and 40 MB (`?splats=`, `?budget=`), by
a splat budget computed from a target frame time and the measured cost of a splat on this device. Where the cost cannot be measured,
fall back to today's numbers. Do nothing else first: no change to the format, the tile files or the order of selection.

## What was measured (facts)

All numbers are the layer's GPU time from timer queries unless said otherwise, at 1920 x 1080 and device pixel ratio 1, in headless
Brave on Apple silicon. They are in `EXPERIMENTS.md`; the camera and tile sets are those of `scripts/render-views.mjs`.

- **The frame grows with the number of splats drawn, not with the pixels.** Half the splats take 0.49 to 0.53 of the time; four times the
  pixels (device pixel ratio 2) cost 0 to 6 ms more on 3 million splats (E074).
- **Cost of a splat, M4 (E074, E076; four views of 1.0 to 3.9 million splats):** flat 4.0 to 5.5 ns, soft 8.0 to 9.0 ns, surface 9.0 to
  11.2 ns. **M1 (E064, Sasebo harbour, 3.3 million):** flat 5.5 ns, soft 10.6 ns. The map without the splats takes 4 to 7 ms a frame on both.
- **Soft is flat twice** (1.5 to 1.8 times on the M1, 1.85 on the M4); surface costs about as much as soft (1.00 to 1.06 times, E067).
- **Cheaper drawing was not found** on the M4: a depth-only program for the visibility pass, an early cull in the vertex shader and a
  quaternion decode without a dynamic index each changed the time by 0 to 3 % (E075); one primitive a splat (a point or one large
  triangle) was 2.4 to 3.3 times slower than the quad (E076).
- **The current limit** is `min(maxBytes, maxSplats * 12)` in `selectBudgetedTiles` (`demo/src/mixed-selection.ts`): at 12 bytes a
  splat, 40 MB is 3.3 million splats, so the byte limit is the one that binds and `?splats=` rarely does. It is the same on every
  device.

## What is a guess

- That the cost per splat is the same across views of one device. It varied by about 20 % between the four views measured on the M4
  (4.0 to 5.5 ns for flat; splat size and depth complexity differ); a model of one number per look and device is therefore an estimate, not a law.
- Where the cost comes from. Three guesses were tried and refuted (E075, E076); the real cause is not known (the M1 or an iPhone under
  Xcode's Metal frame capture would show it). The proposal does not need to know it, only that the cost scales with the splat count.
- Everything on iPhone and Safari: nothing has been measured there. The timer query used here (`EXT_disjoint_timer_query_webgl2`) is
  not available in every browser; Safari is the doubtful one.

## Proposal

1. **A target.** A frame time in milliseconds (`?frame=<ms>`, default chosen by hfu; hfu's decision on 2026-12-06 was that the new look
   may cost no more than the soft look does today, about 35 to 40 ms at the heaviest views on the M1, which is also what the target
   would be set to at first). The budget in splats is then `(target - map time) / cost per splat of the look in use`.
2. **A cost per splat.** Measured by the layer, not assumed: the layer already times its own draw (`lastRenderMs`, CPU) and could
   wrap its draw calls in a timer query where the browser has one, keeping a smoothed ns-per-splat for the look in use. Where there
   is no timer query, the animation-frame interval says only whether a frame was over its time (an interval above the display's
   refresh), not how much room there was: use it only to lower the budget, slowly, never to raise it above the fixed limit.
3. **The hand-over.** The layer (or a small module next to it) exposes one number, the splat budget, and the viewer passes it as
   `maxSplats` to `selectBudgetedTiles` in place of `budgetSplats`. The byte limit stays as a separate cap (GPU memory, E055 and
   the tile cache are about bytes, not time).

### What changes, and what does not

| Changes | Does not change |
| --- | --- |
| the value of `maxSplats` handed to `selectBudgetedTiles` (`demo/src/main.ts`, where `budgetSplats` is read) | `selectBudgetedTiles` itself, its rule (coarsest cover first, then refine the nearest) and its order |
| a small module that turns a smoothed cost and a target into a budget | the tile format, the builders, the tile files, PMTiles |
| the layer's reporting of its own cost (a read-only number) | the looks and what they draw; the default look |
| | the byte limit and the retained buffers (E055); the cover (E066) |

## Problems to expect

- **A budget that oscillates.** A lower budget drops detail, the frame gets cheaper, the budget rises, the detail comes back. Needs a
  slow filter and a dead band (change the budget only when the cost has moved by more than about 10 % for a second or more), and a
  rise slower than a fall. E056 and E060 already measure how often the selection takes back detail it has loaded; the budget must not
  add to that churn.
- **Loading order.** A lower budget in the middle of a load changes which tiles are wanted; tiles already asked for may no longer be.
  The budget should change at the moments the selection is recomputed anyway, not on its own timer.
- **Tours.** A tour must show the same picture each time it is played, on one device and between devices as far as can be. A
  budget that follows the frame time makes the picture depend on the machine's load. Proposal: **tours and the frame renderer
  (`?render=`) keep a fixed budget** (as `?hold=1` already holds the set); the adaptive budget applies to interactive viewing only.
- **No timer query.** Then the cost per splat is a table by look (from E064, E074) scaled by nothing, or the fixed limit as today.
  A device that cannot be measured must not draw less than it does today.
- **A moving camera is not a still one.** The cost was measured on still frames; with a moving camera the tiles that arrive and are
  uploaded (up to 9 ms a frame, E055) add to it. The model should leave that room.
- **The look changes the cost.** Switching flat, soft and surface changes the budget by a factor of two; the budget follows the look.

## Experiments to settle it

1. The cost per splat over many views and both looks, on the M1 and the M4 (the numbers above come from few views); the spread
   decides whether one number per device and look is enough.
2. The same on an iPhone and in Safari (a real device, hfu's): is there a timer query; what do the frame intervals say.
3. A replay of a long pan with the budget following a simulated cost (`scripts/simulate-selection.ts` and `simulate-loading.ts` take a
   budget already): does the budget oscillate, and how much detail is taken back compared with the fixed budget.
4. A pan and a tour on the M1 in the browser, fixed against adaptive: frame intervals (`?record=1`) and what the eye sees.

## AGENTS.md

AGENTS.md says to optimize only after the naive implementation exposes a problem, and not to complicate the data model. Both hold
here. The problem is exposed: the soft look takes 1.5 to 1.8 times the flat look's frame time on real views (E064), 30 ms and more at
3 million splats, and the fixed limit is the same for a laptop and for a phone. The proposal touches no data model (no tile, no
format); it changes one number handed to the selection, and keeps today's numbers as the fallback.

## For the loading side (みちゆき) to judge

- Does the selection tolerate a `maxSplats` that changes between calls? (`selectBudgetedTiles` is a pure function of its arguments, so
  by reading yes; the streamer's wanted set and the cache may not.)
- Where is the right moment to recompute the budget: every selection, or only when the camera has settled?
- Does the cover (E066) count against the budget?
- Is `?splats=` still wanted as an override once there is a budget from the frame time?
