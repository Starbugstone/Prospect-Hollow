# Prospect Hollow contributor rules

## Default development workflow

Follow [the game development workflow](docs/development-workflow.md) for changes.
Use the stages relevant to the task; documentation changes need content, link and
formatting checks rather than a gameplay run. All local checks still run in Docker.

For in-game cinematic videos, camera shots, monument unveilings and incident or VIP
insets, use [the shared cinematic skill](.agents/skills/prospect-hollow-cinematics/SKILL.md).
It applies to every agent working on these scenes, on the valley, Moon and future maps.

- Define the player-visible result and a check that can fail before implementing.
- When fixing a recurring mistake or protecting a permanent rule, add the smallest
  useful lint rule, shared contract or regression check. Demonstrate that it rejects
  the failure and accepts valid behavior; prefer behavioral checks over source-text matching.
- Reproduce puzzle bugs from a run log (seed and moves; Settings on preprod copies one) and keep it as the regression. Puzzle rules roll `gameRandom`, never `Math.random`; ESLint enforces it.
- For consequential state transitions, write the invariant and check relevant
  interleavings. Major state machines get a checked model in `docs/models/` (run
  `bash scripts/check-models.sh`); update it with the transitions it covers, and replay
  counterexamples against the implementation before calling them game bugs.
- Profile before optimizing frame code. Preserve build budgets, including the gzipped
  first download, and `testing/browser/frame-budget.cjs`. Browser measurements are not
  phone measurements. Use the project's browser verification recipes for changed
  journeys, and report checks actually run.

## Permanent gameplay rule: no move limits

The user has explicitly required unlimited puzzle moves. All contributors and
agents must preserve this rule unless the user explicitly reverses it.

- Never add move or turn caps, move-exhaustion failure, forced restarts, or any
  condition that blocks puzzle completion because a move count was reached.
- This applies to the normal campaign, every current and future chapter, side
  quests, and replays. Do not simulate unlimited moves with a large finite
  `maxMoves` value: gameplay must have no move budget.
- Never add a hard puzzle timer that prevents continued play or normal puzzle
  completion. Existing optional speed and score bonus thresholds may be missed;
  the player must remain able to continue and complete the puzzle normally.
- A recorded move count or elapsed time is a statistic, not a failure condition.
  Difficulty must come from coherent layouts, objectives, and mechanic
  combinations, while puzzles remain solvable with unlimited moves.
- A board with no legal match must remain recoverable, for example through the
  existing free reshuffle. Lack of a legal match is not move-budget exhaustion.
- Building construction measured in completed puzzles is allowed. For example,
  two completed puzzles to construct a landmark is a construction duration, not
  a cap on moves inside either puzzle.
- The user also explicitly permits optional event preparation countdowns with a
  completed-normal-puzzle budget and a persistent real elapsed-time deadline
  (including time away), whichever is reached first. These start only when the
  player accepts the event and are separate from
  move counts within a puzzle. They must never interrupt or fail an active puzzle,
  change its normal earnings, or block campaign progression. Budgets and expiry
  outcomes require their own agreed event design; do not infer
  a time cap for the puzzle from permission to time an optional event.
- Finite headless test budgets and runaway-cascade guards are diagnostics or
  technical protections, not gameplay move caps. Never expose them as a move
  allowance or use them to force a player to restart a puzzle.

When changing puzzle progression, preserve and run the regression coverage in
`testing/chapter-progression.test.js`, including matching beyond 100 moves after
the optional speed target has elapsed. Extend relevant regression coverage if a
new mechanic creates another route that might accidentally gate completion.

## Maintainable era and feature evolution

Keep repeated era configuration in one authoritative definition. When several
call sites express the same capability or rule, use a shared contract, helper or
factory so adding an era does not require repeating the same edits throughout
the game. Prefer the simplest abstraction that removes real duplication; do not
force class interfaces into JavaScript or abstract code with only one use.

Preserve existing gameplay, rewards and unlimited moves while refactoring.
Cover shared behavior and extension to a new era with meaningful regression
tests, including fallback behavior for unsupported or incomplete definitions.

Apply the same principle to shared feature lifecycles: future events, progression
tracking and cinematic presentation should use common contracts and lifecycle
helpers instead of duplicating state transitions, persistence or presentation
pipelines for each building. Keep feature-specific content in definitions and
reuse the shared implementation where behavior is the same. See
[the era architecture guide](docs/era-architecture.md) for the current contracts,
renderer registries and extension checks.

## Permanent board rule: completed obstacles leave no icon

