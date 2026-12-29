import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { useGameStore } from '../src/stores/gameStore';
import { useCampaignStore } from '../src/stores/campaignStore';
import { useInventoryStore } from '../src/stores/inventoryStore';
import { SAVE_SCHEMA_VERSION } from '../src/data/saveFormat';
import { localProfile } from '../src/services/localProfile';
import { townStorage } from '../src/services/townStorage';
import { createPuzzleKeeper, restorePuzzle } from '../src/services/puzzleKeeper';
import { createGem, reserveGemIds } from '../src/game/engine/GemFactory';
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
  if (!campaign.readOnly) townStorage.ensure(campaign.profile());
  const tab = { game, campaign, playing: false };
  tab.keeper = createPuzzleKeeper({
    game,
    playing: () => tab.playing && !campaign.readOnly,
    page,
    view,
  });
  tabs.push(tab);
  if (!campaign.readOnly) restorePuzzle(game);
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
// A resumed board takes input once its renderer has shown it.
function draw({ game }) {
  vi.spyOn(game, 'refreshBoardVisuals').mockImplementation(() => {});
  vi.spyOn(game, 'clearBonusPreview').mockImplementation(() => {});
  game.attachRenderer({ scene: {}, boardContainer: {}, presenters: BOARD_PRESENTERS });
  game.renderer = null;
  game.inputPaused = false;
}
// A swap whose animation runs until finish() is called.
function swapInFlight(game) {
  let finish;
  const playSteps = () => new Promise((resolve) => (finish = resolve));
  game.renderer = { animator: new Proxy({ playSteps }, { get: (o, k) => o[k] ?? (() => {}) }) };
  const { aIndex, bIndex } = bestSwap(game);
  const move = game.resolveSwap(aIndex, bIndex);
  return vi
    .waitFor(() => expect(finish).toBeTypeOf('function'))
    .then(() => ({ finish: () => finish(), move, aIndex, bIndex }));
}
function startContinuous(tab, options) {
  tab.campaign.records[1] = { score: 10, stars: 1 };
  tab.campaign.town.buildings.museum = 1;
  tab.game.bootstrap();
  tab.game.startLevel(1, 'continuous', options);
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

  const next = open(),
    { game } = next;
  draw(next);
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

it('resumes the whole first puzzle after a reload during its intro', () => {
  const tab = open();
  tab.game.bootstrap();
  // With a window the intro waits for the renderer, as in the browser.
  vi.stubGlobal('window', new EventTarget());
  tab.game.startLevel(1);
  expect(tab.game.animationInProgress).toBe(true);
  const board = boardOf(tab.game),
    { objectives } = tab.game;
  hide();
  discard(tab);
  const next = open();
  expect(next.game.board).toEqual(board);
  expect(next.game.objectives).toEqual(objectives);
  expect(next.game.remainingLayers).toBeGreaterThan(0);
  expect(next.campaign.completedCount).toBe(0);
});

it('refuses a board that was not set up yet', () => {
  const tab = open();
  startPuzzle(tab);
  hide();
  discard(tab);
  const whole = JSON.parse(JSON.stringify(kept()));
  for (const damage of [
    { board: whole.state.board.map(() => null) },
    { tiles: [] },
    { objectives: [] },
  ]) {
    townStorage.handoff({ ...whole, state: { ...whole.state, ...damage } });
    const next = open();
    expect(next.game.sessionActive, Object.keys(damage)[0]).toBe(false);
    expect(kept()).toBeNull();
    discard(next);
  }
});

it('keeps the time and the pay already credited when a resumed page is discarded again', async () => {
  const tab = open();
  startContinuous(tab);
  tab.game.collectedJewels = 25;
  tab.game.score = 100;
  tab.game.syncContinuous();
  tab.game.playClock.elapsed = 90000;
  tab.game.playClock.started = true;
  hide();
  discard(tab);
  const next = open();
  draw(next);
  await swapInFlight(next.game);
  hide();
  discard(next);
  const last = open();
  expect(last.game.elapsedMs).toBe(90000);
  expect(last.campaign.continuousRun?.credited).toBe(2);
});

it('never keeps an older board beside the pay of a move that finished while hidden', async () => {
  const tab = open();
  startContinuous(tab, { seed: 127 });
  while (tab.game.collectedJewels < 9) {
    const { aIndex, bIndex } = bestSwap(tab.game);
    await tab.game.resolveSwap(aIndex, bIndex);
  }
  const coins = tab.campaign.town.coins;
  const { finish, move } = await swapInFlight(tab.game);
  hide();
  const old = kept().state.moves;
  // The save with the pay is stored; nothing written after it fits.
  const mixed = [];
  localStorage.setItem = (key, value) => {
    const save = JSON.parse(value);
    if (values.get(key) && JSON.parse(values.get(key)).town.coins > coins)
      throw new Error('QuotaExceededError');
    if (save.town.coins > coins && save._cloud.active.handoff?.state.moves === old) mixed.push(key);
    values.set(key, value);
  };
  finish();
  await move;
  expect(tab.campaign.town.coins).toBeGreaterThan(coins);
  expect(mixed).toEqual([]);
  expect(kept()).toBeNull();
  tab.game.renderer = null;
});

it('gives up the kept board, never a save, when both do not fit', () => {
  const tab = open();
  startPuzzle(tab);
  hide();
  const key = 'crystal-cascade-profile-v3';
  const limit = values.get(key).length;
  localStorage.setItem = (name, value) => {
    if (value.length > limit) throw new Error('QuotaExceededError');
    values.set(name, value);
  };
  // Only the saloon's income moved, so the board could stay, but it no longer fits.
  const profile = tab.campaign.profile();
  profile.town = { ...profile.town, income: { ...profile.town.income, note: 'x'.repeat(200) } };
  expect(localProfile.save(profile)).toBe(true);
  expect(kept()).toBeNull();
  expect(JSON.parse(values.get(key)).town.income.note).toHaveLength(200);
});

it('keeps the board through a save that only moves the saloon income', () => {
  const tab = open();
  startPuzzle(tab);
  hide();
  const profile = tab.campaign.profile();
  profile.town = { ...profile.town, income: { ...profile.town.income, stored: 3, at: 5 } };
  expect(localProfile.save(profile)).toBe(true);
  expect(kept()).not.toBeNull();
  profile.town = { ...profile.town, coins: profile.town.coins + 1 };
  expect(localProfile.save(profile)).toBe(true);
  expect(kept()).toBeNull();
});

it('drops a kept board whose level changed in a game update', () => {
  const tab = open();
  startPuzzle(tab);
  hide();
  discard(tab);
  const snapshot = JSON.parse(JSON.stringify(kept()));
  expect(snapshot.rules).toBeTruthy();
  townStorage.handoff({ ...snapshot, rules: 'an older level' });
  const next = open();
  expect(next.game.sessionActive).toBe(false);
  expect(kept()).toBeNull();
});

it.each([true, false])(
  'takes no move or power before a restored board is drawn (kept: %s)',
  async (isKept) => {
    const tab = open();
    startPuzzle(tab);
    for (const id of ['shuffle', 'clear-row', 'tnt'])
      tab.campaign.powers.find((power) => power.id === id).quantity = 1;
    tab.campaign.save();
    hide();
    discard(tab);
    if (!isKept) {
      const { kept: _, ...transfer } = kept();
      townStorage.handoff(transfer);
    }
    const next = open(),
      inventory = useInventoryStore();
    next.game.inputPaused = false;
    const board = boardOf(next.game);
    const { aIndex, bIndex } = bestSwap(next.game);
    for (const id of ['shuffle', 'clear-row', 'tnt'])
      expect(await inventory.usePowerUp(id), id).toBe(false);
    expect(await next.game.resolveSwap(aIndex, bIndex)).toBe(false);
    expect(next.game.board).toEqual(board);
    expect(inventory.availableQuantity('shuffle')).toBe(1);
    draw(next);
    expect(await inventory.usePowerUp('shuffle')).toBe(true);
  },
);

it('opens the town when the copy cannot be removed, and removes it later', async () => {
  const tab = open();
  startPuzzle(tab);
  hide();
  discard(tab);
  full = true;
  let next;
  expect(() => (next = open())).not.toThrow();
  expect(next.game.sessionActive).toBe(true);
  full = false;
  draw(next);
  const { aIndex, bIndex } = bestSwap(next.game);
  await next.game.resolveSwap(aIndex, bIndex);
  expect(kept()).toBeNull();
});

it('counts on only from gem ids the game could have made', () => {
  const next = () => parseInt(createGem('ruby').id.slice(4), 36);
  const before = next();
  reserveGemIds([
    null,
    { id: 'gem-zzzzzzzzzzzzzzzzzz' },
    { id: 'relic-zzzz' },
    { id: 'gem-zz zz' },
    { id: 7 },
  ]);
  expect(next()).toBe(before + 1);
  reserveGemIds([{ id: `gem-${(before + 50).toString(36)}` }]);
  expect(next()).toBe(before + 51);
});

it.each(['a reload', 'another window'])(
  'keeps a puzzle from %s when its board never loads and the page is reloaded',
  async (source) => {
    const tab = open();
    startPuzzle(tab);
    const { aIndex, bIndex } = bestSwap(tab.game);
    await tab.game.resolveSwap(aIndex, bIndex);
    const { runId, score } = tab.game,
      board = boardOf(tab.game);
    hide();
    discard(tab);
    if (source === 'another window') {
      const { kept: _, ...transfer } = kept();
      townStorage.handoff(transfer);
    }
    // The board's code fails to load, so no renderer is attached. The player reloads.
    const failed = open();
    expect(failed.game.awaitingBoard).toBe(true);
    expect(kept()).toBeNull();
    view.dispatchEvent(new Event('pagehide'));
    discard(failed);

    const next = open();
    expect(next.game.board).toEqual(board);
    expect(next.game).toMatchObject({ runId, score, moves: 1, sessionActive: true });
    expect(next.campaign.issuedRun).toBe(runId);
    draw(next);
    const swap = bestSwap(next.game);
    await next.game.resolveSwap(swap.aIndex, swap.bIndex);
    expect(next.game.moves).toBe(2);
  },
);

// Storage was full while the player used something or was paid, and has room again by the
// time the page goes away: the board may only come back together with that same progress.
it.each(['shuffle', 'clear-row', 'tnt'])(
  'never gives back a %s whose use could not be saved',
  async (id) => {
    const tab = open();
    startPuzzle(tab);
    const slot = tab.campaign.powers.find((power) => power.id === id);
    slot.quantity = 1;
    tab.campaign.save();
    full = true;
    const { game } = tab;
    if (id === 'tnt') {
      game.setBonusMode(id);
      expect(await game.resolveBonusClick(game.board.findIndex(Boolean))).toBe(true);
    } else expect(await useInventoryStore().usePowerUp(id)).toBe(true);
    expect(slot.quantity).toBe(0);
    const used = boardOf(game);
    full = false;
    hide();
    discard(tab);
    const next = open();
    expect(next.game.board).toEqual(used);
    expect(next.campaign.powers.find((power) => power.id === id).quantity).toBe(0);
  },
);

it('keeps no board while the progress it belongs to cannot be saved', async () => {
  const tab = open();
  startPuzzle(tab);
  const slot = tab.campaign.powers.find(({ id }) => id === 'shuffle');
  slot.quantity = 1;
  tab.campaign.save();
  // Only the profile with the spent Shuffle is refused; a board alone would still fit.
  const store = localStorage.setItem;
  localStorage.setItem = (key, value) => {
    const saved = JSON.parse(value).powers?.find(({ id }) => id === 'shuffle');
    if (saved?.quantity === 0) throw new Error('QuotaExceededError');
    store(key, value);
  };
  expect(await useInventoryStore().usePowerUp('shuffle')).toBe(true);
  hide();
  expect(kept()).toBeNull();
  discard(tab);
  const next = open();
  expect(next.game.sessionActive).toBe(false);
  expect(next.campaign.powers.find(({ id }) => id === 'shuffle').quantity).toBe(1);
});

it('pays a continuous move whose save failed exactly once after a reload', async () => {
  const tab = open();
  startContinuous(tab, { seed: 127 });
  tab.campaign.save();
  full = true;
  for (let move = 0; move < 4; move++) {
    const { aIndex, bIndex } = bestSwap(tab.game);
    await tab.game.resolveSwap(aIndex, bIndex);
  }
  expect(tab.game.collectedJewels).toBeGreaterThan(9);
  full = false;
  hide();
  discard(tab);
  const next = open();
  const jewels = next.game.collectedJewels;
  next.game.syncContinuous();
  next.game.syncContinuous();
  const { town, continuousRun, continuousRecords } = next.campaign;
  expect(jewels).toBe(tab.game.collectedJewels);
  expect(continuousRun.credited).toBeGreaterThan(0);
  expect(town.coins).toBe(continuousRun.credited);
  expect(continuousRecords[1].coins).toBe(continuousRun.credited);
});

it('keeps the time spent before a move that was still animating, without its score', async () => {
  const tab = open();
  startPuzzle(tab);
  let now = 0;
  tab.game.playClock.now = () => now;
  tab.game.syncRunClock(true);
  now = 93000;
  await swapInFlight(tab.game);
  tab.game.syncRunClock(false);
  hide();
  discard(tab);
  const next = open();
  expect(next.game).toMatchObject({ elapsedMs: 93000, score: 0, moves: 0 });
  expect(next.game.playClock.started).toBe(true);
});

it('does not run the clock before a restored board is drawn', () => {
  const tab = open();
  startPuzzle(tab);
  hide();
  discard(tab);
  const { game } = open();
  let now = 0;
  game.playClock.now = () => now;
  game.inputPaused = false;
  game.renderer = {}; // Attached, but nothing is on screen yet.
  game.syncRunClock();
  now = 5000;
  game.syncRunClock(false);
  expect(game.elapsedMs).toBe(0);
  game.renderer = null;
});

// A restored board whose renderer is attached; paint() brings it on screen.
function awaitDrawing() {
  const tab = open();
  startPuzzle(tab);
  hide();
  discard(tab);
  const { game } = open();
  const frames = [];
  vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame));
  vi.spyOn(game, 'refreshBoardVisuals').mockImplementation(() => {});
  vi.spyOn(game, 'clearBonusPreview').mockImplementation(() => {});
  game.inputPaused = false;
  game.attachRenderer({
    scene: {},
    boardContainer: { x: 0, y: 0 },
    presenters: BOARD_PRESENTERS,
  });
  const { boardCols, boardRows } = game;
  game.renderer.input.setLayout({ boardCols, boardRows, cellSize: 40 });
  game.renderer.animator = new Proxy({}, { get: () => () => {} });
  const paint = () => {
    while (frames.length) frames.shift()();
  };
  return { game, input: game.renderer.input, paint };
}

