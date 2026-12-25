# Economy balance

## Chest tiers (2026-12-24)

**Verdict: speed tiers pass; score tiers do not, so the design is not ready to ship as it
is.** The rewards are real, no kind of player finishes the town much sooner and nobody gains
by farming, but the score chest gives its best tier most often to the weakest play. The
decision is the owner's ([issue #57](https://github.com/Starbugstone/Crystal-Cascade/issues/57)).

From level 37, score and speed chests have a tier. The purse is a share of the chest's own
coin prize and is added to any prize. Builder hammers always stay at one.

| Tier      | Score chest | Speed chest     | Purse | Mine powers |
| --------- | ----------- | --------------- | ----: | ----------: |
| Crystal   | 1 × target  | the time target |     0 |           1 |
| Radiant   | 1.5 ×       | a third of it   |  +20% |           1 |
| Celestial | 2 ×         | a fifth of it   |  +40% |           2 |

**Method.** `measure-campaign.mjs` played levels 1–606 once with seeds 1–6 for each of three
players (10,908 boards, all complete), then `measure-chest-tiers.mjs` replayed them against
version 3 rewards with the same prize rolls. The players are a model, not measured people:
strong follows the best hint every turn at 2 s a move, typical 60% of turns at 3.5 s, weak 25%
at 6 s; the other turns are random legal moves (`HINT_SHARE`).

**Pay.** Automatic prizes, version 3 → tiers:

| Player  | Income | Income, levels 37–72 | Powers per puzzle | Hammers in the campaign | Town complete after |
| ------- | -----: | -------------------: | ----------------: | ----------------------: | ------------------: |
| Strong  |  +3.2% |               +15.1% |       1.15 → 1.34 |               164 → 164 |           659 → 651 |
| Typical |  +1.7% |                +6.4% |       1.10 → 1.18 |               157 → 157 |           639 → 633 |
| Weak    |  +2.2% |                +8.4% |       0.83 → 1.01 |               113 → 112 |           586 → 579 |

The earlier claim (+1.5% income, eras 4–6 puzzles sooner for a typical player) reproduces
on six seeds: +1.5%, and 1–6 puzzles sooner. Its three players all followed every hint and
differed only in speed, which hid the problem below.

**Who earns what.** Share of finished puzzles, levels 37–606 for the thresholds and 1–606 for
the tiers:

| Measure                                | Strong | Typical |  Weak |
| -------------------------------------- | -----: | ------: | ----: |
| Score chest: Radiant                   |  14.4% |   21.3% | 28.9% |
| Score chest: Celestial                 |   5.1% |   10.2% | 26.5% |
| Speed chest: Radiant                   |  32.8% |    8.5% |  0.5% |
| Speed chest: Celestial                 |  23.7% |    1.8% |  0.1% |
| Any Celestial chest                    |  28.6% |   12.0% | 26.6% |
| Score at least 3 × the target          |   0.5% |    1.2% |  5.6% |
| Points per move 1.5 × the level's pace |  24.2% |   17.5% | 10.1% |

Every extra move adds points, so a player who needs 45 moves outscores one who needs 26: the
weak player scores more on 544 of the 570 levels. Raising the threshold keeps that order at
every value tried (1.5 to 4 ×). The typical player, between the two, earns the fewest
Celestial chests. Only points per move put the players in the expected order; "pace" here is
the target divided by the strong player's median moves on that level.

**Farming.** The best levels to replay for coins stay the late ones and keep their order at the
top (469, 597 and 551 for the strong player, +5 to 7% a minute). Levels 1–36 have no tiers.
The best level for powers goes from 7.5 to 8.0 a minute. Playing on after the score target to
reach Celestial takes the strong player 17 to 25 more moves, about a whole extra puzzle, for
40% of one coin prize.

**Options for the owner.** (1) Tiers on speed chests only: ordered correctly, but slow players
gain almost nothing. (2) Score tiers from points per move: ordered correctly and never a move
limit, but it needs a pace for every level, new rules on the server and a new measurement.
(3) Accept two routes to Celestial, long play and fast play, knowing that typical players get
the least.

**State of the work (2026-12-25).** Paused until the owner chooses an option. Everything is on
the branch `t3/57-chest-tiers-finish-balance-prove`, pushed as a backup without a pull
request; nothing of it is on `preprod`.

- **Built and tested:** the tiers (`src/data/chestTiers.js`), the live meter, the goal table,
  the chest and results screens in English and French, server checks of the new prizes, and
  a journal version that makes an older server refuse a tiered upload whole instead of
  correcting it. Older saves and receipts from version 3 keep their own prizes.
