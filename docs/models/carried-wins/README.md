# Wins carried to the cloud save

**Property:** two devices win puzzles on the same save. The first upload stays the cloud save. The other device's wins are added to it, each at most once, whatever lost replies, retries, restores and older servers do. A win that is not added stays in that device's backup. If this broke, players would be paid twice for a win, or lose one.

**Tool:** TLC, through `bash scripts/check-models.sh`, which CI doesn't run. Run it when `SaveIntegrity::carryWins`, `countedWins` or `countWin`, `SaveService::carryWins`, or `keepWins`, `conflict` and `rescueWins` in `syncService.js` change.

## Guarantees

| Invariant             | Meaning                                                                       |
| --------------------- | ----------------------------------------------------------------------------- |
| `EachWinPaysOnce`     | No win is paid twice                                                          |
| `EachLevelPaysOnce`   | A level both devices completed for the first time pays once, without a museum |
| `NothingSilentlyLost` | Every win reached the cloud save, or its device still holds it                |
| `RestoresStand`       | A win from before a restore never comes back by itself                        |
| `Unlocked`            | A carried win never skips a level                                             |
| `RevisionsOnlyRise`   | No device believes in a revision the cloud never had                          |

## How it maps to the code

| Model        | Code                                                                                 |
| ------------ | ------------------------------------------------------------------------------------ |
| `cloud.list` | `context.wins` in the signed checkpoint: `from`, `to` and `ids`                      |
| `gen`        | `context.wins.generation`, raised by every restore and support edit                  |
| `Known`      | `countedWins()`: the list, or a new one when a server without it wrote in between    |
| `Remember`   | `countWin()`, which keeps the newest 64                                              |
| `Upload`     | An ordinary upload; `old` is a server before 1.4.0, as after a rollback              |
| `Save`       | A save without a win, by either server                                               |
| `KeepWins`   | `conflict()` with `keepWins()`; without `reply` the answer is lost and it asks again |
| `AdoptOnly`  | The same on 1.3.x, or when the server could not take the wins: the copy stays        |
| `Rescue`     | `rescueWins()`, for a copy replaced earlier                                          |
| `Restore`    | A restore by the player or a support edit                                            |
| `Steps`      | Journal actions per win: its run, chests and purchases take sequence numbers too     |

## Assumptions and exclusions

- A server request is one transaction under the town's row lock, as in `SaveService`.
- What a win pays, its chests and the record it improves are outside the model. `backend/tests/save-integrity.php` and `backend/tests/carried-wins.php` check them, the latter on PostgreSQL and MySQL.
- A win that fits no rule (`refused`) counts here as a locked level.
- Bounds: two devices, two levels, two wins each, one restore, one save by an older server, a list of one or two wins. A pass says nothing beyond these.

The client side: `testing/integrity-sync.test.js`.

## Evidence

TLC treats the two devices as interchangeable, so its counts vary slightly between runs.

| Config                       | Result                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `pass-first-completions`     | Holds, about 504,000 distinct states                                               |
| `pass-replays`               | Holds, about 3,433,000                                                             |
| `pass-short-memory`          | Holds with a list of one win, about 1,316,000                                      |
| `mut-remembers-nothing`      | Must fail: `EachWinPaysOnce`                                                       |
| `mut-forgets-silently`       | Must fail: `EachWinPaysOnce`, when a forgotten win is not covered by `from`        |
| `mut-rollback-forgets`       | Must fail: `EachWinPaysOnce`, when a new list starts at the cloud's sequence alone |
| `mut-pays-both-devices`      | Must fail: `EachLevelPaysOnce`                                                     |
| `mut-ignores-restores`       | Must fail: `RestoresStand`                                                         |
| `mut-drops-the-copy`         | Must fail: `NothingSilentlyLost`                                                   |
| `reach-both-devices`         | Must fail, proving a save with wins of both devices is reached                     |
| `reach-forgotten`            | Must fail, proving the list overflows                                              |
| `reach-rescue-after-restore` | Must fail, proving a counted copy outlives a restore                               |

## What it found

`mut-rollback-forgets` is how the code first worked. The wins of a long offline journal are numbered higher than the cloud save they join. After a rollback, a save by the older server and the repair, such a win was above the new list's start and unknown to it, so asking again paid it twice. The new list now starts at the highest number the old one remembered.
