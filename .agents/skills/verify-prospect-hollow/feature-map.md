# Gameplay and settlement verification map

Start and run everything: `bash scripts/verify-gameplay.sh all`.
Doctor: `bash scripts/verify-gameplay.sh doctor "$RUN"`.
Cleanup: `bash scripts/verify-gameplay.sh cleanup "$RUN"` (preview with `--dry-run`).
Evidence: the printed `output/verification/run-*` directory, outside Docker volumes.

| Feature                                                                             | Journey                                                | Entry point                                   | Source anchors                                                                                                                                                                              | Last full pass |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Free valley construction, Town & saves menu, device persistence                     | [Valley](journeys/valley.md)                           | `/play` → Build                               | `src/components/town/TownView.vue`, `src/components/SaveStatusPill.vue`, `src/composables/useNextStepAction.js`, `src/data/guidance.js`, `src/stores/campaignStore.js`                      | 2026-12-25     |
| Bug-report run log, free reshuffle, win past move 150 and the speed target          | [Puzzle](journeys/puzzle.md)                           | `/play` → Build → level 1                     | `src/stores/gameStore.js`, `src/components/MineHeader.vue`, `src/components/SettingsDrawer.vue`, `src/components/VictoryModal.vue`                                                          | 2026-12-25     |
| Mine tips, celebrations, power targeting                                            | [Mine](journeys/mine.md)                               | `/` → prepared mine level                     | `src/App.vue`, `src/components/MineTip.vue`, `src/components/ArcadeBanner.vue`, `src/components/PowerUpBar.vue`, `src/components/GuidanceTip.vue`                                           | 2026-12-25     |
| Museum continuous replay and local records                                          | [Continuous replay](journeys/continuous-navigation.md) | `/play` → More → Museum                       | `src/components/town/TownMuseum.vue`, `src/App.vue`, `src/stores/campaignStore.js`                                                                                                          | 2026-12-25     |
| Next era, railway opening, saved cinematic state                                    | [Eras](journeys/eras.md)                               | `/play` → Build → Next era                    | `src/components/town/TownView.vue`, `src/components/town/TownScene.vue`, `src/game/town/TownPresentation.js`, `src/game/town/TownRailwayOpening.js`                                         | 2026-12-25     |
| Moon parcel label and hidden-name tap, Enter/Escape and drag orbit                  | [Moon input](journeys/moon-input.md)                   | `/moon-input-test` (fixture)                  | `src/components/town/TownMoonView.vue`, `src/game/town/moon/MoonScene.js`, `src/game/town/TownTapGesture.js`, `src/game/town/TownControls.js`                                               | 2026-12-25     |
| Moon label layout and the Quiet Stone with names off                                | [Moon labels](journeys/moon-labels.md)                 | `/moon-label-test` (fixture)                  | `src/components/town/TownMoonView.vue`, `src/game/town/moon/MoonLabelLayout.js`, `src/styles/town.css`                                                                                      | 2026-12-25     |
| Moonstone sale, cancellation, collection and saved counters                         | [Moonstones](journeys/moonstones.md)                   | `/moonstone-resource-test` (fixture)          | `src/components/town/TownMoonstoneWorkshop.vue`, `src/components/town/TownMoonView.vue`, `src/game/town/moon/MoonLotStatus.js`, `src/stores/campaignStore.js`, `src/data/moonstones.js`     | 2026-12-25     |
| Cinematic terrain clearance and reduced-motion camera hold                          | [Cinematics](journeys/cinematics.md)                   | `/cinematic-terrain-{valley,moon}` (fixtures) | `src/game/town/TownPresentation.js`, `src/game/town/TownLandscape.js`, `testing/browser/cinematic-terrain.cjs`                                                                              | 2026-12-25     |
| Account by email link, cloud save, second device, backup file, share link, sign-out | [Cloud saves](journeys/cloud-save.md)                  | `/play` → Town & saves (packaged game)        | `src/components/SaveStatusPill.vue`, `src/components/account/`, `src/services/syncService.js`, `src/composables/useSaveImport.js`, `src/components/community/VisitRoot.vue`, `backend/src/` | 2026-12-25     |
| Save history restore on two devices                                                 | [Save history](journeys/cloud-restore.md)              | Town & saves → My towns → Save history        | `src/components/account/TownManage.vue`, `src/services/syncService.js`, `src/services/recoveryDatabase.js`                                                                                  | 2026-12-25     |
| Two devices offline, comparing saves and choosing one                               | [Cloud conflict](journeys/cloud-conflict.md)           | Town & saves → Compare saves                  | `src/components/account/SaveRecoveryDialog.vue`, `src/services/syncService.js`, `src/services/recoveryDatabase.js`                                                                          | 2026-12-29     |
| Share-link visit, privacy page reload, newer saves kept read-only                   | [Public pages](journeys/public-pages.md)               | `/visit`, `/privacy`, `/play`                 | `src/components/community/VisitRoot.vue`, `src/components/privacy/PrivacyPage.vue`, `src/services/appRoute.js`                                                                              | 2026-12-25     |
| French failure messages, stopped worker, newer save, startup error                  | [French failures](journeys/french-failures.md)         | `/play` (packaged game)                       | `src/i18n/index.js`, `src/i18n/problems.fr.json`, `src/services/backgroundJson.js`, `src/services/townStorage.js`                                                                           | 2026-12-29     |

