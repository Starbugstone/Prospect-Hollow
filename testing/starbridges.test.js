import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createGem } from '../src/game/engine/GemFactory';
import { useSeed } from '../src/game/engine/gameRandom';
import { HintEngine } from '../src/game/engine/HintEngine';
import { generateLevelConfigs } from '../src/game/engine/LevelGenerator';
import { MatchEngine } from '../src/game/engine/MatchEngine';
import { isPlayableCell } from '../src/game/engine/BoardTopology';
import {
  BRIDGE_CHARGES,
  bridged,
  cargoArrives,
  isBridge,
  isBridgeTrade,
} from '../src/game/engine/Starbridges';
import { TileManager } from '../src/game/engine/TileManager';
import { canSwapCells, layerCount } from '../src/game/engine/TileRules';
import { BoardInput } from '../src/game/phaser/BoardInput';
import { describeBonusCombo } from '../src/game/phaser/BonusComboEffects';
import { StarbridgeView } from '../src/game/phaser/StarbridgeView';
import { STARWAY_PLANS } from '../src/data/starwayLevels';
import { useCampaignStore } from '../src/stores/campaignStore';
import { useGameStore } from '../src/stores/gameStore';
import { replayRun, runReport } from '../src/stores/game/runLog';
import { simulateCampaignLevel } from './helpers/campaignSimulation';
import { opened, strandedCargo } from './helpers/boardRules';

const COLS = 5;
const ROWS = 7;
const COLORS = ['ruby', 'sapphire', 'emerald', 'topaz', 'amethyst'];
const at = (row, col) => row * COLS + col;
const engine = new MatchEngine();
const manager = new TileManager();
const plain = () => ({ type: 'standard', health: 0, maxHealth: 0 });
const VOID = { type: 'void', health: 0, maxHealth: 0 };

// Two rooms with solid rock in row 3. The rings lie at (2, 1) above it and (4, 3) below, and
// the basket at (6, 3). No swap in either room lines anything up until a test arranges one.
const TOP = at(2, 1);
const BOTTOM = at(4, 3);
function cavern({ charge = 0, ...cells } = {}) {
  const ring = (to) => ({
    ...plain(),
    bridge: 0,
    bridgeTo: to,
    bridgeCharge: charge,
    bridgeMax: BRIDGE_CHARGES,
  });
  const tiles = Array.from({ length: COLS * ROWS }, (_, index) =>
    Math.floor(index / COLS) === 3 ? { ...VOID } : plain(),
  );
  tiles[TOP] = ring(BOTTOM);
  tiles[BOTTOM] = ring(TOP);
  tiles[at(6, 3)].exit = true;
  const board = tiles.map((tile, index) =>
    isPlayableCell(tile)
      ? createGem(COLORS[((index % COLS) + Math.floor(index / COLS) * 2) % COLORS.length])
      : null,
  );
  for (const [index, type] of Object.entries(cells)) board[index] = createGem(type);
  return { board, tiles };
}
const trade = ({ board, tiles }, a, b) => engine.evaluateSwap(board, COLS, ROWS, a, b, tiles);
const resolve = ({ tiles }, evaluation) =>
  manager.getResolution({ ...evaluation, tiles, cols: COLS, rows: ROWS, gemTypes: COLORS });

beforeEach(() => useSeed(5));
afterEach(() => useSeed(null));

