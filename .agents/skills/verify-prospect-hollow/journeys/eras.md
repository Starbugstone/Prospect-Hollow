# Eras: open River & Rail and its railway

**Prerequisites:** fresh runner stack and passing doctor. No account. The script imports
a finished Frontier town with 60 wins and one hammer through the game's save import.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" eras`.
**Implementation:** `testing/browser/era-progression.cjs`.

1. Open `/play`, then Build. Click **Next era**. The cinematic **A new era for Prospect
   Hollow** shows **THE TOWN YOU BUILT**, then **BUILDING THE NEXT CHAPTER**. The saved
   transition stays pending while it plays.
2. Let it finish and click **Explore the new era**. The town is in `river-rail` and the
   transition is no longer pending.
3. Open Build again and click **Railway station**. One hammer starts it and **The
   railway comes to Prospect Hollow** plays. Its saved state is `pending` until
   **Continue →**, then `seen`.
4. Reload. The era, station, hammer count and seen states are unchanged, and no
   cinematic replays.

Page and console errors fail the check; their stacks are in the log.

Evidence: `eras.log`, `artifacts/era-progression/` (`era-working.png`, `river-rail.png`,
`railway.png`, `result.json`). Look at the screenshots: the script checks captions and
saved state, not framing. [Cinematics](cinematics.md) measures terrain clearance.
This covers the first era change and the railway only. It does not cover later eras,
the Moon journey, monument unveilings or skipping a cinematic.
