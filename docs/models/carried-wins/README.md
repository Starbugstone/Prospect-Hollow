# Wins carried to the cloud save

**Property:** two devices win puzzles on the same save. The first upload stays the cloud save. The other device's wins are added to it, each at most once, whatever lost replies, retries, restores and older servers do. A win that is not added stays in that device's backup. If this broke, players would be paid twice for a win, or lose one.

**Tool:** TLC, through `bash scripts/check-models.sh`, which CI doesn't run. Run it when `SaveIntegrity::carryWins`, `countedWins` or `countWin`, `SaveService::carryWins`, or `keepWins`, `conflict` and `rescueWins` in `syncService.js` change.

## Guarantees

| Invariant             | Meaning                                                                  |
| --------------------- | ------------------------------------------------------------------------ |
| `EachWinPaysOnce`     | No win is paid twice                                                     |
| `EachLevelPaysOnce`   | A level both devices completed for the first time pays once              |
| `NothingSilentlyLost` | Every win reached the cloud save, or its device still holds it           |
| `RestoresStand`       | A win from before a restore never comes back by itself                   |
| `NewWinsAreNew`       | Whatever is won on the current save is numbered above every win it lists |
| `NoticeIsTrue`        | "Your wins were added" appears only on a town that holds all of them     |
| `Unlocked`            | A carried win never skips a level                                        |
| `RevisionsOnlyRise`   | No device believes in a revision the cloud never had                     |

## How it maps to the code

| Model        | Code                                                                                 |
| ------------ | ------------------------------------------------------------------------------------ |
| `cloud.list` | `context.wins` in the signed checkpoint: `from` and `ids`                            |
| `cloud.mark` | `towns.wins_revision`, the last revision written by a server that keeps the list     |
| `gen`        | `context.wins.generation`, raised by every restore, support edit and older server    |
| `Foreign`    | `winsCounted()`: the mark differs from the revision, so an older server wrote last   |
| `Known`      | `countedWins()`: the list, or a new one after such a save                            |
| `Remember`   | `countWin()`, which keeps the newest 64                                              |
| `Upload`     | An ordinary upload; `old` is a server before 1.4.0, as after a rollback              |
| `Save`       | A save without a win, by either server                                               |
| `KeepWins`   | `conflict()` with `keepWins()`; without `reply` the answer is lost and it asks again |
| `AdoptOnly`  | The same on 1.3.x, or when the server could not take the wins: the copy stays        |
| `Rescue`     | `rescueWins()`, for a copy replaced earlier; `declined`: the town changed meanwhile  |
| `Restore`    | A restore by the player or a support edit; `old`: by an older server, list and all   |
| `Tell`       | `desyncNotice` with `winsKept`                                                       |
| `first`      | Whether the copy's signed start or its earlier wins already had the level            |
| `Steps`      | Journal actions per win: its run, chests and purchases take sequence numbers too     |

## Assumptions and exclusions

- A server request is one transaction under the town's row lock, as in `SaveService`.
- What a win pays, its chests and the record it improves are outside the model. `backend/tests/save-integrity.php` and `backend/tests/carried-wins.php` check them, the latter on PostgreSQL and MySQL.
- A win that fits no rule (`refused`) counts here as a locked level.
- An older server restores only a town that a server with the list wrote before. Without that mark nobody can tell, so a win which 1.3.x counted, whose reply was lost and which a restore then undid, may join again.
- Bounds: two devices, two levels, two wins each, one restore, one save or restore by an older server, a list of one or two wins. A pass says nothing beyond these.

The client side: `testing/integrity-sync.test.js`.

## Evidence

TLC treats the two devices as interchangeable, so its counts vary slightly between runs.

| Config                          | Result                                                                        |
| ------------------------------- | ----------------------------------------------------------------------------- |
| `pass-first-completions`        | Holds, about 2,486,000 distinct states                                        |
| `pass-finished-campaign`        | Holds, about 925,000: replays open with the last level                        |
| `pass-replays`                  | Holds, about 6,368,000                                                        |
| `pass-short-memory`             | Holds with a list of one win, about 2,207,000                                 |
| `mut-remembers-nothing`         | Must fail: `EachWinPaysOnce`                                                  |
| `mut-forgets-silently`          | Must fail: `EachWinPaysOnce`, when a forgotten win is not covered by `from`   |
| `mut-trusts-old-saves`          | Must fail: `EachWinPaysOnce`, when `wins_revision` is not compared            |
| `mut-seals-by-count`            | Must fail: `NewWinsAreNew`, when each added win moves the save on by one      |
| `mut-announces-early`           | Must fail: `NoticeIsTrue`, when partial or declined results are announced     |
| `mut-pays-both-devices`         | Must fail: `EachLevelPaysOnce`                                                |
| `mut-asks-the-merged-town`      | Must fail: `EachLevelPaysOnce`, when the merged town decides what a replay is |
| `mut-ignores-restores`          | Must fail: `RestoresStand`                                                    |
| `mut-drops-the-copy`            | Must fail: `NothingSilentlyLost`                                              |
| `reach-both-devices`            | Must fail, proving a save with wins of both devices is reached                |
| `reach-forgotten`               | Must fail, proving the list overflows                                         |
| `reach-rescue-after-restore`    | Must fail, proving a counted copy outlives a restore                          |
| `reach-undone-by-an-old-server` | Must fail, proving an older server's restore undoes a counted win             |

## What it found

The wins of a long offline journal are numbered higher than the cloud save they join. The save was first numbered on by one per added win, so after a rollback, or once the list forgot its oldest win, such a number either paid twice or shut out new wins. The merged save is now numbered above all of them (`mut-seals-by-count`).

The model first let an older server only save, not restore. A review replayed its restore against the code: it brings back the old list and generation, and the same copy paid again. Hence `towns.wins_revision` (`mut-trusts-old-saves`).

Replays were first a fixed setting of the model, so it never opened them within a run. In the game the last level does: with the campaign finished on the cloud save, the other device's own first completion of that level paid as a replay. A review found it. Replays now also open once every level is done (`mut-asks-the-merged-town`).