describe('charging a starbridge', () => {
  const match = (state, indices, type = 'ruby') =>
    manager.getResolution({
      ...state,
      cols: COLS,
      rows: ROWS,
      gemTypes: COLORS,
      matches: [{ type, indices }],
    });
  const charge = ({ tiles }) => [tiles[TOP].bridgeCharge, tiles[BOTTOM].bridgeCharge];

  it('takes one charge for both rings from a match on or beside either one', () => {
    for (const row of [at(2, 0), at(1, 0), at(4, 1), at(5, 2)]) {
      const state = cavern({ charge: 3 });
      const { steps } = match(state, [row, row + 1, row + 2]);
      expect(steps[0].bridgeCharges, `row from ${row}`).toEqual([
        { from: TOP, to: BOTTOM, left: 2 },
      ]);
      expect(charge(state)[0]).toBe(charge(state)[1]);
    }
    const away = cavern({ charge: 3 });
    expect(match(away, [at(0, 2), at(0, 3), at(0, 4)]).steps[0].bridgeCharges).toBeUndefined();
  });

  it('takes one from a blast only when it covers a ring', () => {
    const hit = cavern({ charge: 3 });
    expect(match(hit, [BOTTOM], 'bonus-activation').steps[0].bridgeCharges).toHaveLength(1);
    const near = cavern({ charge: 3 });
    expect(match(near, [BOTTOM + 1], 'bonus-activation').steps[0].bridgeCharges).toBeUndefined();
  });

  it('opens on the last charge, stays open and is never a goal', () => {
    const state = cavern({ charge: 1 });
    expect(bridged(state.tiles, TOP, BOTTOM)).toBe(false);
    const result = match(state, [at(2, 0), at(2, 1), at(2, 2)]);
    expect(result.steps[0].bridgeCharges[0].left).toBe(0);
    expect(charge(state)).toEqual([0, 0]);
    expect(bridged(state.tiles, TOP, BOTTOM) && bridged(state.tiles, BOTTOM, TOP)).toBe(true);
    expect(result.layersCleared).toBe(0);
    expect(state.tiles.reduce((sum, tile) => sum + layerCount(tile), 0)).toBe(0);
  });
});

describe('crossing a starbridge', () => {
  it('trades the two gems without a match, and back again', () => {
    const state = cavern();
    const [a, b] = [state.board[TOP], state.board[BOTTOM]];
    const there = trade(state, TOP, BOTTOM);
    expect(isBridgeTrade(there)).toBe(true);
    const result = resolve(state, there);
    expect([result.board[TOP], result.board[BOTTOM]]).toEqual([b, a]);
    expect(result.steps[0]).toMatchObject({ matches: [], cleared: [], drops: [], spawns: [] });
    expect(isBridgeTrade(trade({ ...state, board: result.board }, BOTTOM, TOP))).toBe(true);
  });

  it('is refused while the bridge is closed, for other cells and for held gems', () => {
    expect(trade(cavern({ charge: 1 }), TOP, BOTTOM).matches).toEqual([]);
    expect(trade(cavern(), TOP, BOTTOM + 1).matches).toEqual([]);
    const chained = cavern();
    chained.tiles[BOTTOM].chainHealth = 1;
    expect(trade(chained, TOP, BOTTOM).matches).toEqual([]);
  });

  it('counts a match the arriving gem makes', () => {
    const state = cavern({
      [TOP]: 'ruby',
      [BOTTOM + 1]: 'ruby',
      [BOTTOM - 1]: 'ruby',
    });
    const evaluation = trade(state, TOP, BOTTOM);
    expect(isBridgeTrade(evaluation)).toBe(false);
    expect(resolve(state, evaluation).steps[0].cleared).toEqual([BOTTOM - 1, BOTTOM, BOTTOM + 1]);
  });

  it('carries a pearl to the side with its basket, where it falls home', () => {
    const state = cavern({ [TOP]: 'relic' });
    expect(trade(state, TOP, BOTTOM).matches).toHaveLength(1);
    const crossed = resolve(state, trade(state, TOP, BOTTOM)).board;
    expect(crossed[BOTTOM].type).toBe('relic');
    const home = manager.getResolution({
      board: crossed,
      tiles: state.tiles,
      cols: COLS,
      rows: ROWS,
      gemTypes: COLORS,
      matches: [{ type: 'bonus-activation', indices: [at(5, 3), at(6, 3)] }],
    });
    expect(home.relicsCollected).toBe(1);
  });

  it('never strands a pearl: it may only cross to a cell it can leave by', () => {
    // Without a basket below, the far side would be a dead end.
    const dead = cavern({ [TOP]: 'relic' });
    dead.tiles[at(6, 3)].exit = false;
    expect(canSwapCells(dead.board, dead.tiles, TOP, BOTTOM, COLS, ROWS)).toBe(false);
    // One that only passes a ring on its way down does not count as leading back.
    const passing = cavern({ [at(5, 3)]: 'relic' });
    passing.tiles[at(6, 3)].exit = false;
    expect(cargoArrives(passing.board, passing.tiles, BOTTOM, COLS, ROWS)).toBe(false);
    // Two pearls have nothing to gain from trading places.
    const both = cavern({ [TOP]: 'relic', [BOTTOM]: 'relic' });
    expect(trade(both, TOP, BOTTOM).matches).toEqual([]);
  });

  it('fires a bonus where it lands, and two bonuses each on their own', () => {
    const state = cavern({ [TOP]: 'bomb' });
    const evaluation = trade(state, TOP, BOTTOM);
    const cleared = resolve(state, evaluation).steps.flatMap((step) => step.cleared);
    expect(cleared).toContain(BOTTOM);
    expect(cleared).toContain(at(5, 4));
    expect(cleared.filter((index) => index < at(3, 0))).toEqual([]);
    const pair = cavern({ [TOP]: 'bomb', [BOTTOM]: 'cross' });
    const fired = trade(pair, TOP, BOTTOM);
    expect(fired.matches[0].fusion).toBeUndefined();
    const both = resolve(pair, fired).steps.flatMap((step) => step.cleared);
    expect(both.some((index) => index < at(3, 0))).toBe(true);
    expect(both.some((index) => index > at(3, 4))).toBe(true);
  });
});

