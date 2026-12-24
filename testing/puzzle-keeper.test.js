import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { useGameStore } from '../src/stores/gameStore';
import { useCampaignStore } from '../src/stores/campaignStore';
import { localProfile } from '../src/services/localProfile';
import { townStorage } from '../src/services/townStorage';
import { createPuzzleKeeper, restorePuzzle } from '../src/services/puzzleKeeper';
import { createGem } from '../src/game/engine/GemFactory';
import { HintEngine } from '../src/game/engine/HintEngine';
import { BOARD_PRESENTERS } from '../src/game/phaser/boardPresenters';

// An unfinished puzzle survives a reload, a closed tab and a phone that discards the page,
// and is never brought back over newer progress.
let tabs, page, view, values, full;
beforeEach(() => {
  tabs = [];
  full = false;
  values = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (full) throw new Error('QuotaExceededError');
      values.set(key, value);
    },
  });
});
afterEach(() => {
  for (const { game, keeper } of tabs) {
    keeper.dispose();
    game.cancelHint();
  }
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
// A page load, in the order CloudRoot opens a town.
function open() {
  setActivePinia(createPinia());
  page = Object.assign(new EventTarget(), { hidden: false });
  view = new EventTarget();
  const game = useGameStore(),
    campaign = useCampaignStore();
  townStorage.ensure(campaign.profile());
  const tab = { game, campaign, playing: false };
  tab.keeper = createPuzzleKeeper({ game, playing: () => tab.playing, page, view });
  tabs.push(tab);
  restorePuzzle(game);
  tab.playing = true;
  tab.keeper.sync();
  return tab;
}
const hide = () => {
  page.hidden = true;
  page.dispatchEvent(new Event('visibilitychange'));
};
const show = () => {
  page.hidden = false;
  page.dispatchEvent(new Event('visibilitychange'));
};
// The browser throws the page away: nothing in it runs again.
function discard(tab) {
  tab.playing = false;
}
function startPuzzle(tab) {
  tab.game.bootstrap();
  tab.game.startLevel(1);
  tab.game.inputPaused = false;
}
const boardOf = (game) => JSON.parse(JSON.stringify(game.board));
const bestSwap = (game) =>
  new HintEngine().findBestMove(game.board, game.tiles, game.boardCols, game.boardRows).swap;
const kept = () => townStorage.handoff();

for (const [name, leave] of [
  ['a reload', () => view.dispatchEvent(new Event('pagehide'))],
  ['a phone discarding the hidden page', hide],
])
  it(`resumes the same puzzle after ${name}, with unlimited moves and no new run`, async () => {
    const first = open();
    startPuzzle(first);
    first.game.moves = 104;
    const { aIndex, bIndex } = bestSwap(first.game);
    await first.game.resolveSwap(aIndex, bIndex);
    const { runId, score } = first.game,
      board = boardOf(first.game);
    leave();
    discard(first);

    const next = open();
    expect(next.game.sessionActive).toBe(true);
    expect(next.game.board).toEqual(board);
    expect(next.game).toMatchObject({ currentLevelId: 1, moves: 105, score, runId });
    expect(next.campaign.issuedRun).toBe(runId);
    // On screen again: the copy is gone, and the puzzle finishes and pays once.
    expect(kept()).toBeNull();
    next.game.remainingLayers = 0;
    next.game.completeLevel();
    expect(next.campaign.completedCount).toBe(1);
  });

it('never gives a new gem the id of a restored one, which would leave a cell empty', async () => {
  const first = open();
  startPuzzle(first);
  hide();
  discard(first);
  // A reloaded page counts its gems from the start, so the restored ids are ahead of it.
  const nextId = parseInt(createGem('ruby').id.slice(4), 36) + 1;
  const snapshot = JSON.parse(JSON.stringify(kept()));
  snapshot.state.board.forEach((gem, n) => gem && (gem.id = `gem-${(nextId + n).toString(36)}`));
  townStorage.handoff(snapshot);

  const { game } = open();
  game.inputPaused = false;
  for (let move = 0; move < 3 && !game.levelCleared; move++) {
    const { aIndex, bIndex } = bestSwap(game);
    await game.resolveSwap(aIndex, bIndex);
    const ids = game.board.filter(Boolean).map(({ id }) => id);
    expect(new Set(ids).size).toBe(ids.length);
  }
  expect(game.moves).toBeGreaterThan(0);
});

it('keeps the last finished move when the page goes away during an animation', async () => {
  const tab = open();
  startPuzzle(tab);
  const board = boardOf(tab.game);
  let finish;
  const playSteps = () => new Promise((resolve) => (finish = resolve));
  tab.game.renderer = { animator: new Proxy({ playSteps }, { get: (o, k) => o[k] ?? (() => {}) }) };
  const { aIndex, bIndex } = bestSwap(tab.game);
  const move = tab.game.resolveSwap(aIndex, bIndex);
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  expect(tab.game.score).toBeGreaterThan(0);
  hide();
  // The move in flight has scored, but its board is not there yet: neither is stored.
  expect(kept().state).toMatchObject({ board, score: 0, moves: 0 });
  finish();
  await move;
  // It finished behind the hidden page, so the newer board replaces the copy.
  expect(kept().state).toMatchObject({ moves: 1, score: tab.game.score });
  tab.game.renderer = null;
});

it('drops the copy while the player is on the page, after leaving and after winning', () => {
  const tab = open();
  startPuzzle(tab);
  hide();
  expect(kept()).not.toBeNull();
  show();
  expect(kept()).toBeNull();
  tab.game.remainingLayers = 0;
  tab.game.completeLevel();
  hide();
  expect(kept()).toBeNull();
  show();
  tab.game.exitLevel();
  hide();
  expect(kept()).toBeNull();
});

it('opens the town when a kept puzzle no longer fits its save', () => {
  const tab = open();
  startPuzzle(tab);
  hide();
  discard(tab);
  const snapshot = kept();
  const save = JSON.parse(values.get('crystal-cascade-profile-v3'));
  save.issuedRun += 1;
  values.set('crystal-cascade-profile-v3', JSON.stringify(save));
  const next = open();
  expect(next.game.sessionActive).toBe(false);
  expect(kept()).toBeNull();
  // A transfer from another window still reports the mismatch and keeps its copy.
  const { kept: _, ...transfer } = snapshot;
  townStorage.handoff(transfer);
  expect(() => restorePuzzle(next.game)).toThrow('could not be restored');
  expect(kept()).not.toBeNull();
});

it('never disturbs play or the save when storage is full, or when this tab does not own the town', () => {
  const tab = open();
  startPuzzle(tab);
  full = true;
  expect(hide).not.toThrow();
  full = false;
  expect(kept()).toBeNull();
  tab.playing = false;
  show();
  hide();
  expect(kept()).toBeNull();
  expect(localProfile.save(tab.campaign.profile())).toBe(true);
});

it('gives a resumed board without a legal move its free reshuffle', async () => {
  const tab = open();
  startPuzzle(tab);
  hide();
  discard(tab);
  const next = open();
  const recover = vi.spyOn(next.game, 'ensurePlayableBoard').mockResolvedValue(true);
  vi.spyOn(next.game, 'refreshBoardVisuals').mockImplementation(() => {});
  vi.spyOn(next.game, 'clearBonusPreview').mockImplementation(() => {});
  next.game.attachRenderer({ scene: {}, boardContainer: {}, presenters: BOARD_PRESENTERS });
  await nextTick();
  expect(recover).toHaveBeenCalled();
});
