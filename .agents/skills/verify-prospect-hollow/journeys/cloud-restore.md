# Save history: restore an earlier save on two devices

**Known failure (product defect).** This journey fails until the game is fixed; a failure
at step 2 is the expected result today, not a broken recipe. Never record it as passed
without a run that ends in `PASS`.

**Prerequisites:** those of [Cloud saves](cloud-save.md), including a fresh `start` after
a frontend change.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" cloud-restore`.
**Implementation:** `testing/browser/cloud-save.cjs` with `PH_CLOUD_RESTORE=1`.

1. The phone registers, backs up Juniper Bend and builds the well. The laptop signs in
   and opens the town, as in steps 1 to 3 of the cloud save journey.
2. Laptop: **My towns** → **More** → **Save history** → **Restore** on the oldest save →
   **Restore this save**. The server's current save goes back to no well, under a higher
   revision than the save it replaced.
3. The phone reloads and offers **Build for free** again. It rebuilds the well, which
   uploads and shows **Saved**.

**Cause:** `src/components/account/TownManage.vue` keeps the history and the chosen entry in
deep `ref`s and passes the resulting Vue proxy to `restoreSave`. IndexedDB cannot
clone a proxy (`DataCloneError`), so the upload is never staged. The laptop shows
**Cloud saving is paused** and the save status **Backup paused**; the server keeps
the newer save. `save-durability.cjs` passes because it calls `restoreSave` with a plain
object instead of using the screen. PR #111 (`fix/save-history-restore`) fixes it.

Evidence: `cloud-restore.log`, `artifacts/cloud-restore/` (`failure-1.png` is the laptop;
`result.json` only after a pass).
