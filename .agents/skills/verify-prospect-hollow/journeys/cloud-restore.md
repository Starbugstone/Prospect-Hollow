# Save history: restore an earlier save on two devices

**Prerequisites:** those of [Cloud saves](cloud-save.md), including a fresh `start` after
a frontend change.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" cloud-restore`.
**Implementation:** `testing/browser/cloud-save.cjs` with `PH_CLOUD_RESTORE=1`.

1. The phone registers, backs up Juniper Bend and builds the well. The laptop signs in
   and opens the town, as in steps 1 to 3 of the cloud save journey.
2. Laptop: **My towns** → **More** → **Save history** → **Restore** on the oldest save →
   **Restore this save**. The server's current save goes back to no well, under a higher
   revision than the save it replaced. The laptop itself shows **Saved** and offers
   **Build for free** again without a reload, and also after a reload without the server,
   which shows the town this device stored.
3. The phone reloads and offers **Build for free** too. It rebuilds the well, which
   uploads and shows **Saved**.

The first live runs of this journey found that **Restore this save** always failed: the
screen passed a Vue proxy, which IndexedDB cannot store (fixed by PR #111). The status
stayed at **Backup paused** and the server kept the newer save. `save-durability.cjs`
missed it because it calls `restoreSave` with a plain object instead of using the screen.
`testing/save-history.test.js` holds the focused regression.

Evidence: `cloud-restore.log`, `artifacts/cloud-restore/` (`phone-saved.png`,
`laptop-reloaded.png`, `result.json` with the revisions; `failure-N.png` per device after
a failure).
