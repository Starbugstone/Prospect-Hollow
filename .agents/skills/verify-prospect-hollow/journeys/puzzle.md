# Puzzle: run log, free reshuffle and a win past move 150

**Prerequisites:** fresh runner stack and passing doctor. No account; the save is new.
**Command:** `bash scripts/verify-gameplay.sh run "$RUN" puzzle`.
**Implementation:** `testing/browser/puzzle-recovery.cjs`.

1. Open level 1 from Build and make three matches with real pointer swipes. The
   script asks the game for a legal move; the swipe goes through the board canvas.
2. In the mine, open **Level status and controls** → **Settings** → **More options** →
   **Copy this puzzle for a bug report**. The copied log holds level 1 and three
   swaps. `testing/run-replay.test.js` replays it to the same board, and the same log
   with another seed must end in a refused move or on another board.
3. Recolour the board so that it has no legal match, then swipe. The status says
   **No moves left. A free shuffle to keep you going.** and a legal match exists again.
   Moves, run ID and power-ups are unchanged.
4. Set the move counter to 150 and the clock one hour past the speed target, then play
   on by swipes until **YOU DID IT!**. Return to the village. Level 1 has a star, level 2
   is next and coins were paid; a reload keeps all three.

Steps 3 and 4 prepare the board, counter and clock through the store. The legal-move
search, reshuffle, matches, victory and save are the game's own. The script stops after
200 turns to end stuck automation; the game has no such limit.

**Prove it can fail:** `PH_PUZZLE_INJECT_MOVE_CAP=1 bash scripts/verify-gameplay.sh run
"$RUN2" puzzle`, in another fresh run, makes the game refuse every swap once 150 moves
are played. Step 4 must then fail waiting for the next move.

Evidence: `puzzle.log`, `artifacts/puzzle-recovery/` (`replayed-log.json` and
`other-seed-log.json`, each with the `.log` of its replay, `reshuffle.png`, `victory.png`, `result.json`).
This covers one early board, not later mechanics. `testing/chapter-progression.test.js`
covers the unlimited-move rule through the campaign.