- **To pick it up:** merge `preprod`, apply the chosen option in `chestTiers.js`, regenerate the
  server rules (`npm run export:save-rules`), run both measuring scripts above again and
  replace these tables. Then run `testing/browser/chest-tiers.cjs`, whose cases set a share of
  the score target and so change with option 2.
- **Option 2 also needs** a pace for each level in the shared rules, and the move count in the
  uploaded victory so that the server can check the tier: the journal does not record moves
  today. Moves stay a statistic: nothing ends a puzzle.
- **Not verified:** real phones and real players. The pull request's CI has never run.
- **Separate:** loading the chest opening and results with the board does not depend on tiers.
  It is on its own branch, `t3/57-results-load-with-board`.

## Release 1.3.0 rerun: 606 levels and 17 eras (2026-11-20)

**Verdict: the new content plays and completes in every measured pattern, and after the 60
new boards were lengthened (20 November) they pay close to the plan.** The first rerun on
17 November found the boards short: levels 547–606 paid 3.47M against the plan's 4.7M, and a
mining-only player needed about 150 replays after level 606 to finish the required town. The
owner chose longer boards over higher rewards: their ore orders and ice grew by about a third
([crystal seam guide](crystal-seam-levels.md#longer-boards-20-november-2026)). No reward or
price was changed: commission prices wait for the owner's admin-panel sample.

Same method and patterns as below, on `preprod` at `6b9913ad` plus the longer boards:
`measure-campaign.mjs` played all **606 levels × seeds 1–3** once to completion and once for a
20-move continuous visit (3,636 board samples, all complete), then `measure-economy-balance.mjs`
ran the integrated probe to a horizon of 2,424 normal puzzles. Replays cycle chapter 101's six
boards. "Required town complete" waits for the last playable era (The Quiet Signal), and the
`moonEras` window covers New Hollow Rising and The Quiet Signal. Outputs are in
`output/next-release/balance-1120/` (git-ignored).

**Mine coins.** Levels 1–546 pay **16.3M** as before. Levels 547–606 add **4.26M** (3.47M on
17 November), for **20.6M** in all, against the plan's estimate of about 21.0M. These
coins were measured before the 22 November cellar-chain change, which cut chapter 100's summed
median score (595–600, seeds 1–30) from 331.7k to 292.7k; if its coins fall in proportion,
that is about 62k, or 1.5% of what levels 547–606 pay
([crystal seam guide](crystal-seam-levels.md#chained-gems-in-the-rooted-vaults-cellars-22-november-2026)):

| Levels                | Mean coins per board (3 seeds) | 17 November |
| --------------------- | -----------------------------: | ----------: |
| 403–546               |                         61,488 |      61,488 |
| 541–546 (chapter 91)  |                         74,135 |      74,135 |
| 547–606               |                         70,993 |      57,803 |
| 547–552 (chapter 92)  |                         50,636 |      45,310 |
| 595–600 (chapter 100) |                         87,311 |      70,556 |
| 601–606 (chapter 101) |                         77,158 |      56,308 |

Over the 30 calibration seeds, chapter 101 pays 72.7k a board (59.4k before).

**Milestones**, normal puzzle counts, median [minimum–maximum]. Everything after 606 is replays.

| Milestone                              | A                   | B                   | C                   | A on 17 November |
| -------------------------------------- | ------------------- | ------------------- | ------------------- | ---------------: |
| Twin Hollows opens                     | 644 [639–656]       | 644 [639–655]       | 637 [634–647]       |              676 |
| New Hollow Rising opens                | 665 [659–685]       | 664 [659–684]       | 657 [654–676]       |              705 |
| The Quiet Signal opens                 | 685 [679–714]       | 685 [679–714]       | 678 [674–704]       |              735 |
| Required town complete (17 eras)       | 697 [692–733]       | 698 [692–733]       | 689 [685–722]       |              754 |
| All three moonstone monuments complete | 1,163 [1,158–1,178] | 1,171 [1,161–1,181] | 1,761 [1,751–1,771] |            1,198 |

Twin Hollows opens at about the 645 measured on 4 November (pattern A). Seed 2 is the slow
one in every pattern: its chapter 101 samples pay least. Coins per normal puzzle in the late
windows:

| Window, pattern              |  Total | Mining | Saloon | VIP | Sales |
| ---------------------------- | -----: | -----: | -----: | --: | ----: |
| Levels 403–606, A            | 64,284 | 64,284 |      0 |   0 |     0 |
| Levels 403–606, C            | 65,387 | 64,284 |    874 | 229 |     0 |
| Twin Hollows construction, A | 76,039 | 76,039 |      0 |   0 |     0 |
| Twin Hollows construction, C | 80,045 | 78,388 |  1,228 | 228 |   202 |
| The two Moon eras, A         | 76,359 | 76,359 |      0 |   0 |     0 |
| The two Moon eras, C         | 77,210 | 75,163 |  1,517 | 223 |   307 |

The two Moon eras take 31–48 normal puzzles together (47–57 on 17 November), against the 32
the plan estimated. Commission foundations cost the mining-only pattern up to three puzzles
(`A-no-coin-landmarks` completes the town at 730 against 733 for seed 2). The three moonstone
monuments ask for 600 stones; a collector (A) completes them about 470 puzzles after the town,
and pattern C, which sells half its stones, about 1,070 after.

**For the owner, before release:**

- A mining-only player needs **86–127 replays** after level 606 to finish the required town
  (about 150 on 17 November); the plan's "typical" players at 1.2–1.4× income need fewer.
- Commission prices are unchanged at 400k a stage, pending the admin-panel income sample.

## Combined balance check: VIP economy v2 (2026-10-24)

**Verdict: balanced within the measured patterns; no economy tuning recommended.**
Mining remains the dominant coin source. VIPs and moonstone sales together save
one or two normal puzzles toward final town completion in the three measured seeds.
Continuous mastery gains reflect substantial extra play. Both monuments remain a long optional pursuit
beyond Twin Hollows construction, including when continuous visits are deferred
until the workshop can use their gems. The approved VIP doubling is the only
reward change in this rerun: new v2 receipts pay **10 × mining depth**, while v1
retains **5 × depth** and unversioned receipts retain flat five. No further tuning
is recommended from these measured patterns.

### Unlimited production recheck (2026-11-04)

Regenerated the 3,276 normal/continuous board samples and ran the integrated probe
against both the pre-change source and unlimited workshop/forge storage, with
identical inputs, using the method below (outputs stay local; `output/` is not
committed). All **24 non-deferred trajectories are identical**, including every primary A/B/C
result in the tables below. Production rates, sale prices and shipped honour
requirements stay fixed.

Only the three `C-deferred` trajectories change: three visits per old level can
fill the former storage limit between ten-puzzle collections. Preserved workshop
credits rise by 8 / 5 / 3 for seeds 1 / 2 / 3, and lifetime stones at puzzle 2,184
rise by 18 / 9 / 12. Required town completion stays unchanged; seed 3 completes
both monuments ten puzzles earlier (961 instead of 971), while seeds 1 / 2 stay
at 941 / 931. The deferred figures below reflect this recheck. The separate
Moonstone probe also preserves three formerly discarded stones for a collector
visiting every 30 puzzles; see [the workshop calibration](moonstones.md#stored-workshop-balance-comparison-2026-11-04).

### Method and reproduction

Board-sample base commit `9d00d5604c22c89aa994ac2842beeb0e7903822a`. The existing
[`measure-campaign.mjs`](../scripts/measure-campaign.mjs) actually plays all
**546 levels × seeds 1–3**, once to normal completion and once for a diagnostic
20-move continuous visit: **3,276 board samples**, all successful. This v2 rerun
reuses those unchanged normal/continuous board samples; it reruns the integrated and standalone VIP
probes against the new runtime VIP terms. The
[`measure-economy-balance.mjs`](../scripts/measure-economy-balance.mjs) consumes
those samples and calls the same runtime progression, production, price and
honours helpers used by the existing Moonstone/honours probes. VIP hours call
`TownVipArrivals`, production transport schedules and authored itineraries through
the valley harness it shares with `measure-vip-income.mjs`
([`vip-tour-harness.mjs`](../scripts/vip-tour-harness.mjs)), using each evolving town's actual
buildings. The standalone 96-hour VIP probe reproduced **2.5104 purchases/hour**:
**25.10 / 753.13 / 1,506.25 / 2,284.48 coins/hour** at chapters **1 / 30 / 60 / 91**.
At chapter 91 that is **17.36%** of full-town saloon income; see the per-version
[VIP table](vip-economy.md).

Town and mine progression are independent. Each run first clears levels 1–546,
then cycles the six measured final-chapter boards through **2,184 normal puzzles**.
This fixed diagnostic horizon is not a gameplay limit. It differs from the
[honours audit](honours.md#moon-and-continuous-play-audit--honours-generation-5-2026-10-24),
which replays the whole campaign; its later town dates cannot be compared directly.

- **A:** normal only; collect workshop stock every puzzle.
- **B:** A plus one 20-move continuous visit per newly unlocked level; collect every
  tenth normal puzzle. Catch up levels 1–2 when the museum opens.
- **C:** three such visits per level; collect every tenth normal puzzle; one
  uninterrupted active valley-town hour every ten normal puzzles, collecting saloon
  takings and actual VIP purchases; sell half of lifetime collected/gift moonstones,
  rounded down. Reserve the unsold half for monuments.

Visits in B/C are **546/1,638 total**, not fresh allowances on normal replays.
A/B specify no elapsed-town income. All patterns buy guided projects concurrently,
finish ready construction promptly, and buy the first design's optional coin
foundations after progression purchases, as in the honours probe. Moon sites share
one wallet, with lower-level sites considered first; upgrades wait for their actual
construction and unveiling. **Zero hammers.**

Reproduce from the repository root; all execution is in Node 24 Docker:

```sh
mkdir -p /tmp/ph-vip10/balance
ph_node() {
  ph_balance_name="$1"; shift
  docker run --rm --name "ph-vip10-$ph_balance_name" \
    --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$PWD":/app -v /tmp/ph-vip10/balance:/measure -w /app \
    node:24-bookworm-slim "$@"
}
ph_node install npm ci
ph_node meshes node scripts/split-mesh-catalogs.mjs
ph_node normal node scripts/measure-campaign.mjs . 3 546 \
  > /tmp/ph-vip10/balance/campaign.json
ph_node continuous env CONTINUOUS_VISIT_MOVES=20 \
  node scripts/measure-campaign.mjs . 3 546 \
  > /tmp/ph-vip10/balance/continuous.json
ph_node integrated node scripts/measure-economy-balance.mjs \
  /measure/campaign.json /measure/continuous.json \
  > /tmp/ph-vip10/balance/integrated.json
ph_node vip node scripts/measure-vip-income.mjs \
  > /tmp/ph-vip10/balance/vip.json
```

Raw v2 results, counterfactuals and `summary.txt` are retained under
`/tmp/ph-vip10/balance/`, with check logs in `/tmp/ph-vip10/`, as disposable review
evidence. Historical base-five results remain under `/tmp/moon-shots/balance/`.

### Income and progression

Income below is the mean of the three seeds' coins per **normal** puzzle; parentheses
are each source's share of the row total. Extra continuous moves and town hours
are additional effort, not included in that denominator. “Late campaign” is levels
403–546; “Twin construction” is the normal puzzles after that era opens through
required town completion. Rows may not sum exactly because of rounding.

| Window / pattern    |  Total |          Mining |        Saloon |         VIP | Moonstone sales | Continuous coins |
| ------------------- | -----: | --------------: | ------------: | ----------: | --------------: | ---------------: |
| Late campaign A     | 61,488 |   61,488 (100%) |             0 |           0 |               0 |                0 |
| Late campaign B     | 61,513 | 61,488 (99.96%) |             0 |           0 |               0 |       25 (0.04%) |
| Late campaign C     | 62,556 | 61,488 (98.29%) |   827 (1.32%) | 216 (0.35%) |               0 |       25 (0.04%) |
| Twin construction A | 74,448 |   74,448 (100%) |             0 |           0 |               0 |                0 |
| Twin construction B | 74,421 |   74,421 (100%) |             0 |           0 |               0 |                0 |
| Twin construction C | 77,042 | 75,268 (97.70%) | 1,332 (1.73%) | 229 (0.30%) |     214 (0.28%) |                0 |

Dates below are **normal puzzle counts: median [minimum–maximum]**. Values above
546 require replays. Monuments include their final construction/unveiling puzzle.

| Milestone                                         | A                   | B                   | C                   |
| ------------------------------------------------- | ------------------- | ------------------- | ------------------- |
| Twin Hollows opens                                | 645 [629–667]       | 644 [629–667]       | 637 [623–659]       |
| Required town complete                            | 668 [650–698]       | 668 [650–697]       | 660 [644–688]       |
| Both monuments complete                           | 1,022 [1,004–1,047] | 1,021 [1,011–1,051] | 1,421 [1,401–1,441] |
| Stones earned / sold at puzzle 546                | 0 / 0               | 0 / 0               | 0 / 0               |
| Stones earned at puzzle 2,184                     | 1,562 [1,538–1,579] | 1,558 [1,536–1,576] | 1,568 [1,542–1,583] |
| Stones sold at puzzle 2,184                       | 0                   | 0                   | 784 [771–791]       |
| Stones earned / sold when both monuments complete | 401 / 0             | 405 / 0             | 804 / 402           |

Primary B/C visits happen before the workshop opens, so they contribute **zero
workshop credits**, while still counting for honours and their lifetime coin
allowances. This is timing, not allowance consumption: gems observed without an
eligible workshop do not use its allowance. C's median workshop levels finish at
641/646/651; A's at 649/653/659.

Each level's first affordability/purchase under the shared-wallet strategy:

| Site / paid level (stone price) | A                   | B                   | C                   |
| ------------------------------- | ------------------- | ------------------- | ------------------- |
| Moonstone Garden 1 (20)         | 655 [637–680]       | 656 [639–680]       | 660 [640–682]       |
| Garden 2 (30)                   | 691 [673–716]       | 690 [680–720]       | 760 [740–780]       |
| Garden 3 (40)                   | 760 [745–785]       | 770 [750–790]       | 900 [880–920]       |
| Garden 4 (50)                   | 850 [835–875]       | 860 [840–880]       | 1,080 [1,060–1,100] |
| Garden 5 (60)                   | 961 [943–986]       | 960 [950–990]       | 1,300 [1,280–1,320] |
| Moonrock Court 1 (20)           | 664 [646–691]       | 665 [650–690]       | 700 [680–720]       |
| Court 2 (30)                    | 721 [703–746]       | 720 [710–750]       | 820 [800–840]       |
| Court 3 (40)                    | 802 [784–827]       | 810 [790–830]       | 980 [960–1,000]     |
| Court 4 (50)                    | 901 [883–926]       | 900 [890–930]       | 1,180 [1,160–1,200] |
| Court 5 (60)                    | 1,021 [1,003–1,046] | 1,020 [1,010–1,050] | 1,420 [1,400–1,440] |

### Honours

Each cell gives median normal puzzle counts for **bronze / silver / gold**.
A dash means unavailable in this pattern, not a completion restriction.

| Family                                          | A               | B               | C               |
| ----------------------------------------------- | --------------- | --------------- | --------------- |
| New Hollow Pioneer (1 / 15 / 30 levels)         | 646 / 653 / 663 | 645 / 653 / 663 | 639 / 645 / 655 |
| Lunar Keepsake Collector (10 / 60 / 180 stones) | 650 / 682 / 802 | 650 / 690 / 810 | 643 / 680 / 800 |
| Landmark Patron (1 / 5 / 9 sites)               | 26 / 331 / 655  | 25 / 331 / 650  | 25 / 324 / 650  |
| Endless Seam (2,500 / 25,000 / 100,000 gems)    | — / — / —       | 8 / 115 / 472   | 3 / 36 / 150    |
| Ruby gold (25,000 gems)                         | 514 [508–520]   | 286 [286–291]   | 142 [140–143]   |
| Fusion gold (300 fusions)                       | 565 [546–567]   | 304 [286–316]   | 133 [133–136]   |

Ruby gold takes approximately **12.1–12.5k legal moves** in A, **11.3–11.9k** in B
and **11.1–11.4k** in C, counting normal moves plus the scheduled continuous moves
through that puzzle (the last visit may finish the rank earlier). Earlier campaign
positions therefore do not make these golds trivial. Pioneer and Patron still
require late town access; Keepsake gold remains a repeated-collection goal even
when stones are sold or spent. No shipped honour requirement should be changed.

### Counterfactuals, flags and ranked proposals

- Removing **VIP only** from C delays Twin Hollows by **0–2 puzzles** and final town
  completion by **0–2**. Intermediate era dates move by at most two puzzles in
  either direction under the greedy shared-wallet purchase strategy.
- Removing **sales only** leaves every era opening unchanged and final completion
  unchanged in two seeds; it finishes one puzzle earlier in the third because
  construction/purchase ordering changes. Keeping those stones instead finishes
  both monuments **400 puzzles sooner in every seed**.
- Removing **both** delays final town completion by **1–2 puzzles**. Removing saloon
  income as well delays it **6–9 puzzles**. Most acceleration comes from the saloon.
  C's Twin-construction VIP income is **17.16% of saloon income**; it does not
  overtake it. B's extra continuous coins move Twin opening by only 0–1 puzzle
  versus A; continuous play adds no normal victories or construction steps.
- Omitting optional coin foundations from A advances Twin opening by **1–2 puzzles**
  and required completion by **2–3**. Optional sponsorship is not the main bottleneck
  in this late-chapter replay model.
- **Deferred continuous sensitivity:** postpone C's visits until workshop level 3,
  then visit one old level three times per normal puzzle, keeping the same lifetime
  visit count, collection cadence and half-sales rule. Both monuments finish at
  **941 [931–961]**, versus town completion **660 [642–688]**. Accepted continuous
  credits total **882 [868–882]**; earned/sold stones at 2,184 are
  **2,450 [2,412–2,465] / 1,225 [1,206–1,232]**. Even the deferred pattern's
  Twin-construction sales supply **less than 0.5%** of coins in every seed. There is no early-completion
  or coin-source inversion flag.

Historical v1 comparison (same board samples and patterns): C opened Twin Hollows
at **638 [623–659]** and completed town at **661 [644–688]**. Its VIP income was
**110 / 114 coins per normal puzzle** in the late-campaign / Twin-construction
windows. New v2 pays **216 / 229** in those windows and advances those town dates
by **0–1 additional puzzles per seed**; the windows and purchasing order also shift,
so aggregate rows need not exactly double. A/B and all primary monument completion
dates remain unchanged. This replaces the earlier recommendation to keep VIP base five.

Ranked recommendations after the approved v2 change:

1. **Keep the measured terms:** 300 gems/credit, 3 lifetime credits/level, 250 coins
   per stone, VIP base 10 for new receipts, monument prices 20/30/40/50/60. No balance
   break warrants reducing these rewards or raising the prices.
2. **Watch the optional endgame tail before tuning.** Monuments take another
   349–761 normal puzzles after required town completion in A/B/C. If player data
   finds that too long, trial **20/30/40/50/50** (380 stones for both), saving roughly
   20 normal puzzles without sales or 40 when selling half at full workshop rate.
   This would be a separate pacing decision, not an exploit fix.
3. **Keep shipped honour goals fixed.** If more continuous mastery pursuit is
   wanted, measure a future Endless Seam diamond at **250,000 gems** rather than
   moving the shipped 100,000-gem gold. This needs its own calibration and generation.

### Limits and validation

This is a deterministic hint-led model, not player telemetry. Three visits reuse
one seed's 20-move sample per level; VIP hours restart authored schedules and the
same seed, omit crowd/building collisions and interruptions, and do not simulate
transport continuity between sessions. A/B omit real elapsed-time saloon income;
C models only the specified town hours, with no mine-time or offline saloon accrual.
No chests, incidental rewards, quests/events, raid losses, tool use, hammers or
player purchase/collection mistakes are included. Replays reuse observed payouts
rather than freshly randomized boards. Hoarding and dumping all continuous visits
within a single normal-puzzle interval, very long visits, and visits repeated
indefinitely are not simulated. Their coin/workshop lifetime caps still apply;
honours intentionally keep counting. The model does not measure calendar pacing
or prove balance under those excluded reward systems.

Current v2 Docker validation: the standalone VIP probe reproduced 96 active-town
hours, and all **27 integrated trajectories** completed both monuments. The
**3,276 board samples were reused**, not rerun; A/B results were identical to v1.
Focused VIP/integrity/unlimited-move coverage passed **8 files / 138 tests**.
The full `npm test` passed **216 files / 4,158 tests** in one run, with no timeout
failures or serial reruns. Build and bundle budgets, `npm run lint`, changed-file
Prettier, `check:save-rules` and `check:integrity-fixtures` passed. PHP validation
passed `save-integrity.php` (**442 assertions**), `saves.php` (**282 assertions**),
`concurrency.php`, `honours.php` (**167 assertions**) and PHPStan; database checks
used a throwaway PostgreSQL on port 55487.

Historical base-five Docker validation: all 1,638 normal victories and 1,638
continuous samples passed; all 27 integrated trajectories completed both monuments. Focused economy,
honours, VIP and unlimited-move progression coverage passed **6 files / 140 tests**.
Production build (including bundle budgets), `npm run lint` and changed-file
Prettier checks passed. Initial `npm test` had **4,122 passes / 30 timeout failures**
across 13 files under concurrent load. Rerunning those files with
`npx vitest run --fileParallelism=false --maxWorkers=1` passed **13 files / 532 tests**,
without changing tests or timeouts. All **216 files / 4,152 tests** therefore passed
across the original run and serial rerun; the original full run was not entirely green.