Each journey uses a fresh browser context. The fixtures create Twin Hollows, Quiet
Signal or Returning Spring towns directly. The mine, puzzle and era journeys use prepared saves or
change counters, boards and celebrations in the live stores. Campaign completion and
unlocks require separate evidence.

## Not covered

No journey drives these surfaces; do not claim them from a passing `all`:

- the pretend ad between puzzles (`src/components/breaks/`, off for players):
  `testing/browser/puzzle-breaks.cjs` checks it outside the runner;
- changing the account email, deleting a town or account, and a second account on the same
  device (`src/components/account/`; a known failure, see below);
- a real mail provider and MySQL hosting;
- later eras, the journey to the Moon, monument unveilings in play, raids and VIP visits;
- a live visit with two players, and the support console (`/admin`);
- the **Building labels** setting itself, a device without WebGL, physical phones.

## Known failures

- A second account cannot back up a town on a device where another account backed one up
  and signed out: "This town ID is already attached or was deleted." The device's copy keeps
  the first account's town ID (`attach()` in `src/services/townStorage.js`). Issue #138 holds the
  steps; no journey covers it until it is fixed.

## Related checks

- Account conflicts, expiry and recovery: `testing/browser/connection-screens.cjs`,
  `session-expiry.cjs`, `save-durability.cjs` (mocked network), backend tests and
  [hosting instructions](../../../docs/backend/hosting.md).
- Board motion: `testing/browser/board-motion.cjs`; mandatory when gravity,
  board animation or board shapes change, as described in `AGENTS.md`.
- Unlimited moves and late completion: `testing/chapter-progression.test.js`.
- Completed obstacle rendering and cell marker bounds: `testing/completed-board-markers.test.js`.
- [Crystal seam levels](../../../docs/crystal-seam-levels.md), 547–606:
  `testing/browser/new-crystal-trials.cjs` drives five prototype entries, and
  `testing/levels/crystal-seam-calibration.test.js` checks campaign tuning.
- [Starway levels](../../../docs/starway-levels.md), 607–690: `testing/starbridges.test.js` for the
  starbridge rules, and `testing/browser/starbridge.cjs` for a real crossing by touch at phone
  sizes. `PH_LEVEL`, `PH_LOCALE`, `PH_REDUCED=1` and `PH_SHOTS=<folder>` pick the case; a run
  that takes pictures needs one viewport at a time (`PH_SIZES=390x844`).
- Parcel geometry, map cameras, shared build flow and settlers: the regression
  files named in `AGENTS.md`. The Moon input fixture taps one parcel
  label and one parcel with names off, not every parcel state.
- Phone commission pill clearance and deferred Moon era handoff:
  `testing/town-label-hud.test.js` and `testing/era-cinematic-handoff.test.js`.