The user requires that once the player completes a board obstacle, its icon
leaves the board. This is a hard rule for every current and future mechanic.

- A lit lantern or survey marker, a fired spore relay, a spent charge core, a
  collected fossil, a cut root knot, a broken seal, gate or stone, melted ice,
  a released chain and a thawed gem all render as an ordinary cell. Relic exits
  disappear once the last relic is delivered.
- Never keep a dimmed icon, a check mark, a tint or a coloured border on a
  completed cell. A short break or collection effect is fine, as long as it
  goes away.
- Every obstacle in `src/data/obstacles.js` needs a sample in
  `testing/completed-board-markers.test.js`; the test fails until a new obstacle
  has one, then checks that its completed cell matches a plain one.

## Permanent settlement map rules: the valley, the Moon and every future map

The user requires every settlement map to match the valley's polish and interaction.
New settlements reuse these contracts; they never get a reduced copy.

- **Taps never move the camera.** Tapping a building, parcel, monument site or villager
  (or its label) opens its popup or performs its tap action, and the camera stays put.
  Only explicit navigation (a Build or Projects row, a notice, a link to another
  building, cinematics) may move it. A tapped finish that grows the town skips the
  overview reframe too. `testing/town-tap-camera.test.js` covers the
  valley and `testing/moon-parcels.test.js` the Moon.
- **Every parcel is tappable in 3D**, with labels on or off, and shows a selection
  outline of its own shape. Every map settles taps through `createTapGesture`
  (`src/game/town/TownTapGesture.js`): one still pointer with the primary button, and
  the trailing click swallowed (`testing/town-tap-gesture.test.js`).
- **One gesture set.** Drag orbits, middle or right drag pans, wheel and pinch zoom.
  Maps create their camera only through `createTownControls`
  (`src/game/town/TownControls.js`); ESLint rejects direct OrbitControls imports, and
  `testing/town-controls.test.js` checks the gestures.
- **Map overlays hold only labels, action buttons and the header.** Lists, dropdowns,
  directories and letters belong in the Build, Story or More tabs. ESLint rejects
  `details`, `summary`, `ul`, `ol`, `select` and `dialog` in `MAP_OVERLAY_FILES`
  (`eslint.config.js`): both maps and every component drawn inside TownView's
  `.town-map-frame`. `testing/map-overlays.test.js` fails when the frame or a component
  drawn in it uses one, or when such a component is missing from that list.
- **Moon parcels share one pad shape.** Every Moon parcel stands on the same pad:
  building lots built, empty or under construction, monument sites open, in work or
  built, and any lot or site added later. The pad is currently an octagon. The drawn pad
  (`moonParcelPad`, drawn by `renderMoonBuilding` for every form), the upgrade glow, the
  tap target, the selection outline and the path ramps all read `MOON_PARCEL_SIDES` and
  `moonParcels()` in `src/data/moonSettlement.js`. Never draw a square glow or a
  differently shaped pad on a Moon parcel. `testing/moon-parcels.test.js` fails for a
  form, site state or future parcel that leaves the contract.
- **One build flow.** Every settlement uses the same Build tab list (the settlement on
  screen first), the same row tap (finish, buy with coins or build with a hammer) and the
  same construction reveal (`TownConstruction`) when a site starts. A tap on a worksite's
  scaffolding answers like its pad. Ordinary buildings finish without a cinematic; only
  milestones (the railway, monument unveilings) get one. `testing/build-list.test.js`,
  `testing/moon-construction.test.js` and `testing/town-event-settlement.test.js` cover it.
- **Valley parcels share one definition.** Each valley plot is one rectangle from
  `valleyLot`/`valleyParcel` (`src/game/town/TownParcels.js`): its lot (the fenced lot,
  the airport field or a garden parcel) joined with the drawn model, refreshed when a
  plot is redrawn in place. Each monument site is one circle (`valleySites`). The tap
  fallback, the selection outline (`parcelOutlineMesh`, shared with the Moon) and the
  empty-lot fence read it; the upgrade glow hugs the base of what is built on it (parts
  high overhead never widen it) and stays a faint low band (`GLOW_WALL`) on every map. `testing/valley-parcels.test.js`
  covers every plot, site and swap.
- **Villagers are alive and share one feel.** Every settlement's villagers use the
  valley villager skeleton (body at hip height, `{ upper, lower }` arms and legs) and
  the shared walk cycle `swingLimbs` (`src/game/town/TownGait.js`). They leave and enter
  buildings through their doors along the public paths, sampled with the valley's
  `walkPath`/`walkPose`. `testing/town-gait.test.js` checks that valley villagers and
  Moon settlers produce the same limb poses; `testing/moon-settlers.test.js` covers the
  Moon's routes and doors.