describe('two bonuses over a starbridge', () => {
  const kinds = ['bomb', 'cross', 'rainbow'];
  const pairs = kinds.flatMap((a, n) => kinds.slice(n).map((b) => [a, b]));
  it.each(pairs)('fires a %s and a %s apart, and announces no fusion', (a, b) => {
    const { board, tiles } = cavern({ [TOP]: a, [BOTTOM]: b });
    const result = engine.evaluateSwap(board, COLS, ROWS, TOP, BOTTOM, tiles);
    expect(result.matches[0].type).toBe('bonus-activation');
    expect(result.matches[0].fusion).toBeUndefined();
    const effects = [a, b].map((type, n) => ({ type, index: n ? TOP : BOTTOM }));
    const step = { matches: result.matches, cleared: [], bonusSwap: result.bonusSwap };
    expect(describeBonusCombo(step, effects)).toBeNull();
    // The same pair side by side still fuses, and says so.
    const near = engine.evaluateSwap(
      cavern({ [TOP]: a, [TOP + 1]: b }).board,
      COLS,
      ROWS,
      TOP,
      TOP + 1,
      tiles,
    );
    expect(near.bonusSwap).toHaveLength(2);
  });
});

describe('hints on a board with a starbridge', () => {
  const hints = new HintEngine();
  const best = ({ board, tiles }) => hints.findBestMove(board, tiles, COLS, ROWS);

  it('sends a waiting pearl across, but never offers an empty trade', () => {
    expect(best(cavern({ [TOP]: 'relic' })).swap).toEqual({ aIndex: TOP, bIndex: BOTTOM });
    for (const state of [cavern(), cavern({ [BOTTOM]: 'relic' })]) {
      const move = best(state);
      if (move) expect([move.swap.aIndex, move.swap.bIndex]).not.toEqual([TOP, BOTTOM]);
    }
  });

  it('still calls a board dead when only an empty trade is left, so it reshuffles', () => {
    const state = cavern({ [TOP]: 'relic' });
    expect(hints.findBestMove(state.board, state.tiles, COLS, ROWS, { first: true })).toBeNull();
  });
});

