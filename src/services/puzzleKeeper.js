import { watch } from 'vue';
import { useCampaignStore } from '../stores/campaignStore';
import { townStorage } from './townStorage';

// Keeps an unfinished puzzle through a reload, a closed tab or a phone that discards a
// background page, in the same record a transfer to another window uses.
//
// A kept puzzle exists only while its page is hidden or gone. It is removed as soon as the
// page is on screen again, and townStorage drops it in the same write as any later payment,
// so it can never bring back a board from before powers were spent or rewards were paid.
// It is stored only after the progress it belongs to: a power whose use could not be saved
// would otherwise come back beside the board it changed.
export function createPuzzleKeeper({
  game,
  playing,
  store = townStorage,
  saveProgress = () => useCampaignStore().save(),
  page = document,
  view = window,
}) {
  // The board after the last finished move. A move in flight has already scored but not
  // changed the board, so it is replayed by the player rather than half saved.
  let settled = null;
  function remember() {
    if (!game.sessionActive || game.levelCleared) settled = null;
    else if (game.handoffReady) {
      settled = game.captureHandoff();
      // Capturing stops the play clock; it carries on by its own rules.
      game.syncRunClock();
    }
  }
  function write(snapshot) {
    try {
      if (snapshot || store.activeMeta()?.handoff) store.handoff(snapshot);
    } catch {
      // Full or unavailable storage loses only the unfinished board, as before.
    }
  }
  function sync() {
    if (!playing()) return;
    if (!page.hidden) return write(null);
    keep();
  }
  function keep() {
    if (!playing()) return;
    remember();
    const current = settled?.state.runId === game.runId ? settled : null;
    if (!current || !saveProgress()) return write(null);
    // The time spent before a move in flight counts, although its score does not yet.
    const { playClock } = game;
    write({
      ...current,
      elapsedMs: playClock.read(),
      clockStarted: playClock.started,
      kept: true,
    });
  }
  // Before a reload the player asked for: whether an unfinished puzzle will come back. One that
  // was never at rest has nothing to lose, and one waiting on the home page stays stored.
  function keptForReload() {
    if (!playing()) return true;
    keep();
    if (settled?.state.runId !== game.runId) return true;
    return store.activeMeta()?.handoff?.state.runId === game.runId;
  }
  const stop = watch(
    () => [game.sessionVersion, game.sessionActive, game.levelCleared, game.handoffReady],
    () => {
      remember();
      // A move can still finish after the page was hidden.
      if (page.hidden) keep();
      // Usually gone already; a copy that could not be removed on opening goes now.
      else if (playing()) write(null);
    },
    { flush: 'sync' },
  );
  page.addEventListener('visibilitychange', sync);
  view.addEventListener('pagehide', keep);
  view.addEventListener('pageshow', sync);
  return {
    sync,
    keptForReload,
    dispose() {
      stop();
      page.removeEventListener('visibilitychange', sync);
      view.removeEventListener('pagehide', keep);
      view.removeEventListener('pageshow', sync);
    },
  };
}

// Opens the puzzle stored with a town, or returns false when it has to wait: the home page never
// opens a kept one by itself, the player does by entering the game (appRoute.js). One handed
// over from another window was asked for, so it opens anywhere. A kept one that no longer fits the save (the town was
// corrected or played elsewhere since) is dropped: it must never stop the town from opening.
export function restorePuzzle(
  game,
  { inGame = true, store = townStorage, saveProgress = () => useCampaignStore().save() } = {},
) {
  const puzzle = store.handoff();
  if (!puzzle) return true;
  if (puzzle.kept && !inGame) {
    // Loading brought the save up to date (its format, new honours) and nothing has been played
    // since. That is written now, with the board beside it: at the next save it would look like
    // progress made without the board, which drops it (townStorage).
    try {
      if (saveProgress() && !store.handoff()) store.handoff(puzzle);
    } catch {
      // Full storage loses only the unfinished board.
    }
    return false;
  }
  try {
    game.restoreHandoff(puzzle);
  } catch (error) {
    if (!puzzle.kept) throw error;
  }
  try {
    store.handoff(null);
  } catch {
    // The keeper tries again; the town opens meanwhile.
  }
  return true;
}
