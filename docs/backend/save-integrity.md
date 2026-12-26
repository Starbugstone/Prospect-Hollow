# Save integrity

The game records resource-changing actions locally and sends them with the existing
background save upload. The backend recalculates those actions from the accepted
cloud checkpoint and compares the resulting money, inventory and progression with
the submitted snapshot. Editing a tracked snapshot's balance, items or building
levels without corresponding valid actions changes nothing: the server saves its own
replayed values instead (see [corrections](#corrections)).

This protects accounting, not proof of human play. Puzzle scores, collected gems,
completion assertions, chest rolls and simulated VIP visits originate in the
client. An attacker who fabricates valid-looking gameplay actions can still claim
rewards. Proving puzzle completion would require deterministic engine replay,
which this release does not add. Guest play is entirely local and remains editable
by anyone controlling that device.

## Compatibility and player recovery

An older cloud save or first attached local town establishes a migration baseline.
Historical earnings cannot be proven and are not retrospectively removed. Once a
town has a tracked checkpoint, an ordinary save cannot erase its journal or reset
its epoch to establish another baseline.

The server never credits an action it cannot verify, and it never removes verified
progress. There are no bans, save wipes, move budgets or puzzle time limits. Optional
score and speed rewards retain their existing rules, and a player can keep matching
after the speed target and beyond 100 moves.

A refused upload (only the structural problems listed under
[corrections](#corrections)) preserves the device copy and the last accepted cloud
save. The existing save status explains the synchronization problem. A rejected
immutable upload is released, while the current profile and queued actions remain
intact; the unchanged rejected snapshot is not repeatedly sent.

Transient failures retain the exact upload, including its timestamp and action IDs,
for retry. An acknowledgment removes only the uploaded prefix of the journal.
Actions earned while the upload was in flight remain queued, and their resources
stay in the local game. Receipt acknowledgment alone does not make a town dirty or
start another upload. Unsupported journal or content definitions are preserved
instead of silently being converted into a fresh trusted save.

The first synchronized checkpoint anchors the device clock to the server clock,
so a device clock that runs ahead does not prevent normal play. The upload is
stamped when it is queued, so a delayed first delivery reads like a slow clock;
the stored offset is therefore never negative and server time is always allowed.
A corrected clock or another device keeps syncing, and this grants no time beyond
the server's own. Later timestamps cannot expand that trusted envelope by changing
the device clock. Cloud collection
checks preserve genuine offline elapsed time and the existing reserve capacity.
Clock discrepancies are recoverable save problems, never evidence for banning a
player, and never stop an active puzzle.

## Corrections

An ordinary save is reconciled (`SaveIntegrity::reconcile`), never refused over a
disagreement. A crash that rolls back the device journal, an older game build or a
rules bug on either side must not stop a player from syncing:

- An action whose check fails (a finish with too few wins, a purchase without the
  coins, a hammer that is not there) is skipped with no partial effect. The rest of the
  journal replays normally, and the whole journal is acknowledged, so the skipped action
  never comes back.
- A journal that cannot continue from the cloud checkpoint (missing, from another epoch,
  starting after or ending before it) replays nothing. The protected values resume from
  the cloud save and the corrected save carries the checkpoint's own epoch.
- Every protected value the upload disagrees with is taken from the replay. Everything
  the replay does not own (presentation flags, cosmetics, extra record fields) stays as
  the game sent it.

Each skip and correction is a finding: the action kind, sequence and subject with the
failed check and both values, or the corrected field with both values. When a finding
changed what was saved, the reply carries `correction.findings` and the owner's game
loads the corrected profile without asking, keeping its own copy as a recovery backup,
and shows a short notice. A puzzle in progress is never interrupted; the save loads on
return to the village. The next accepted save clears the marker. A skipped action
with no effect is only recorded.

A cheater gains nothing: forged values are overwritten by the replay, and repeated
corrections in the player's favour flag the town for an admin to review, never for a
penalty. A legitimate player keeps syncing; at worst an action the server could not
verify is undone, and support can restore the device's upload from the admin sync log.

Only structural problems are still refused: an unreadable or out-of-range save, an
unsupported schema, rules or journal version, a device clock ahead of the server, and,
in `hold` mode, earnings above the money estimate. A restore the player chose keeps the
strict replay (`SaveIntegrity::accept`). A refusal names the action it stopped at.

Each staged upload carries the game version and the start of its save-rules digest
in `integrity.clientBuild`. Support can see this stamp in the sync event.

The digest also matters for ordinary replays before the museum is finished, including
in strict recovery. The server uses the build recorded at run start when available,
otherwise the upload build. With a matching or unknown digest, every current level
must be complete. With a different digest, the server accepts the replay if its
records cover every level through the first shipped campaign end, even if another
device has since played newer levels. Continuous play still requires a finished museum.

## Server-time money estimate

Tracked towns also carry a server-owned allowance for new money. The server
captures real Unix milliseconds inside the save transaction. The estimate uses
the elapsed server time since its last accepted budget checkpoint, independently
of client timestamps, puzzle elapsed time or the device clock offset.

The initial allowance is **10,000 base coins**, issued once. Each real server
second adds **1,000 base coins**, and unused allowance carries across saves without
a short storage cap. New earnings are converted to base coins using their
authoritative mining depth multiplier. For example, before any allowance has
been used, a town with 60 seconds since its last checkpoint has 70,000 base coins
available. At depth multiplier 67 that is at most 4,690,000 new coins from that
depth. These deliberately generous figures are a plausibility estimate, not a
mathematical proof of possible play.

The check counts gross new earnings before spending: mining rewards, chest money,
chapter gifts, continuous credits, simulated VIP spending and newly earned
bounties. It reserves the maximum permitted cash value when a new selectable
chest is issued, so delaying the claim cannot avoid the check. Previously accepted
chests, stored saloon income and exact refunds are existing entitlements; collecting
them does not spend a second earning allowance. Their own accounting rules still
apply.

A long puzzle keeps its accumulated allowance through intermediate syncs. Offline
time replenishes the allowance in full. Successful upload retries do not charge
again. Signed recovery and authorized admin history restores keep the latest
town's server budget. Signed recovery compares its
cumulative source accounting with the accepted high-water mark, rather than
renewing credit from an old checkpoint. Older checkpoints without a budget use
the last trusted database save time when available; first enrollment remains an
unverified historical baseline.

`SAVE_MONEY_GUARD_MODE=observe` is the default. A batch above the estimate is marked
for review in owner-only integrity metadata and still synchronizes; its debt
carries forward instead of disappearing on the next upload. The latest town
ledger retains `lastReview` and `reviewCount` even after enough time has elapsed
to cover the debt; harmless syncs and backup restores cannot erase that evidence.
These fields are available in the owner/admin save data and are not published in
the shared town appearance. Set the server-only
mode to `hold` to refuse an excessive batch with `save_money_review`. That refusal
preserves the device copy and the last accepted cloud save and does not interrupt
play, clip earnings or ban anyone. Hold mode can delay legitimate cloud saving:
unlimited moves and client-generated reward measurements have no proven finite
earnings-per-second ceiling. Only deterministic gameplay verification could prove
that a claimed reward was earned.

## Frontend mutation checks

The browser installs a campaign-store guard before creating its stores. Protected
money, inventory and progression fields accept changes only inside the normal
game actions. Direct assignments, nested edits, deletions and `$patch` attempts
cannot grant coins or completion records. Generic `commit`, transaction and
receipt helpers cannot open that permission scope themselves. Normal actions
still calculate rewards, purchases and unlocks with their existing rules.

The guard checks mutations at action boundaries; it adds no animation-frame
checks, puzzle limits, requests or persisted-save hashing. Reloading, importing a
valid backup and receiving cloud updates use the existing recovery paths. Local
save formats and historical migration remain compatible.

No console command can change a save. Development, preprod and builds with
`VITE_DEBUG_TOOLS=true` expose only read-only profiling helpers as `prospectDebug`.
The earlier console cheats and their `testing` receipts were removed, along with the
server's `SAVE_TESTING_TOOLS` exception. An unacknowledged `testing` receipt left in an
old development or preprod save is treated like any other receipt the game rules do
not know: every server refuses that upload as `save_rules_unsupported`, and the local
copy and the last cloud save stay as they were.

An admin can save an edited copy of a corrected or rejected upload (or the upload
itself, to undo a wrong correction) that the owner's game loads without asking. It is
sealed as a new unverified baseline, like enrollment, keeping the latest checkpoint's
Town Honours counters and money budget, and later uploads are replayed normally again.
Sync events are kept for that comparison; see [sync events](admin.md#sync-events).
Nothing in the client can set either.

These JavaScript checks deter straightforward console changes, not a player who
modifies browser code. Local-only saves and first-enrollment history remain
editable, and calling normal reward actions with invented gameplay measurements
is still a claim rather than proof of play. The server remains authoritative for
tracked cloud snapshots and the time-based money review.

## Journal contract

`profile.integrity` contains `version: 1`, a UUID `epoch`, `baseSequence`, an optional
upload `clientAt` and `clientBuild`, and `actions`. Each action has a unique UUID `id`, a contiguous
`sequence`, a `kind` and semantic `data`. Client-provided prices or arbitrary
balance deltas are not authoritative. The existing upload ID and revision check
still serialize whole snapshots and make acknowledgment-loss retries idempotent.

A guest town has no server to acknowledge its receipts, and enrolment accepts its
history as an unverified baseline that reads only the receipts of a run in progress.
Once a guest journal holds more than 200 receipts, it keeps just that run's
receipts and advances `baseSequence` past the rest, so the local save stays
bounded. A guest journal the server has sealed, such as the copy kept after
attaching a town, and a guest town being attached keep every receipt.

The server response includes `integrity` with `version`, `epoch`, `ackSequence` and
`status`. The stored profile keeps an empty action list at that acknowledged
sequence, plus server-owned context needed for an active run and clock accounting.
Client-supplied context cannot override it.

Tracked checkpoints also carry an opaque server signature over their economic
state, sequence, run context and town identity. A backup can therefore prove its
original checkpoint after it has fallen out of the five-snapshot cloud history.
Explicit recovery replays its offline action suffix from that checkpoint and
replaces the branch under the normal revision lock; it never merges balances.
Invented checkpoints, changed signatures and checkpoints from another town cannot
establish a new baseline. Signing and verification run during cloud sync, not on
individual moves or local saves.

The signed state includes the landmarks the replay protects: each monument or
commission site's design (`town.personalisation.areas`) and paid stage
(`areaLevels`). Construction progress and other cosmetics stay outside it.
Checkpoints signed by earlier servers lack them, and take them from the cloud
save stored at the same epoch and sequence: the current save or one in its
history. Without such a save, the checkpoint vouches for no
landmarks, and a restore that claims some is refused, as before.

Confirming a backup-file import into an account town marks its next immutable
upload as explicit recovery. The signed checkpoint and offline suffix use the
same recovery route as cloud history. Retry preserves that intent and exact
upload; acknowledgment clears it while keeping any later local progress.

The journal covers run start, normal completion, continuous-play earnings, chest
claims, item consumption, shop purchases, building purchase/completion, builder
hammers, forge production, saloon collections, visitor collections, VIP receipts,
space-helmet finds, raid outcomes and era advancement. A `helmet-find` pays the town's
hourly saloon rate once per completed puzzle (`completedRuns` above `helmetRun`) from
Tomorrow City on. A `helmet-visitor` pays half that rate (`spaceHelmetRewardHours` in the save rules) for a find
made while visiting another town, only with the server's receipt for this town and a find time
after `helmetVisitAt`. A building receipt flagged `projectRewards: 1` that finishes one of the
starter projects in `rewards.townProjects` (every building at `rewards.projectStages`) grants its
builder hammers, past the chest limit; receipts from older clients carry no flag and get none.
Both count as new earnings in the money estimate. Continuous play records economic changes only;
after the existing lifetime coin reward is exhausted, further matches remain
playable without adding a journal entry for every score update. Statistics do not
become completion gates.

Long offline sessions can upload up to 8 MiB of profile data, including queued
actions. The gameplay snapshot excluding those actions and the sealed cloud
snapshot retain the existing 1 MiB bound. Successful synchronization prunes the
acknowledged journal. These are storage and request safeguards, not puzzle or
action allowances; a failed upload preserves the local game.

## Wins of a replaced copy

`PUT /towns/{townId}/wins` takes the journal of a device whose save lost against a newer
cloud save, with that save's revision. Under the town's row lock each win is replayed as a
new run on the cloud save, with the rules and town levels of that save, so its coins, record,
chests and counters are the ones the server computes. A chest keeps its roll and pays what the
player picked from it, as in an ordinary upload; one that was never opened gives its roll.
Monuments under construction move on by the added puzzles. Purchases, collections and buildings of
the journal stay out: they spent what the cloud save may no longer hold. The merged save
gets the current save format, whatever wrote the cloud save: an older game would drop a level it
does not know, and now opens the save read-only. An unopened chest of the cloud save stays with
it and moves to its new last run. The new save is an
ordinary revision, and the replaced one stays in the history.

The signed context remembers the wins a save counted (`wins`: the newest 64 by sequence and
action ID, plus the sequence up to which older ones are no longer listed). The merged save is
numbered above all of them, so whatever is played next counts as new. The list also has a
generation, which every restore and support edit raises: a copy from an earlier one adds nothing.

A server from before 1.4.0 keeps the list it finds but does not update it, and its restore
brings an old list back. `towns.wins_revision` (schema version 27) therefore names the last
revision written by a server that counts wins. When it differs from the town's revision, the
next save starts a new list and generation. The reply says what
became of each win:

| Answer    | Meaning                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------ |
| `added`   | Paid now                                                                                                                 |
| `best`    | Both devices completed the level for the first time, or the save may not replay it: the record improves, nothing is paid |
| `counted` | Already in the cloud save, for example after a lost reply                                                                |
| `unknown` | It may have been counted, or was played before a restore or support edit: nothing changes                                |
| `refused` | The rules do not allow it on this save, such as a level that is still locked                                             |

Whether a win was a first completion is decided by the save its device started from (the signed
checkpoint) and that device's own earlier wins. The merged town cannot tell: another device's
completion of the last level opens replays there. A replay whose start the server had already
accepted pays too, once: the list also remembers which start such a win used.

`unknown` and `refused` wins stay in the device's preserved copy. Two cases always end there:
wins from before a town's first save by 1.4.0 whose sequence another save has already passed,
and wins made before a save by an older server, as after a rollback. One case from before
1.4.0 can't be told apart: a win that an older server counted, whose reply was lost, and which
the player then undid by restoring an earlier save, may join again from its copy.
[The model](../models/carried-wins/README.md) checks these transitions; run it when
they change.

## Town Honours

`profile.honours` ([Town Honours](../honours.md)) is the owner's presentation and
history, not money. It stays outside the replayed fields, so an honours-only change
replays nothing and never causes a mismatch. Honours never block syncing.

### Server counters in the replay

The lifetime counters that count-based ranks measure are kept by the server in the
integrity context as `context.honours` = `{gems: {}, mine: {}, fusions: {}, forge,
guardian}`. They travel with every checkpoint, including the signed one, so signed
recovery replays from the counters of its own checkpoint. The replay credits them from
the journal, so offline play is credited when its queued actions sync:

- `victory` credits the level's authored mine elements from `save-rules.json`
  (`levels[id].honourElements`, generated by the same `levelElements()` as the game),
  plus the receipt's `honours` claim `{gems: {type: n}, fusions: {key: n}}` when it is
  plausible: only keys listed in `save-rules.json` `honours.gems` / `honours.fusions`,
  safe non-negative integers, and each map totalling at most the receipt's `jewels`.
  An implausible or missing claim credits nothing from that claim and never rejects the
  save.
- `forge-collect` adds the number of TNT actually transferred to inventory to `forge`.
  Stored forge charge has no capacity; inventory capacity still limits collection,
  and remaining charge and partial progress survive it. Workshop stock also has no
  capacity, and built workshops accept continuous gem credits regardless of stock.
  These rules apply to receipts stamped `production: 2` (`victory`, `continuous`,
  `forge-collect`, `building-finish`, `building-hammer`). The same receipts without a
  stamp were journaled by earlier games and replay with the capped rules those games
  applied: a forge that holds one TNT and stops, and a workshop storing ten batches per
  level. Pending offline play and restores of older histories therefore replay as they
  were played (`backend/tests/fixtures/integrity-flows-capped-production.json`).
- `raid-seen` adds one to `guardian` when the incident being seen was protected with
  no loss (any incident kind).

A town tracked before honours existed has no counters in its checkpoint context. The
replay then starts from what that checkpoint's town proves, the client's `seedCounts()`
rule: a saved blacksmith collection time is at least one forge collection, and a seen,
fully protected incident at least one. First enrollment (the baseline branch) starts
the counters from the client's own sanitized `honours.counts`, raised to those seeds,
under the same unverified historical baseline policy as money above. Signed recovery,
history candidates, exact-snapshot epoch rotation and admin restores never leave a
counter below the latest cloud save's: the branch's counters are maxed with the latest
context, so actions replayed again are never counted twice and nothing is lost.
Acknowledged actions are never replayed again, so retries cannot double-count.

What this proves is accounting, not play. Mine elements and the forge and guardian
counts follow validated journal actions. Gem and fusion counts remain client claims
bounded by the receipt's jewels, exactly like the score, jewels and chests of the same
receipt.

### Stored block and verification

Every accepted upload (attach, save, signed recovery and history restore) and every
admin history restore stores a merged honours block. Earned entries are unioned with
the earliest known date and either copy's seen and announced flags; the incoming copy
chooses the showcase; `backfilled` and `seenGeneration` take the larger value. For a
tracked town `counts` are the server counters, and the social counts (`visitors`,
`travels`) the largest of the stored, incoming and server counts, so other devices
pulling the cloud copy get the true counts. An untracked town keeps the sanitized
max-merge of both copies; counts are never summed.

`verified` is server-owned: the previous stored list plus every catalog rank the
accepted save proves now (see [visitors](visitors.md#town-honours)). It never comes
from an upload, and no ID is ever removed. An upload without an honours block, from an
older client, keeps the cloud honours. The merge is idempotent; upload IDs, exact-retry
responses, revisions and the integrity seal are unchanged. A restored older snapshot
therefore returns to the device with the honours earned and verified since.

The block is sanitized like the client's `normalizeHonours`, never rejected: malformed
values are dropped, unknown future honour IDs are kept in storage (up to 32 beyond the
catalog) without being displayed, and evidence and count keys are capped. A malformed
block never prevents saving. `backend/src/Honours.php` implements the merge, bounds and
verification from the catalog that `scripts/export-public-content.mjs` exports to
`backend/content/public-schema.json`; the export fails when a rank uses a measure kind
the server cannot evaluate.

## Shared definitions and release checks

`scripts/export-save-rules.mjs` generates `backend/content/save-rules.json` from the
same era, building, chapter, level, price and reward definitions used by the game.
Its digest is deterministic. New eras, plots and mine chapters are exported
automatically, including legacy migration ranges and existing fallback targets.
The exporter runs in Docker and in the frontend stage and hosting release build.
`--check` detects a stale committed catalog; no catalog generation or hashing runs
on a move or rendering frame.

Chest coins are versioned. Under version 3, the current one, `levels[id].chestCoins[3]`
is the level's chapter value and `eras[id].chestCoinCap` caps it for the town era the
chest was issued in. A pending chest stores its `economyVersion` and, from version 3,
its `era`; a claim always resolves from those saved terms, so advancing the town
before opening a chest changes nothing. A victory receipt names its version. A queued
receipt without one comes from a client older than version 3 and replays under
version 2, so offline rewards survive the update. Unknown versions and eras are
refused.

The exporter also maintains `backend/content/save-rule-history.json`, retaining
known score, chest and speed thresholds when content changes. An offline victory
can use an older threshold tuple only when all three recorded values match a
known version of that level. Client-invented or mixed thresholds cannot authorize
extra rewards. Publish content changes together with the regenerated history,
catalog and frontend accounting fixtures so queued rewards survive updates.

Frontend tests cover receipt persistence, acknowledgment races, retries, interrupted
chest recovery, continuous-play journal growth and unlimited moves. Backend tests
cover accounting, tampered snapshots, malformed nested values and migration
compatibility. Money-budget tests cover exact boundaries, debt, server clock
changes, long active/offline play, gross earnings hidden by spending, pending
rewards, recovery and persistent review evidence. Real API transaction tests on
both databases also cover observe/hold behavior, untouched cloud state on refusal,
exact retry responses and old-checkpoint timestamp migration. Real frontend
snapshots provide cross-language accounting fixtures
so rule changes cannot silently reject normal rewards. Run all local checks in the
Docker images documented in `AGENTS.md`.