describe('the authored starbridge boards', () => {
  const levels = generateLevelConfigs();
  const bridges = levels.filter(({ tiles }) => tiles.some(isBridge));

  it('introduces them in chapter 102 and brings them back in later chapters', () => {
    expect(bridges.map(({ id }) => id)).toEqual([
      607, 608, 609, 610, 611, 612, 630, 671, 675, 682, 690,
    ]);
    expect(STARWAY_PLANS[0].id).toBe('starbridges');
    // The first board teaches one bridge with one pearl and nothing else.
    const { tiles, board } = bridges[0];
    expect(tiles.filter(isBridge)).toHaveLength(2);
    expect(board.filter((gem) => gem?.type === 'relic')).toHaveLength(1);
    expect(tiles.every((tile) => layerCount(tile) === 0)).toBe(true);
  });

  it('pairs every ring with one far ring on an ordinary, reachable cell', () => {
    for (const { id, tiles, boardCols: cols } of bridges)
      for (const [index, tile] of tiles.entries()) {
        if (!isBridge(tile)) continue;
        const other = tiles[tile.bridgeTo];
        expect(other, `level ${id}`).toMatchObject({ bridgeTo: index, bridge: tile.bridge });
        expect(tile, `level ${id}`).toMatchObject({ type: 'standard', bridgeCharge: 3 });
        expect(tile.exit ?? tile.signal ?? tile.chainHealth, `level ${id}`).toBeUndefined();
        const apart =
          Math.abs((index % cols) - (tile.bridgeTo % cols)) +
          Math.abs(Math.floor(index / cols) - Math.floor(tile.bridgeTo / cols));
        expect(apart, `level ${id}`).toBeGreaterThan(2);
      }
  });

  it('gives all cargo a way out, and needs the bridge for it', () => {
    let needed = 0;
    for (const level of bridges) {
      expect(strandedCargo(level), `level ${level.id}`).toEqual([]);
      const { board, boardCols: cols, boardRows: rows } = level;
      const without = opened(level.tiles).map((tile) => ({ ...tile, bridgeTo: undefined }));
      for (const [index, gem] of board.entries())
        if (gem?.type === 'relic' && !cargoArrives(board, without, index, cols, rows)) needed++;
    }
    expect(needed).toBeGreaterThanOrEqual(12);
  });

  it('keeps every pearl on a way out through whole games', () => {
    for (const level of bridges)
      for (const seed of [101, 102]) {
        const result = simulateCampaignLevel(level, seed, {
          observe: ({ board }, { tiles }) => {
            const { boardCols, boardRows } = level;
            expect(strandedCargo({ board, tiles, boardCols, boardRows }), `${level.id}`).toEqual(
              [],
            );
          },
        });
        expect(result, `level ${level.id} seed ${seed}`).toMatchObject({
          remaining: false,
          relics: 0,
        });
      }
  }, 60000);
});

describe('playing one through the store', () => {
  const hints = new HintEngine();
  function start(level, options) {
    setActivePinia(createPinia());
    useCampaignStore().records = Object.fromEntries(
      Array.from({ length: level - 1 }, (_, i) => [i + 1, { score: 1, stars: 1 }]),
    );
    const game = useGameStore();
    game.bootstrap();
    expect(game.startLevel(level, 'normal', options)).toBe(true);
    return game;
  }
  async function play(game, turns, until = () => false) {
    for (let turn = 0; turn < turns && !game.levelCleared && !until(game); turn++) {
      const { board, tiles, boardCols, boardRows, oreOrders } = game;
      const move = hints.findBestMove(board, tiles, boardCols, boardRows, { oreOrders });
      if (!move) await game.ensurePlayableBoard();
      else
        await game.resolveSwap(move.swap.aIndex, move.swap.bIndex, {
          activateInPlace: !!move.activateInPlace,
        });
    }
  }
  const open = (game) => game.tiles.some((tile) => isBridge(tile) && !tile.bridgeCharge);

  beforeEach(() => {
    useSeed(null);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  });
  afterEach(() => {
    useGameStore().cancelHint(true);
    vi.unstubAllGlobals();
  });

  it('replays a finished crossing exactly from its seed and moves', async () => {
    const live = start(607, { seed: 607 });
    await play(live, 200);
    expect(live.levelCleared).toBe(true);
    const log = JSON.parse(JSON.stringify(runReport(live)));
    const ends = live.tiles.flatMap((tile, index) => (isBridge(tile) ? [index] : []));
    expect(
      log.actions.some(({ a, b }) => a === ends[0] && b === ends[1]),
      'the log holds the crossing itself',
    ).toBe(true);
    expect(await replayRun(start(607), log)).toBe(log.fingerprint);
  });

  it('keeps an open bridge and its waiting pearl through an unfinished save', async () => {
    const live = start(608, { seed: 3 });
    await play(live, 60, open);
    expect(open(live)).toBe(true);
    const snapshot = JSON.parse(JSON.stringify(live.captureHandoff()));
    const { tiles, board } = JSON.parse(JSON.stringify({ tiles: live.tiles, board: live.board }));
    const again = start(1);
    again.restoreHandoff(snapshot);
    expect(again.currentLevelId).toBe(608);
    expect(JSON.parse(JSON.stringify(again.tiles))).toEqual(tiles);
    expect(JSON.parse(JSON.stringify(again.board))).toEqual(board);
    await play(again, 300);
    // The board view clears these once it has drawn the restored puzzle.
    Object.assign(again, { inputPaused: false, awaitingBoard: false });
    await play(again, 300);
    expect(again.levelCleared).toBe(true);
  });

  it('starts every new game with the bridge closed', async () => {
    const game = start(607, { seed: 9 });
    await play(game, 60, open);
    game.exitLevel();
    expect(game.startLevel(607)).toBe(true);
    expect(game.tiles.filter(isBridge).map(({ bridgeCharge }) => bridgeCharge)).toEqual([3, 3]);
  });
});