- Whole-campaign completion and stars: `npm run test:levels` in Docker.

The runner's 20-minute per-check timeout detects stuck automation. It does not
change gameplay, puzzle moves, optional speed bonuses, or progression.

## Audited run: 25 December 2026

Outcome: **changed**. A read-only source pass covered every existing journey, then each
journey ran through the runner, in several isolated stacks. All run directories below are
under `output/verification/`.

| Journey           | Result                                 | Commit     | Run                          |
| ----------------- | -------------------------------------- | ---------- | ---------------------------- |
| Valley            | changed (notes), passed                | `e8fda1a1` | `run-20261225-050951-PAb8IA` |
| Puzzle            | new, passed                            | `073efaee` | `run-20261225-105643-KhcntP` |
| Mine              | changed (notes), passed: 120 scenarios | `68e65716` | `run-20261225-060652-PjG8qr` |
| Continuous replay | changed (notes), passed                | `e8fda1a1` | `run-20261225-050951-PAb8IA` |
| Eras              | new, passed                            | `073efaee` | `run-20261225-105643-KhcntP` |
| Moon input        | changed (checks), passed               | `e8fda1a1` | `run-20261225-050951-PAb8IA` |
| Moon labels       | changed (checks), passed               | `073efaee` | `run-20261225-105643-KhcntP` |
| Moonstones        | changed (notes), passed                | `351e3460` | `run-20261225-040957-5Ic2kV` |
| Cinematics        | changed (notes), passed: 48 shots      | `68e65716` | `run-20261225-060652-PjG8qr` |
| Cloud saves       | new, passed                            | `073efaee` | `run-20261225-105643-KhcntP` |
| Save history      | new, passed                            | `073efaee` | `run-20261225-105643-KhcntP` |
| Public pages      | added to the runner, passed            | `88f41f00` | `run-20261225-072412-7PO1oS` |

- Both journeys that found a defect failed from their first run, on `25df1390`
  (`run-20261224-174433-d4CyxU`): Save history, then still part of `cloud-save`, on the defect
  that PR #111 fixes, and Eras on the railway error that PR #105 fixes.
- Injected failures: dropped uploads failed Cloud saves at the level 1 well
  (`run-20261225-055737-GKHU3F`), and the move cap failed Puzzle at the next move
  (`run-20261225-071842-NgPT6W`). An earlier cap allowed one more move and did not fail
  when that move won.
- The review of PR #120 made these checks stricter, so the five journeys it changed ran again
  on `073efaee`. Four more injected failures stopped at their own check there: a sign-out
  that only clears the browser's cookie and a blocked request while signed out (Cloud saves),
  a restore that is not stored on the laptop (Save history), and names hidden on the map (Moon
  labels). Their scripts and logs are in that run's `injected/`, and the pictures of the first
  three in `artifacts/injected/`; the last one stops before its first picture.
- Repaired checks: Moon input and labels tested for elements the game no longer has.
  They now reject any list or dialog over the map; Moon input also taps a parcel with
  names off. The first new cloud journeys shared one account, so the second always failed;
  each run now registers its own.
- One Moon input attempt was blocked before it started, when the doctor's browser closed
  on a heavily loaded machine. The rerun above passed.

## Audited run: 10 November 2026

Outcome: **changed**. A read-only source wave covered every journey; one
coordinator ran the real browser journeys serially on the isolated stack.
The source audit corrected mine UI anchors, narrowed Moon input coverage claims
and documented the Moonstone fixture's fixed cooldown prop. Cinematics now have
their own recipe and runner entry, linked to the shared cinematic skill.

`start`, its doctor and `run all` passed on base commit
`cc2c5a21a609b40767722148a77ddedf617f7ed8` with the pending changes recorded in
`output/verification/run-20261110-190930-j7GBht/verified-working-tree.patch`.
The original camera fix preceded this upkeep pass; its product changes are
separate from the skill and harness corrections. Repository rules require direct
`preprod` commits and push, so this pass uses those instead of an audit PR.

