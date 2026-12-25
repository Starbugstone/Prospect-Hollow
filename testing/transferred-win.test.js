import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import VictoryModal from '../src/components/VictoryModal.vue';
import { OVERFLOW_COINS, bonusCapacity } from '../src/data/rewards';
import { localProfile } from '../src/services/localProfile';
import { townStorage } from '../src/services/townStorage';
import { useCampaignStore } from '../src/stores/campaignStore';
import { useGameStore } from '../src/stores/gameStore';
import { clientComponent, findNode, mountComponent, nodeText } from './helpers/componentMount';

const TNT = { id: 'tnt', kind: 'power', label: 'TNT', quantity: 1 };
let unmount;
beforeEach(() => {
  const values = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  vi.stubGlobal('cancelAnimationFrame', () => {});
});
afterEach(() => {
  unmount?.();
  unmount = null;
  vi.unstubAllGlobals();
});

const window = () => {
  const pinia = createPinia();
  setActivePinia(pinia);
  return { pinia, campaign: useCampaignStore(), game: useGameStore() };
};
const owned = ({ town, powers, integrity }) => ({
  coins: town.coins,
  tnt: powers.find(({ id }) => id === 'tnt').quantity,
  claims: integrity.actions.filter(({ kind }) => kind === 'chest-claim').length,
});

it.each([
  ['the last free place', 1, TNT, { tnt: 1, coins: 0 }],
  [
    'no place left',
    0,
    { id: 'coins', quantity: OVERFLOW_COINS },
    { tnt: 0, coins: OVERFLOW_COINS },
  ],
])('shows what the chest gave with %s, and gives it once', (_, free, shown, gained) => {
  const first = window();
  first.game.bootstrap();
  first.game.startLevel(1);
  first.game.remainingLayers = 0;
  first.game.completeLevel();
  // The puzzle is won and its chest, with TNT in it, still closed.
  expect(first.game.levelRewards).toHaveLength(1);
  first.campaign.pendingChests[0].items = [{ ...TNT }];
  first.game.levelRewards[0].items = [{ ...TNT }];
  first.campaign.powers.find(({ id }) => id === 'tnt').quantity =
    bonusCapacity(first.campaign.town) - free;
  const before = owned(first.campaign);
  const snapshot = first.game.captureHandoff();
  expect(first.campaign.save()).toBe(true);
  townStorage.handoff(snapshot);
  const resume = localProfile.suspendWrites();
  first.game.exitLevel();
  resume();

  // As CloudRoot opens the town in the other window.
  const second = window();
  second.campaign.reloadLocal();
  second.game.restoreHandoff(townStorage.handoff());
  townStorage.handoff(null);
  const after = {
    coins: before.coins + gained.coins,
    tnt: before.tnt + gained.tnt,
    claims: before.claims + 1,
  };
  expect(owned(second.campaign)).toEqual(after);
  expect(second.game.levelRewards[0].items).toEqual([expect.objectContaining(shown)]);

  const mounted = mountComponent(
    clientComponent(VictoryModal, 'src/components/VictoryModal.vue'),
    { rewards: second.game.levelRewards },
    { pinia: second.pinia },
  );
  unmount = mounted.unmount;
  const part = (name) =>
    findNode(mounted.root, ({ props }) => String(props.class).split(' ').includes(name));
  // Its chest is already claimed: the results say what it gave, without another opening.
  expect(part('chest-trigger')).toBeFalsy();
  expect(nodeText(part('result-goals'))).toContain(`+${shown.quantity} `);
  expect(!!part('result-supplies')).toBe(shown === TNT);
  expect(owned(second.campaign)).toEqual(after);

  expect(second.campaign.save()).toBe(true);
  expect(owned(window().campaign)).toEqual(after);
});