## Town Honours: fixed ranks that grow with the game

Town Honours are families of metal ranks (bronze → silver → gold, then diamond and later
metals) defined in `src/data/honours.js`. The game will gain eras, levels and mechanics, so
no honour may treat the current content as final.

- A shipped rank's requirement is fixed: its goal, measure and metal never change, and ranks
  are never removed or reordered. Content growth adds ranks at the end of a family (diamond
  and beyond) or new families. Requirements are fixed numbers or named milestones, never
  "all levels", "every era" or "the final era".
- `testing/fixtures/shipped-honour-ranks.json` records every shipped rank. Add new ranks to
  it in the same change; changing a shipped entry needs a raised requirement version and the
  user's explicit approval.
- Content changes need an honours decision in the same change: a new gem gets its family and
  goals, a new mine element a family or `NON_MASTERY_ELEMENTS`, a new era a Through the Ages
  rank or `NON_MILESTONE_ERAS`, a new bonus fusion a rank or `LATER_FUSIONS`. A new rank sets
  `since` to a raised `HONOURS_VERSION` so existing saves catch up and see it as new.
  Run `npm run export:all` after changing levels, honours, eras or chests: it renews the level
  element index, the server catalogs and the backend's fixtures in order.
- Earned honours are permanent: never revoke, reset or re-evaluate them away, and keep the
  version they were earned under. Never reuse or rename an honour or family ID.
- Calibrate new goals with the campaign simulator and record the evidence in
  [the honours guide](docs/honours.md).
- The server verifies what it publishes from its own counters and the validated save
  (`backend/src/Honours.php`); keep the measure kinds of the game and the server in step.
- Honours never gate progression, rewards or puzzle completion, and never add move or time
  limits.
- Keep `testing/honours.test.js` passing; its coverage checks fail when a gem, era, fusion or
  mine element has no honours decision.

## Repeated mistakes and what stops them

Each of these happened at least twice before it got a check. Keep the check working when
you change the code it covers, and add a row when another mistake repeats.

| Mistake                                                                                 | What stops it                                                                                                                                                           |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Generated files renewed one by one, and one forgotten                                   | `npm run export:all` renews them all; `testing/check-wiring.test.js` fails for a generator it leaves out or that no check covers                                        |
| A test that states today's newest era, level or rank count or save format               | ESLint, with the message naming the definition to compare with (`GROWING_VALUES` in `eslint.config.js`); `testing/growing-values-lint.test.js`                          |
| Star or chest targets left stale by a hint, engine or scoring change                    | `testing/level-play.test.js` replays each chapter's finale; `npm run record:level-play` runs every level simulation and renews its record                               |
| A browser check with a hand-written town, which waits for ever once an era adds a field | ESLint in `testing/browser/`; `moonScenePage` in its `helpers.cjs` starts from `createTown()`                                                                           |
| A town that may only be read treated as a failed save                                   | ESLint rule `save/read-only-first`: code that acts on what `campaign.save()` returned checks `campaign.readOnly` in the same function; `testing/cloud-schedule.test.js` |
| Player text without French                                                              | ESLint rule `hollow/french-text`; `testing/server-messages-french.test.js` for the player API                                                                           |
| A transaction that fails on a deadlock                                                  | `RetryingConnection`: every `transactional()` replays it. Its work must be safe to run twice, so send mail after it. `backend/tests/deadlocks.php`                      |
| A suite or generated-file check that never runs                                         | `testing/check-wiring.test.js`                                                                                                                                          |
| Player data missing from the export, or left after erasure                              | The table inventory and erasure scan in `backend/tests/player-data.php`                                                                                                 |
| An event screen that closes only when the save works                                    | `acknowledge()` in the campaign store; `testing/save-failure-presentations.test.js`                                                                                     |
| A cloud copy that replaces unsynced progress without a backup                           | The backup check when `syncService.js` commits a copy; `testing/integrity-sync.test.js`                                                                                 |
| An account's email or IP address on a game screen                                       | ESLint rule `address/never-shown`; players stream, so only the data download has it. `testing/account-office.test.js`                                                   |

## Local checks run in Docker

The user requires every local check to run in Docker, never with the host's PHP
or Node. This covers tests, formatting, builds, Composer and PHP scripts. The
host PHP lacks required extensions (`intl`, `pcntl`, `pdo_*`), and these images
match CI and production. Run the commands from the repository root. `--user`
keeps generated files owned by you rather than root.

