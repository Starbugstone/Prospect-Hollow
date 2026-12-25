import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import VictoryModal from '../src/components/VictoryModal.vue';
import { OVERFLOW_COINS, bonusCapacity } from '../src/data/rewards';
import { localProfile } from '../src/services/localProfile';
import { createPuzzleKeeper, restorePuzzle } from '../src/services/puzzleKeeper';
import { townStorage } from '../src/services/townStorage';
import { useCampaignStore } from '../src/stores/campaignStore';
import { useGameStore } from '../src/stores/gameStore';
import { clientComponent, findNode, mountComponent, nodeText } from './helpers/componentMount';

const TNT = { id: 'tnt', kind: 'power', label: 'TNT', quantity: 1 };
let unmount, owner;
beforeEach(() => {
  const values = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  owner = null;
});
afterEach(() => {
  unmount?.();
  unmount = null;
  townStorage.setWriteGuard(() => true);
  vi.unstubAllGlobals();
});

// Two windows of one browser. As in CloudRoot, only the one that owns the town may write it, a
// window loads the save before it knows whether it does, and it loads it again as the owner.
let active;
function window(name) {
  const pinia = createPinia();
  const use = () => {
    active = name;
    setActivePinia(pinia);
  };
  townStorage.setWriteGuard(() => active === owner);
  use();
  const opened = { pinia, use, campaign: useCampaignStore(), game: useGameStore() };
  return Object.assign(opened, {
    refresh() {
      use();
      opened.campaign.reloadLocal();
    },
    own({ inGame = true } = {}) {
      owner = name;
      opened.refresh();
      return restorePuzzle(opened.game, { inGame });
    },
  });
}
const owned = ({ town, powers, integrity }) => ({
  coins: town.coins,
  tnt: powers.find(({ id }) => id === 'tnt').quantity,
  claims: integrity.actions.filter(({ kind }) => kind === 'chest-claim').length,
});
// The puzzle is won and its chest, with TNT in it, still closed.
function win(free, first = window('first')) {
  if (owner !== 'first') first.own();
  first.game.bootstrap();
  first.game.startLevel(1);
  first.game.remainingLayers = 0;
  first.game.completeLevel();
  expect(first.game.levelRewards).toHaveLength(1);
  first.campaign.pendingChests[0].items = [{ ...TNT }];
  first.game.levelRewards[0].items = [{ ...TNT }];
  first.campaign.powers.find(({ id }) => id === 'tnt').quantity =
    bonusCapacity(first.campaign.town) - free;
  expect(first.campaign.save()).toBe(true);
  return first;
}
function handOver(first) {
  first.use();
  const snapshot = first.game.captureHandoff();
  expect(first.campaign.save()).toBe(true);
  townStorage.handoff(snapshot);
  const resume = localProfile.suspendWrites();
  first.game.exitLevel();
  resume();
  owner = null;
}
function results(opened) {
  const { root, unmount: close } = mountComponent(
    clientComponent(VictoryModal, 'src/components/VictoryModal.vue'),
    { rewards: opened.game.levelRewards },
    { pinia: opened.pinia },
  );
  unmount = close;
  const part = (name) =>
    findNode(root, ({ props }) => String(props.class).split(' ').includes(name));
  // Its chest is already claimed: the results say what it gave, without another opening.
  expect(part('chest-trigger')).toBeFalsy();
  return { prize: nodeText(part('result-goals')), supplies: !!part('result-supplies') };
}

it.each([
  ['the last free place', 1, TNT, { tnt: 1, coins: 0 }],
  [
    'no place left',
    0,
    { id: 'coins', quantity: OVERFLOW_COINS },
    { tnt: 0, coins: OVERFLOW_COINS },
  ],
])('shows what the chest gave with %s, and gives it once', (_, free, shown, gained) => {
  const first = win(free);
  const before = owned(first.campaign);
  handOver(first);
  const second = window('second');
  second.own();
  const after = {
    coins: before.coins + gained.coins,
    tnt: before.tnt + gained.tnt,
    claims: before.claims + 1,
  };
  expect(owned(second.campaign)).toEqual(after);
  expect(second.game.levelRewards[0].items).toEqual([expect.objectContaining(shown)]);
  const { prize, supplies } = results(second);
  expect(prize).toContain(`+${shown.quantity} `);
  expect(supplies).toBe(shown === TNT);
  expect(owned(second.campaign)).toEqual(after);

  expect(second.campaign.save()).toBe(true);
  expect(owned(window('third').campaign)).toEqual(after);
});

