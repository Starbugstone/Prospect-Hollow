# Eras: open River & Rail and its railway

**Known failure (product defect).** This journey fails until the game is fixed: the railway
opening throws while it is created. Never record it as passed without a run that ends in
`PASS`.

**Prerequisites:** fresh runner stack and passing doctor. No account. The script imports
a finished Frontier town with 60 wins and one hammer through the game's save import.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" eras`.
**Implementation:** `testing/browser/era-progression.cjs`.

1. Open `/play`, then Build. Click **Next era**. The cinematic **A new era for Prospect
   Hollow** shows **THE TOWN YOU BUILT**, then **BUILDING THE NEXT CHAPTER**. The saved
   transition stays pending while it plays.
2. Let it finish and click **Explore the new era**. The town is in `river-rail` and the
   transition is no longer pending. Dragging the map turns the camera.
3. Open Build again and click **Railway station**. One hammer starts it and **The
   railway comes to Prospect Hollow** plays. Its saved state is `pending` until
   **Continue →**, then `seen`. Dragging still turns the camera.
4. Reload. The era, station, hammer count and seen states are unchanged, no cinematic
   replays and dragging turns the camera.

Before the era, after each opening and after the reload, the script waits until no scene
holds the camera, drags a free part of the map and expects the camera to move. It logs
each result and reports a fixed camera at the end, together with page and console errors
and their stacks, so one run shows every effect.

**Cause:** for a layout change the town defers its new layout, but `TownScene.vue` starts the
presentation at once. `TownRailwayOpening.js` then builds the rails for a town that has
none yet and reads `null.traverse`. PR #105 (`fix/railway-opening-new-station`) fixes it.

Evidence: `eras.log`, `artifacts/era-progression/` (`era-working.png`, `river-rail.png`,
`railway.png`, `result.json`). Look at the screenshots: the script checks captions and
saved state, not framing. [Cinematics](cinematics.md) measures terrain clearance.
This covers the first era change and the railway only. It does not cover later eras,
the Moon journey, monument unveilings or skipping a cinematic.
