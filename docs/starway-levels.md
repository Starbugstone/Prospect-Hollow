# The way to First light: levels 607–690

Fourteen chapters below the crystal seams, 84 boards in the same grammar as
[the floating seam](hollow-mine-levels.md) and [the crystal seams](crystal-seam-levels.md).
They finish act VI (chapters 102–103), fill act VII (104–109) and act VIII (110–115); color sets
rotate with each act. Chapter 102 introduces one new mechanic, the [starbridge](#starbridges),
which returns in chapters 105 and 112–115; the other chapters pair mechanics that had not met
before. Moves stay unlimited, there is no puzzle timer, and a board with no legal match still
reshuffles for free. The text never names a town building, since the mine is not gated by the
town era.

| Chapter | Levels  | Name                 | What the pairing asks                                                    | Median moves by stop | Three stars (held out) |
| ------- | ------- | -------------------- | ------------------------------------------------------------------------ | -------------------- | ---------------------: |
| 102     | 607–612 | Starbridges          | Two linked rings: charge them, then trade gems and cargo across the rock | 7 41 40 51 24 67     |                    55% |
| 103     | 613–618 | The hourglass        | A narrow-necked cavern that a moon dial turns over                       | 39 40 41 44 19 58    |                    51% |
| 104     | 619–624 | Stamped beds         | A copied match is a blast, so it cracks encased fossils                  | 17 26 28 37 16 47    |                    53% |
| 105     | 625–630 | Lamp niches          | Lanterns behind gaps that only a spore burst or cross can span           | 21 38 29 36 19 46    |                    54% |
| 106     | 631–636 | Cold prisms          | Turned beams thaw a way to starglass                                     | 15 23 26 34 16 41    |                    50% |
| 107     | 637–642 | The breathing cavern | Two halves that fall apart, then together: who leaves before the dial?   | 27 34 52 49 17 68    |                    58% |
| 108     | 643–648 | Colour locks         | A phase seal beside a color seal shows the color it will bring           | 24 21 25 38 17 59    |                    51% |
| 109     | 649–654 | Answering stones     | A stamp lights the far end of a survey trail, if its number is next      | 24 26 32 39 16 50    |                    44% |
| 110     | 655–660 | Stamped grain        | Prints seal the crack a wall crystal cannot be matched across            | 21 20 22 26 18 46    |                    48% |
| 111     | 661–666 | Bound chords         | Roots hold the colors away from chord crystals                           | 20 27 22 35 15 43    |                    54% |
| 112     | 667–672 | The sealed sky       | Everything falls up, towards hatches behind a cracked roof               | 21 26 32 43 25 50    |                    60% |
| 113     | 673–678 | Far beacons          | Brazier crosses, turned by prisms, light lanterns on islands             | 26 34 48 42 24 54    |                    53% |
| 114     | 679–684 | The long descent     | Pearls on eleven rows, one sealed floor after another                    | 27 31 35 56 16 52    |                    58% |
| 115     | 685–690 | First light          | One board for each older act, then a trail and a bridge to the light     | 31 26 25 48 17 57    |                    53% |

Slot medians over the pack are 21, 26, 29, 39, 17 and 50 moves: introduce, practice, explore,
stretch, rest, finale, as in every earlier chapter.

## Starbridges

![Level 607 on a phone: a ring charging, the bridge opening, the pearl crossing and the pearl on the far side](images/starbridge-607.png)

Rules and guards: `src/game/engine/Starbridges.js`. Drawing: `src/game/phaser/StarbridgeView.js`.

- Two rings lie on two far-apart cells, often in rooms with solid rock between them. A match on or
  beside either ring, or a blast over one, gives both one charge, at most one per step of a move.
- Three charges open a bridge of light for the rest of the level. The player taps one ring and then
  the other, and the two gems trade places. No match is needed: this is the only such swap.
- Pearls and floatstones cross too, but only to a cell they can leave by (`cargoArrives`), so
  cargo is never stranded. A trade can always be made the other way. Two pearls cannot trade:
  neither ring then marks the other, and trying it says which ring to free.
- A bonus fires where it lands. Two bonuses traded across fire separately, and no
  fusion is announced; only touching ones fuse.
- Charging is no goal, so an unopened bridge never blocks a finished level, and an open one stays
  on the board like a portal. Pure trades do not count as legal matches: a board with no other
  move still gets its free reshuffle.
- Hints value charging a closed bridge, and send a waiting pearl across.
- A board may hold two pairs, one round and cyan, one square and pink. In the grammar they are
  the letters `A` and `H`. A restored board keeps its charge, and a run log replays crossings.
- Nothing moves on an idle board, so the game loop can sleep: light travels only when a bridge
  charges, opens, is selected or is crossed. Reduced motion shows the open bridge at once and
  fades the two gems across.

Why this and not the alternatives: portals already move gems between pockets without the player,
moon locks and dials already turn gravity over, and charge cores already reward charging with a
bonus. None lets the player choose what crosses, when, and in which direction.

| Level   | What it adds                                                                   |
| ------- | ------------------------------------------------------------------------------ |
| 607     | One bridge, one pearl and a handful of rubies: the delivery is the win         |
| 608–609 | Two bridges at once; then a pearl down and a floatstone up                     |
| 610     | Gates under the far rings: send a bonus over                                   |
| 611–612 | A wide chasm to rest on; then a queue of pearls at one ring                    |
| 630     | A closet where nothing can match: send a bonus across, or reach it by a blast  |
| 671     | An upside-down cavern: the pearl falls up to its ring and on from the far side |
| 675     | Two islands of four cells; one bomb sent across lights a whole island          |
| 682     | Two bridges in a chain, down three landings                                    |
| 690     | The finale: a trail cut in two by rock, and the last pearl crossing it         |

`testing/starbridges.test.js` covers the rules, the guards, hints, saved boards, replays and input.
`testing/browser/starbridge.cjs` plays one in a phone-sized browser and crosses with two taps.

## Engine changes for sealed chambers

A sealed chamber took no gravity direction, because a sealed cell is not playable when the
level is built. In an upside-down cavern the opened room therefore fell down while the rest
fell up. `LevelGenerator.js` now gives sealed cells their cavern's direction. No level before
667 combines the two, and `testing/starway-levels.test.js` holds all 606 shipped levels to a hash
taken on `preprod` before this append.

A chamber also needs a wall of its own: `LevelGenerator.js` now rejects one without, because it
would open on the first move.

## Calibration

`FIRST_SEED=1 node scripts/measure-campaign.mjs . 30 690 607,…,690` in Docker, then
`node scripts/calibrate-star-targets.mjs <file> 607 690`. Raw results are git-ignored.

- **Completion.** All 2,520 calibration runs and all 1,680 held-out runs (seeds 101–120) finish,
  hint-led and without inventory powers.
- **Moves.** Median 31, 90th percentile 61, longest 237; 46 of 2,520 runs passed 100 moves, most of
  them where cargo waits for a dial or a ring (612, 614, 639, 642). Free reshuffles: 383 in
  2,520 runs, most on 618, 676 and 678, whose rock leaves narrow columns.
- **Chest targets** are 80% of the median score over seeds 1–30, to the nearest 500
  (`testing/levels/starway-calibration.test.js`).
- **Star targets.** 53% of held-out runs earn three stars. 634, 653 and 664 left only 3–5
  runs of 20 and were lowered to 6–7. 611, 623, 648 and 656 keep 5 of 20 as challenges.
- **Coins.** The summed median is 6.1M for 84 boards, about 73k each, against 77k on chapter 101.
  The payout rule is unchanged ([economy balance](economy-balance.md)).

Drafts that were changed rather than accepted: panes no beam could reach (632, 633, 635, 636),
islands off every diagonal of their prisms (674), chains in the hourglass neck that caused three
reshuffles a run (618), and roofs in ordinary gravity that left dead boards (chapter 112).
An independent review then found a chamber with no wall (682) and stamps that could not reach
what their tip promised (now 624, and 650, 656, 657, 660, 685). Those boards were redrawn or, with starbridges, replaced (682 and the first Stamped beds,
which moved from chapter 102 to 104), 681 eased, and
`testing/starway-levels.test.js` checks walls and print reach.

A second review, of the starbridges, measured 15 ordinary moves after the first delivery on 607 and
a 193-move run on 609. 607 now asks for 10 rubies instead of 30 (median 7 moves) and 609's floatstone
waits in a wider room (longest of 30 runs: 80).

A last calibration run moved ten chest targets by one rounding step (610–612, 619, 620, 622, 627,
630, 682 and 690): hints now value a closed bridge, which shifts the medians slightly.

`testing/browser/starbridge.cjs` plays 607 with real taps: the pearl must be delivered once or stand
on the far side after gravity, and the finished level must be stored and paid once, also after a
reload. `testing/browser/mixed-builds.cjs` rehearses an older build on a newer save.

## Players who had finished 606 levels

- Every record, star, honour and building stays. The mine offers level 607; 608 stays locked.
- Replays follow the existing rule: a finished museum keeps them open, and without one they
  return when level 690 is done. The next new level is always playable, so no one is stuck, and
  a replay accepted before the update still finishes and pays once.
- The museum counts three-star levels out of 690. A pending "every level" celebration is dropped,
  as when the campaign grew from 546 to 606, and returns when it is true again.
- The mine cart keeps its fixed 546-level fill.
- Honours gained Starway Prospector (levels 618, 654 and 690) and the ranks in
  [the honours guide](honours.md#levels-607690-2026-12-26).
- The save format is now 6. A build that ends at level 606 opens such a save read-only and the
  server refuses its upload: it would open a chest of level 690 at chapter-one value (500 coins
  instead of 4,000) and drop an unfinished board of a level it does not know. New levels or
  eras need a new format number; `testing/shared-game-rules.test.js` pins the counts.
  The build live on `main` (format 5) already has this read-only check.
  The new format is written by the first save of any town, also below level 607, so rolling the
  code back leaves those towns read-only. See
  [rolling back past a new save format](backend/production.md#rolling-back-past-a-new-save-format).