describe('choosing the rings by touch or keyboard', () => {
  const make = (charge, cells = {}) => {
    const { tiles, board } = cavern({ charge, ...cells });
    const animator = { highlightCell: vi.fn(), clearCellHighlights: vi.fn() };
    const gameStore = {
      tiles,
      board,
      boardCols: COLS,
      boardRows: ROWS,
      sessionActive: true,
      notifyPlayerActivity: vi.fn(),
      resolveSwap: vi.fn(),
      clearBonusPreview: vi.fn(),
      renderer: { animator },
    };
    const input = new BoardInput({ scene: {}, boardContainer: { x: 0, y: 0 }, gameStore });
    input.setLayout({ boardCols: COLS, boardRows: ROWS, cellSize: 60 });
    return { input, gameStore, animator };
  };

  it('marks the far ring of an open bridge and trades on the second tap', () => {
    const { input, gameStore, animator } = make(0);
    input.activateCell(TOP);
    expect(animator.highlightCell).toHaveBeenLastCalledWith(TOP, BOTTOM);
    input.activateCell(BOTTOM);
    expect(gameStore.resolveSwap).toHaveBeenCalledWith(TOP, BOTTOM);
    input.focusIndex = BOTTOM;
    input.handleKey({ key: 'Enter', preventDefault() {} });
    input.focusIndex = TOP;
    input.handleKey({ key: 'Enter', preventDefault() {} });
    expect(gameStore.resolveSwap).toHaveBeenLastCalledWith(BOTTOM, TOP);
  });

  it('only moves the selection while the bridge is closed', () => {
    const { input, gameStore, animator } = make(2);
    input.activateCell(TOP);
    input.activateCell(BOTTOM);
    expect(animator.highlightCell).toHaveBeenLastCalledWith(BOTTOM);
    expect(gameStore.resolveSwap).not.toHaveBeenCalled();
  });

  it('marks no way across while both rings carry a pearl, and says which one to free', async () => {
    const { input, gameStore, animator } = make(0, { [TOP]: 'relic', [BOTTOM]: 'relic' });
    input.activateCell(TOP);
    expect(animator.highlightCell).toHaveBeenLastCalledWith(TOP);
    const [callout, showMarkers, clearMarkers] = [vi.fn(), vi.fn(), vi.fn()];
    const finished = [];
    const view = new StarbridgeView({
      tiles: gameStore.tiles,
      cellSize: 60,
      boardCols: gameStore.boardCols,
      boardRows: gameStore.boardRows,
      indexToGemId: [],
      gemSprites: new Map(),
      position: (index) => ({ x: index, y: 0 }),
      ring: vi.fn(),
      bonuses: { callout },
      reducedMotion: true,
      showMarkers,
      clearMarkers,
      tween: () => new Promise((done) => finished.push(done)),
    });
    view.refuse(TOP, BOTTOM, gameStore.board);
    expect(callout).toHaveBeenCalledWith('FREE THIS RING FIRST', { x: BOTTOM, y: 0 }, 0x86ecff);
    expect(showMarkers).toHaveBeenLastCalledWith('refused', [BOTTOM], 0x86ecff);
    // The pearl below is the one with a way out, also when it is tapped first.
    view.refuse(BOTTOM, TOP, gameStore.board);
    expect(showMarkers).toHaveBeenLastCalledWith('refused', [BOTTOM], 0x86ecff);
    // Each outline goes away by itself, in its own time.
    finished[0]();
    await Promise.resolve();
    expect(clearMarkers).not.toHaveBeenCalled();
    finished[1]();
    await Promise.resolve();
    expect(clearMarkers).toHaveBeenCalledWith('refused');
    expect(callout).toHaveBeenLastCalledWith('FREE THIS RING FIRST', { x: BOTTOM, y: 0 }, 0x86ecff);
    // One pearl can cross, so any other refusal (a held gem) needs no such words.
    callout.mockClear();
    view.refuse(TOP, BOTTOM, cavern({ [TOP]: 'relic' }).board);
    expect(callout).not.toHaveBeenCalled();
  });
});
