# Cloud conflict: two devices play the same town offline

**Prerequisites:** those of [Cloud saves](cloud-save.md), including a fresh `start` after
a frontend change.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" cloud-conflict`.
**Implementation:** `testing/browser/cloud-conflict.cjs`.

1. The phone registers and backs up Copper Ford. The laptop signs in with a second link
   and opens the town. Both show **Saved**.
2. Both lose their connection. The phone uses **Build for free** for the well; the laptop
   uses **Skip tutorial** and has no well. Both show **Offline**.
3. The phone reconnects: its well reaches the server under a higher revision.
4. The laptop reconnects and shows **Compare saves**. The server still holds the phone's
   save. The laptop chooses **Switch to this save** → **Switch save**: the server's town
   has no well under a new revision, and the phone's save stays in the history.
5. Both reload, show **Saved** and offer **Build for free** again. Neither uploads anything.

Uncaught page errors and any API reply of 500 or above fail the check.

Evidence: `cloud-conflict.log`, `artifacts/cloud-conflict/` (`offline-*.png`,
`conflict-toast.png`, `conflict-compare.png`, `chosen-*.png`, `steps.json` with the
revisions; `failure-*.png` per device after a failure).
Not covered: keeping the cloud save instead, wins made on both devices, and the server's own
refusal of an outdated upload: the game sees the newer revision before it uploads.