it('takes only gestures that began on a board the player could see', async () => {
  const { game, input, paint } = awaitDrawing();
  const { aIndex, bIndex } = bestSwap(game);
  const pointer = (index) => ({
    id: 0,
    x: 20 + 40 * (index % game.boardCols),
    y: 20 + 40 * Math.floor(index / game.boardCols),
  });
  const swap = vi.spyOn(game, 'resolveSwap');
  input.handlePointerDown(pointer(aIndex));
  input.activateCell(aIndex);
  input.handleKey({ key: 'ArrowRight', preventDefault() {} });
  expect(input).toMatchObject({ startCell: null, selectedCell: null, focusIndex: 0 });
  paint();
  expect(game.inputBlocked).toBe(false);
  input.handlePointerMove(pointer(bIndex));
  input.handlePointerUp(pointer(bIndex));
  expect(swap).not.toHaveBeenCalled();
  input.handlePointerDown(pointer(aIndex));
  input.handlePointerMove(pointer(bIndex));
  await vi.waitFor(() => expect(game.moves).toBe(1));
});

it('offers the automatic hint on a restored board that took long to load', () => {
  vi.useFakeTimers();
  try {
    const { game, paint } = awaitDrawing();
    game.scheduleHint();
    vi.advanceTimersByTime(20000);
    expect(game.hintMove).toBeNull();
    paint();
    vi.advanceTimersByTime(20000);
    expect(game.hintMove).not.toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it('drops a kept board of a level this version does not know', () => {
  const tab = open();
  startPuzzle(tab);
  const transfer = tab.game.captureHandoff();
  discard(tab);
  // Handed over by a window that knows the level but never said which version of it.
  transfer.state.currentLevelId = 100000;
  for (const rules of [null, undefined]) {
    townStorage.handoff({ ...transfer, rules });
    const received = open();
    expect(received.game.sessionActive).toBe(true);
    draw(received);
    hide();
    discard(received);
    townStorage.handoff({ ...transfer, rules, kept: true });
    expect(open().game.sessionActive).toBe(false);
    expect(kept()).toBeNull();
  }
});

it('never opens a kept board on a save that was imported since', () => {
  const tab = open();
  startPuzzle(tab);
  const { game } = tab;
  hide();
  discard(tab);
  expect(kept()).not.toBeNull();
  // The same town's backup, with the same run still open.
  townStorage.import(townStorage.active().profile);
  expect(kept()).toBeNull();
  expect(open().game.sessionActive).toBe(false);
  expect(game.sessionActive).toBe(true);
});

it('never takes a board of another game version for its own after a reload', () => {
  const tab = open();
  startPuzzle(tab);
  const transfer = tab.game.captureHandoff();
  discard(tab);
  // Handed over by a window whose level was different, or that did not say.
  for (const rules of ['another-version', undefined]) {
    townStorage.handoff({ ...transfer, rules });
    const received = open();
    expect(received.game.sessionActive).toBe(true);
    draw(received);
    hide();
    discard(received);
    expect(open().game.sessionActive).toBe(false);
  }
  townStorage.handoff(transfer);
  const received = open();
  draw(received);
  hide();
  discard(received);
  expect(open().game.sessionActive).toBe(true);
});

// An older client meets levels it does not know: see the schema 6 note in saveFormat.js.
it('leaves the board and chests of a save from a newer game untouched', async () => {
  const first = open();
  startPuzzle(first);
  const { aIndex, bIndex } = bestSwap(first.game);
  await first.game.resolveSwap(aIndex, bIndex);
  hide();
  discard(first);
  const key = townStorage.selectedKey();
  const save = JSON.parse(localStorage.getItem(key));
  save.schemaVersion = SAVE_SCHEMA_VERSION + 1;
  save.pendingChests = [
    { id: '9999-completion', source: 'completion', levelId: 9999, items: [{ kind: 'coins' }] },
  ];
  save._cloud.active.handoff.state.currentLevelId = 9999;
  const raw = JSON.stringify(save);
  for (const keep of [true, false]) {
    save._cloud.active.handoff.kept = keep;
    const stored = keep ? raw : JSON.stringify(save);
    localStorage.setItem(key, stored);
    const older = open();
    expect(older.campaign.readOnly).toBe(true);
    expect(older.campaign.save()).toBe(false);
    older.game.cancelHint();
    discard(older);
    expect(localStorage.getItem(key)).toBe(stored);
  }
});
