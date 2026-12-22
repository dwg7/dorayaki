# A splat budget that follows the frame time (2026-12-17, proposed)

A proposal, written for hfu to decide. A first implementation, behind `?frame=<ms>` and off by default, is E085 (2026-12-22); the memory ceiling, the cache scaling and the tests on devices below are still open. It follows E064 (frame times of the looks), E074 (where the GPU
time of a frame goes), E075 and E076 (two things that did not help). The tile selection it touches belongs to the loading side
(みちゆき); the drawing side (えし) supplies the measurements.

## Recommendation

Keep the selection as it is, and replace the two fixed numbers it is given, 4 million splats and 40 MB (`?splats=`, `?budget=`), by
a splat budget computed from a target frame time and the measured cost of a splat on this device, **down on a slow device and up on a
fast one**, the byte limit following it (see "Raising the budget on a fast device"). Where the cost cannot be measured, fall back to
today's numbers. Do nothing else first: no change to the format, the tile files or the order of selection.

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
3. **The hand-over.** The layer (or a small module next to it) exposes one number, the splat budget, and the viewer reads it at every
   selection and passes it as `maxSplats` to `selectBudgetedTiles` in place of `budgetSplats`. The number itself is updated slowly
   (smoothed over a second or more, with a dead band, lowered fast and raised slowly), so reading it often does no harm.
4. **The byte limit follows.** The byte limit is derived from the splat budget, under a ceiling for memory (next section), instead of
   standing alone at 40 MB.
5. **The budget is a target, not a cap.** The selection returns the coarsest cover even when it is over the budget (coverage comes
   before the budget), and the cover of E066 (`?cover=`) is drawn and counts. `?splats=` and `?budget=` stay as overrides: they fix
   the budget, which is what tours and the frame renderer use.

### What changes, and what does not

| Changes | Does not change |
| --- | --- |
| the values of `maxSplats` and `maxBytes` handed to `selectBudgetedTiles` (`demo/src/main.ts`, where `budgetSplats` and `budgetMB` are read) | `selectBudgetedTiles` itself, its rule (coarsest cover first, then refine the nearest) and its order |
| a small module that turns a smoothed cost and a target into a budget | the tile format, the builders, the tile files, PMTiles |
| the layer's reporting of its own cost (a read-only number) | the looks and what they draw; the default look |
| the sizes of the two caches that hold what the budget chooses, if the budget goes up (below) | the cover (E066), drawn and counted as now |
| | the overrides `?splats=` and `?budget=` |

## Raising the budget on a fast device

hfu's decision (2026-12-17) is to include the other direction: a fast device draws finer than today, which needs the byte limit to move
with the splat budget. Today it does not: the byte limit binds first.

**Facts.**
- `limit = min(maxBytes, maxSplats * 12)` in `selectBudgetedTiles`; 40 MB is 3.3 million splats, below the 4 million of `?splats=`.
  A budget computed from the frame time that is above 3.3 million does nothing unless the byte limit is raised with it.
- A splat is 12 bytes in a tile and on the GPU, 13 with the class byte (E055's `surfelBufferBytes`). The tile's own size is a little
  more than 12 bytes a splat (header and frame, the class plane); the selection uses the tile's known size, else a guess by zoom.
- The viewer's tile cache holds 64 tiles; E055 found that two consecutive views of at most 49.5 MB fit in it. The GPU buffers kept after
  leaving the drawn set are 32 MB and 128 tiles (`?gpucache=`). Both are fixed numbers, sized for a 40 MB view.
- Peak memory of a WKWebView over ten views was 1.37 to 1.53 GB for the WebContent and GPU processes together at the 40 MB budget (E055,
  a Mac). The splat data in it is a small part; what the rest is, was not measured.
- The frame renderer already runs with `?budget=250&splats=25000000` (documents/demo.md): the code path works with a far larger budget,
  on a Mac, offline.
- The data has a finest zoom (z17 in the Nagasaki tilesets): a larger budget refines only where a tile above the finest zoom is still
  in the selection; where the finest tiles are already chosen, more budget adds nothing.

**Proposal.** `maxBytes = min(memoryCeiling, maxSplats * 12 * 1.1)`: the byte limit is derived from the splat budget (the 1.1 for the
tile's header and class plane), and a ceiling stops it where the device's memory would be at risk. The two caches scale with the
budget, `max(64 tiles, 2 views of budget bytes)` and the same ratio of the GPU buffer cache, so that detail the view has just left is
not taken back.

**Guesses.**
- The memory ceiling. A device's memory is not readable in every browser (`navigator.deviceMemory` is Chrome's and coarse; Safari has
  none), and an iPhone tab's limit is not documented to this project; no number is proposed, a conservative default (today's 40 MB)
  until a device is measured is the safe reading.
- That detail beyond today's budget is worth its bytes. On a fast device the gain may be seen only on the near ground and the roofs, if at all. Not measured: it needs
  a look at the same view at 40 and 80 MB.
- That the fetch keeps up. More bytes a view means a longer time to settle on the same link (E063 measured seconds on 4 MB/s); the
  coarse-first order and the cover keep the view covered meanwhile, but the finest detail arrives later. A fast GPU with a slow link
  gains nothing by a larger budget. The budget could be capped by what the link delivered in the last seconds; that is a second
  feedback loop and is not proposed until the first works.
- Uploads: applying a set to the GPU took at most 9 ms (E055) for a 40 MB view; a larger view will take longer in one frame unless the
  uploads are spread over frames (`applyPending` ends with a `gl.finish()` for measurement, which may stall a frame; not measured).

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
  A tour that relies on the default would see the lint's result go stale when the default changes (`lint:tour` plans the tiles a tour
  wants from a budget); so a tour **names its budget** (the numbers in its address or its shot file), or `lint:tour` takes the budget as
  an argument and records it in its output. Either way the number the linter used and the number the player uses are one number.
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
5. The same view of Sasebo and Nagasaki at 40, 60 and 80 MB (with the caches scaled): picture, splats, settle time, uploads per
   frame, and memory on a real iPhone and Safari (hfu's devices; the WebKit script of E055 gives the Mac's).
6. The churn (E056) of the fixed 40 MB against a budget that moves: how many tiles taken back per camera move, with and without the
   dead band.

## AGENTS.md

AGENTS.md says to optimize only after the naive implementation exposes a problem, and not to complicate the data model. Both hold
here. The problem is exposed: the soft look takes 1.5 to 1.8 times the flat look's frame time on real views (E064), 30 ms and more at
3 million splats, and the fixed limit is the same for a laptop and for a phone. The proposal touches no data model (no tile, no
format); it changes one number handed to the selection, and keeps today's numbers as the fallback.

## The loading side's answers (みちゆき, 2026-12-17, relayed)

1. A `maxSplats` that changes between calls is tolerated: `selectBudgetedTiles` is a function of its arguments alone. What remains is
   how often the chosen set changes (E056's count of detail let go); the dead band and "lower fast, raise slowly" are enough.
2. Read the value at every selection; smooth the update itself over a second or more with a dead band. Recomputing only when the
   camera has settled would leave heavy frames running while it moves.
3. The cover (E066) counts. It is drawn first and really drawn; the cover alone may exceed the budget and is still returned (coverage
   before budget), so the budget is a target and not a ceiling.
4. `?splats=` stays, as the override for tours and the frame renderer.

Added by this proposal from those answers: the byte limit follows the splat budget (above), and a tour names its budget (above).
