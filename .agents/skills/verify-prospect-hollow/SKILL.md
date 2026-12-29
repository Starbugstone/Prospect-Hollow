---
name: verify-prospect-hollow
description: Run Prospect Hollow's isolated Docker journeys for valley construction, puzzles and unlimited moves, mine feedback and museum replay, era and railway openings, Moon input and labels, Moonstones, cinematic terrain clearance, accounts and cloud saves, backup files, share links and public pages. Use to verify gameplay, settlement or save changes and to maintain these recipes.
---

# Verify Prospect Hollow gameplay

From the repository root, run:

```bash
bash scripts/verify-gameplay.sh all
```

Read [the feature map](feature-map.md) for coverage and the relevant journey before
interpreting a result. The runner uses the existing standalone Playwright checks,
Node 24, software WebGL, and a fresh PostgreSQL database. All checks run in Docker.
Accounts are created in that database, and sign-in emails go to a mailbox inside the
stack. These journeys do not prove delivery by a real mail provider, full campaign
completion, or every settlement interaction. The map lists what is
[not covered](feature-map.md#not-covered). When a journey finds a product defect, keep it
strict and record it in the map as a known failure with its cause, never as a pass.

`all` starts a fresh stack, migrates it, runs the read-only doctor, runs each journey,
and removes this run's containers, network and volumes even on failure. Docker image
caches and evidence under `output/verification/run-*` remain. A failed journey does
not stop the remaining journeys if a fresh doctor passes. A failed doctor blocks
further driving; its log is retained as `doctor-after-<journey>.log`.

For inspection or a single journey:

```bash
bash scripts/verify-gameplay.sh start
```

Use the exact printed directory as `RUN` in subsequent commands:

```bash
bash scripts/verify-gameplay.sh doctor "$RUN"
bash scripts/verify-gameplay.sh run "$RUN" valley
bash scripts/verify-gameplay.sh cleanup "$RUN" --dry-run
bash scripts/verify-gameplay.sh cleanup "$RUN"
```

`start` keeps the stack, including on setup failure, for diagnosis. Always clean it
up afterward. Never substitute the production Compose project. Cleanup accepts
only a run owned by this checkout; do not remove its ownership marker or reuse an
old run for a clean-state verification. Shared build-image caches are retained.
Use a new run directory for a rerun after changes: per-journey logs and `results.tsv`
are replaced when `run` is repeated in the same directory.

Docker and Compose must be available, with network access for images and npm.
Dependencies have a per-run volume. Vite mounts this checkout and may regenerate
the ignored mesh chunks through the existing `predev` command. Avoid changing
source during a run. The backend image is built from this checkout before startup;
its `backend/src` is mounted read-only. Host ports are allocated by Docker and
printed by the doctor. Browser checks share Vite's network namespace and use
`127.0.0.1:5173`, so Web Locks work on a trusted localhost origin. The `cloud-*` journeys
and `french-failures` open the packaged game from the backend image instead: after a frontend change,
run them on a fresh `start`.

The doctor prints checkout, commit, source mounts, ports and backend schema readiness,
then opens the signed-out town and login form. It checks anonymous account rejection;
it does **not** authenticate an account; the cloud save journey does. Other gameplay
fixtures are local browser saves.

Evidence includes `commit`, `status.txt`, `working-tree.patch` (including untracked
source), setup logs, `doctor.log`, per-journey logs, `results.tsv` and `artifacts/`.
Keep failed-run evidence. Report each journey as clean, changed, blocked, or a product
defect, with its run path and tested commit. Fix recipe drift or automation gaps here;
report product defects separately. Unexecuted or unreachable recipes remain drafts.

To show that a check can fail, run its injected failure in a separate run directory:
`PH_PUZZLE_INJECT_MOVE_CAP=1` with `puzzle`, `PH_CLOUD_SAVE_DROP_UPLOADS=1` with
`cloud-save`, or the obstructed view in [cinematics](journeys/cinematics.md).

When the map changes, rerun the affected journeys from a fresh `start`, exercise
helper failures and cleanup's dry run, then confirm artifacts survived teardown.
Follow `AGENTS.md` for additional checks and delivery on the current branch.