it.each([
  ['at once', 0],
  ['after a cloud refresh while it waits', 1],
])('shows the prize opened in the first window, taking the town %s', (_, refreshes) => {
  const first = win(1);
  // This window opens while the first one still owns the town: it can only guess TNT.
  const second = window('second');
  for (let i = 0; i < refreshes; i++) second.refresh();

  first.use();
  const [chest] = first.game.levelRewards;
  const granted = first.campaign.claimChest(chest.id, 'coins');
  expect(granted.id).toBe('coins');
  chest.items = [granted];
  const after = owned(first.campaign);
  handOver(first);
  for (let i = 0; i < refreshes; i++) second.refresh();
  second.own();
  expect(owned(second.campaign)).toEqual(after);
  expect(second.game.levelRewards[0].items).toEqual([granted]);
  const { prize, supplies } = results(second);
  expect(prize).toContain(`+${granted.quantity} `);
  expect(supplies).toBe(false);

  // A refresh as the owner pays nothing more.
  second.refresh();
  expect(owned(second.campaign)).toEqual(after);
});

it('leaves the chest to the first window while a second never gets the town', () => {
  const first = win(1);
  const before = owned(first.campaign);
  const second = window('second');
  second.refresh();
  expect(second.campaign.save()).toBe(false);
  expect(second.campaign.recoveredChests).toEqual({});

  first.use();
  const [chest] = first.game.levelRewards;
  expect(first.campaign.claimChest(chest.id, 'tnt')).toMatchObject(TNT);
  expect(owned(first.campaign)).toEqual({
    coins: before.coins,
    tnt: before.tnt + 1,
    claims: before.claims + 1,
  });
  expect(first.campaign.save()).toBe(true);
  expect(owned(window('third').campaign)).toEqual(owned(first.campaign));
});

// The page keeper (puzzleKeeper.js) stores an unfinished board in the record a transfer uses.
function keep(opened) {
  const page = Object.assign(new EventTarget(), { hidden: true });
  const { game } = opened;
  const keeper = createPuzzleKeeper({ game, playing: () => true, page, view: new EventTarget() });
  keeper.sync();
  return keeper;
}

it('gives the chest once when the puzzle is won on a hidden page that is then closed', () => {
  const first = window('first');
  first.own();
  first.game.bootstrap();
  first.game.startLevel(1);
  const keeper = keep(first);
  expect(townStorage.handoff()).toMatchObject({ kept: true, state: { levelCleared: false } });
  first.game.remainingLayers = 0;
  first.game.completeLevel();
  expect(townStorage.handoff()).toBeNull();
  expect(first.campaign.pendingChests).toHaveLength(1);
  const { claims } = owned(first.campaign);
  keeper.dispose();

  const second = window('second');
  expect(second.own({ inGame: false })).toBe(true);
  expect(second.game.sessionActive).toBe(false);
  const after = owned(second.campaign);
  expect(after.claims).toBe(claims + 1);
  expect(owned(window('third').campaign)).toEqual(after);
});

it.each([
  ['a won puzzle that waits for a window', false],
  ['a won puzzle stored over the board kept from before', true],
])('opens %s on the home page, with the prize it gave', (_, older) => {
  const first = window('first');
  first.own();
  let old;
  if (older) {
    first.game.bootstrap();
    first.game.startLevel(1);
    keep(first).dispose();
    old = townStorage.handoff();
    expect(old.kept).toBe(true);
    // The kept board waits on the home page while the player starts another puzzle.
    first.game.exitLevel();
  }
  win(0, first);
  const { runId } = first.game;
  const before = owned(first.campaign);
  if (older) {
    expect(old.state.runId).not.toBe(runId);
    townStorage.handoff(old);
  }
  handOver(first);
  expect(townStorage.handoff().state).toMatchObject({ runId, levelCleared: true });

  const second = window('second');
  expect(second.own({ inGame: false })).toBe(true);
  const after = { ...before, coins: before.coins + OVERFLOW_COINS, claims: before.claims + 1 };
  expect(owned(second.campaign)).toEqual(after);
  expect(second.game).toMatchObject({ runId, levelCleared: true });
  expect(results(second).prize).toContain(`+${OVERFLOW_COINS} `);
  expect(townStorage.handoff()).toBeNull();

  // Moved on once more, it still shows what the chest gave, and gives nothing.
  const [{ items }] = second.game.levelRewards;
  handOver(second);
  const third = window('third');
  third.own();
  expect(owned(third.campaign)).toEqual(after);
  expect(third.game.levelRewards[0].items).toEqual(items);
});