- Valley: **clean**, free construction, immediate menu access and reload.
- Mine: **changed**, corrected source anchors; all 120 feedback configurations
  passed. The additional continuous-navigation journey passed its EN/FR layouts,
  animation guard and saved counters too.
- Moon input: **changed**, accurate coverage wording; all six configurations passed.
- Moonstones: **changed**, documented cooldown coverage limit; saved counters passed.
- Cinematics: **changed**, new journey; 48 rendered keyframes and sampled terrain
  rays passed across both maps, two viewports and two camera starts. A silent
  lunar clip and frame timing/pose metadata were captured.

The cinematic harness first exposed a false-positive risk from the valley's
batched mesh layer and child order. The corrected audit discovers source terrain,
includes the separate mine shoulder, enables its layer, and requires a downward
ground self-check. An injected obstructed view failed for the expected terrain
intersection; the runner then successfully reran doctor. Failure evidence stays
in `cinematics-injected.log`, `mutation-runner.log` and
`doctor-after-cinematics.log`.

Evidence is under `output/verification/run-20261110-190930-j7GBht/`, including
`results.tsv`, per-journey logs, `audit-notes.md`, `artifacts/` and the camera
recording. The camera sweep and full application suite passed 260 files / 4,927
tests. Production build and bundle budgets passed. Browser fixtures and software
WebGL do not establish physical-phone performance, caption/audio correctness or
every possible camera pose.

The puzzle frame budgets passed, but the town gate failed at 42.9 ms of script
per frame against 35 ms. A separate five-sample alternating comparison also
failed on the unchanged baseline: median 41.6 ms (39.4–60.7), versus 42.9 ms
(42.0–62.7) for the camera candidate. The spread exceeds the difference, so the
regression comparison is **inconclusive**; this is not a passed frame gate or a
performance improvement. Raw reports, failed assertions and a separate CPU
profile remain under `frame-comparison/`. No budget was raised and no unrelated
renderer optimization was included.

Cleanup's dry run and real teardown succeeded; screenshots, JSON reports and
the recording survived. Helper checks rejected invalid commands, unknown
journeys and foreign cleanup paths. Both skill validators and local link checks
passed in Docker. The shared cinematic skill resolves to one repository copy
from both machine-wide agent discovery directories.

## Verified run: 26 October 2026

`bash scripts/verify-gameplay.sh all` exited 0 on base commit
`e9a373a43f4d9e6d6b9a732b4c11fd491a456108` with the verification changes recorded in
`output/verification/run-20261026-134332-AdsP2w/working-tree.patch`.
The runtime scripts and settlement sources stayed unchanged during the run
(`tested-files.sha256` and `source-check.log`). Documentation results and Knip's
standalone-doctor entry were finalized separately.

All four journeys are **changed and passed**:

- Valley: new construction/reload journey, including the visible tutorial message.
- Mine: repaired fixture drift. Inventory now comes from a prepared save import;
  the production integrity guard correctly ignores direct inventory edits.
  All 120 level/language/mode/viewport configurations passed.
- Moon input: added camera stability assertions and six mouse/touch screenshots.
- Moonstones: added assertions against the serialized save and saved evidence.

No product code changed in this verification work. The separately committed Moon
Willowkin implementation is present in the tested base. Its dedicated visual check,
`testing/browser/moon-willowkin.cjs`, remains outside these four journey recipes.

Local evidence is under `output/verification/run-20261026-134332-AdsP2w/`:
`results.tsv`, `doctor.log`, the four journey logs, `artifacts/`, `build.log`,
`knip-rerun.log`, `source-check.log` and `cleanup.log`. Teardown removed the run's
containers, network and volumes; evidence survived.

Supporting checks under `output/verification/run-20261026-131549-bj5szo/` include
91 passing regressions (unlimited moves, build list, Moon parcels, valley tap camera,
Moonstones and tap gestures), formatting, shell syntax, and map links. Helper checks
confirmed a database outage returns a failing doctor, an unavailable Docker daemon
blocks startup, unknown journeys fail, foreign cleanup paths are refused, and
cleanup's dry run leaves the stack running. Skill validation and ESLint passed;
Knip passed after registering the standalone doctor as an entry point.