- Frontend, on Node 24 as in the Dockerfile's frontend stage. Use the same
  prefix for `npm run verify`, `npm run build`, `npm run format:check` or a
  single `npx vitest run <file>`:
  `docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/app -w /app node:24-bookworm-slim npm test`
- Level simulations (`testing/levels/`: every level played for completion, pacing
  and three stars) are slow, so `npm test` and CI skip them. Run
  `npm run test:levels` with the same prefix after adding or changing levels, star
  targets, scoring or bonus rules. When `testing/level-play.test.js` fails, run
  `npm run record:level-play` instead: the same simulations, then a new record.
- The board motion check (`testing/browser/board-motion.cjs`) follows every gem at
  60 fps on shaped boards and fails on stutters or stacked gems. CI skips it. Run it
  after changing board animation, gravity or board shapes; the Docker commands are in
  [the deep mine guide](docs/deep-mine-levels.md#board-motion-check).
- Backend image, built from this repository's Dockerfile. Rebuild it after
  changing the Dockerfile or PHP extensions:
  `docker build --target runtime -t prospect-hollow-check .`
- Backend checks without a database, e.g. name moderation. For Composer, use
  `-e HOME=/tmp -w /src/backend --entrypoint composer`:
  `docker run --rm --user "$(id -u):$(id -g)" -v "$PWD":/src -w /src --entrypoint php prospect-hollow-check backend/tests/moderation.php`
- Backend checks with a database run against a throwaway PostgreSQL. Pick
  another container name and port if a parallel session already uses these:

  ```bash
  docker run -d --rm --name hollow-test-pg -e POSTGRES_USER=cascade -e POSTGRES_PASSWORD=test -e POSTGRES_DB=cascade -p 127.0.0.1:55433:5432 postgres:17-bookworm
  docker run --rm --user "$(id -u):$(id -g)" --network host -v "$PWD":/src -w /src -e TEST_DATABASE_URL=postgresql://cascade:test@127.0.0.1:55433/cascade --entrypoint php prospect-hollow-check backend/tests/saves.php
  docker stop hollow-test-pg
  ```

  The same applies to `concurrency.php` and `release-health.php`.

- PHP formatting is part of Prettier (`@prettier/plugin-php`), so `npm run format:check`
  covers the backend too. Static analysis runs PHPStan (level 6, `backend/phpstan.neon`):
  `docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/src -w /src/backend --entrypoint composer prospect-hollow-check analyse`

## Committing on `develop`

`develop` is the preprod test branch for final fixes before a major push to `main`. On
`develop`, commit and push every pending change without asking for confirmation,
including uncommitted work already in the tree that the current task did not
create. Group unrelated changes into separate commits with clear messages, and
run the relevant Docker checks first.

This applies to `develop` only. On every other branch, commit or push only when
the user asks, and only the changes they asked for.

`develop` always holds everything on `main` plus the work waiting for the next
release. Whenever something lands on `main` directly (a hotfix PR, for example),
merge `main` into `develop` and push it in the same task, so the next release
from `develop` cannot undo the fix. Branch hotfixes from `main`, not `develop`,
so their PRs carry only the fix. Before a release, check that `main` is an
ancestor of `develop` (`git merge-base --is-ancestor origin/main origin/develop`).

## End-of-task housekeeping (required for every agent)

- Before marking a task complete, preserve intended changes through the repository's normal commit, push and review workflow. Verify the remote contains the work; retain open PR branches, unique commits, uncommitted changes, and any checkout still needed for review or another agent. Never force-delete or discard uncertain work.
- Stop only task-owned test servers and processes. Remove task-owned temporary containers, networks and disposable volumes using their project-specific teardown; never prune shared Docker resources or touch real data, shared services, deployment resources or another agent’s workspace.
- Remove one-off helper scripts, scratch files, temporary fixtures, generated build/test artifacts, temporary downloads and task-local dependencies that are no longer needed. Keep intentionally maintained, tracked, referenced or reusable scripts and evidence required for review. Do not remove unrelated ignored or untracked files.
- Remove your own disposable Git worktree only after verifying it is clean, inactive and all meaningful commits are safely retained remotely; delete a task branch only when its work is merged or otherwise safely retained and no review depends on it. Use normal non-forced Git housekeeping. Never remove the primary checkout, long-lived branches, or another agent's worktree.
- If a task cannot be safely cleaned, leave the affected resources in place and explain why. Include a short cleanup summary in your final handoff, listing resources removed and anything intentionally retained. The coordinating agent checks this for each subagent, including failed or cancelled tasks.
