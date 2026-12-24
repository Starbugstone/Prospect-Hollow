import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { LEVEL_COUNT } from '../src/data/campaign';
import {
  CHEST_ECONOMY_VERSION,
  chestCoinCap,
  chestCoinReward,
  chestPurse,
  knownChestTerms,
} from '../src/data/economy';
import { CHEST_TIERS, CHEST_TIER_START_LEVEL } from '../src/data/chestTiers';
import { ERAS } from '../src/data/eras';
import {
  bonusCapacity,
  chestCoinsEarned,
  chestReward,
  chestRewardFits,
  CHEST_DROPS,
  OVERFLOW_COINS,
  pendingChestReward,
} from '../src/data/rewards';
import { townStorage } from '../src/services/townStorage';
import { SAVE_KEY, useCampaignStore } from '../src/stores/campaignStore';

let saves;
beforeEach(() => {
  saves = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => saves.get(key) ?? null,
    setItem: (key, value) => saves.set(key, value),
  });
  setActivePinia(createPinia());
  vi.spyOn(Math, 'random').mockReturnValue(0.8);
});
afterEach(() => {
  townStorage.setWriteGuard(() => true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  [1, 500],
  [6, 500],
  [7, 1000],
  [31, 2250],
  [66, 3500],
  [67, 3750],
  [72, 3750],
  [121, 4000],
  [144, 4000],
])('awards %i-level chests %i coins', (level, coins) => {
  expect(chestCoinReward(level)).toBe(coins);
  expect(chestReward('coins', level).quantity).toBe(coins);
  expect(chestReward('tnt', level).quantity).toBe(1);
  expect(chestReward('builder-hammer', level).quantity).toBe(1);
});
function win(campaign, chooseRewards) {
  campaign.records = Object.fromEntries(
    Array.from({ length: 30 }, (_, i) => [i + 1, { score: 100, stars: 1 }]),
  );
  return campaign.recordVictory({
    id: 31,
    score: 2000,
    target: 1000,
    combo: 1,
    elapsedMs: 1000,
    speedTargetMs: 10000,
    chooseRewards,
  });
}
it.each(['automatic', 'tap', 'skip', 'reload'])(
  'preserves chapter payouts for both score and speed chests through %s',
  (route) => {
    const campaign = useCampaignStore();
    const rewards = win(campaign, route !== 'automatic');
    expect(rewards).toHaveLength(2);
    expect(rewards.every((chest) => chest.levelId === 31 && chest.items[0].quantity === 2250)).toBe(
      true,
    );
    if (route === 'tap') {
      // A later campaign state cannot change an already earned chest.
      campaign.records[31] = { score: 100, stars: 1 };
      for (const chest of rewards) {
        expect(campaign.claimChest(chest.id, 'coins').quantity).toBe(2250);
        expect(campaign.claimChest(chest.id, 'coins')).toBeNull();
      }
    }
    if (route === 'skip') campaign.settlePendingChests();
    setActivePinia(createPinia());
    expect(useCampaignStore().town.coins).toBe(4500);
    expect(useCampaignStore().pendingChests).toEqual([]);
    setActivePinia(createPinia());
    expect(useCampaignStore().town.coins).toBe(4500);
  },
);
it('scales a tapped coin even when the saved fallback was a power', () => {
  Math.random.mockReturnValue(0);
  const campaign = useCampaignStore();
  const rewards = win(campaign, true);
  expect(rewards[0].items[0].kind).toBe('power');
  expect(campaign.claimChest(rewards[0].id, 'coins').quantity).toBe(2250);
});
it.each([undefined, -1, LEVEL_COUNT + 1, '31'])(
  'safely recovers older or invalid chest level metadata (%s)',
  (levelId) => {
    saves.set(
      SAVE_KEY,
      JSON.stringify({
        issuedRun: 1,
        settledRun: 1,
        pendingChests: [
          {
            id: '1-score',
            runId: 1,
            source: 'score',
            levelId,
            items: [{ id: 'coins', quantity: 999999 }],
          },
        ],
      }),
    );
    expect(useCampaignStore().town.coins).toBe(500);
    setActivePinia(createPinia());
    expect(useCampaignStore().town.coins).toBe(500);
  },
);

it('keeps early payouts and caps later windfalls below one new Motor Age building', () => {
  let previous = 0;
  for (let level = 1; level <= 144; level++) {
    const coins = chestCoinReward(level);
    expect(coins).toBeGreaterThanOrEqual(previous);
    expect(coins).toBeLessThanOrEqual(4000);
    if (level <= 18) expect(coins).toBe(chestCoinReward(level, 1));
    previous = coins;
  }
});
it.each(['tap', 'skip', 'reload', 'import'])(
  'honors an old pending late-game chest once through %s without trusting its stored quantity',
  (route) => {
    let campaign = useCampaignStore();
    campaign.issuedRun = campaign.settledRun = 1;
    campaign.pendingChests = [
      {
        id: '1-score',
        runId: 1,
        source: 'score',
        levelId: 144,
        items: [{ id: 'coins', quantity: 999999 }],
      },
    ];
    if (route === 'tap') campaign.claimChest('1-score', 'coins');
    if (route === 'skip') campaign.settlePendingChests();
    if (route === 'reload') {
      campaign.save();
      setActivePinia(createPinia());
      campaign = useCampaignStore();
    }
    if (route === 'import') campaign.importSave(campaign.exportSave());
    expect(campaign.town.coins).toBe(12000);
    expect(campaign.pendingChests).toEqual([]);
    expect(campaign.claimChest('1-score', 'coins')).toBeNull();
    setActivePinia(createPinia());
    expect(useCampaignStore().town.coins).toBe(12000);
  },
);

it.each([
  ['frontier', 4000],
  ['river-rail', 4000],
  ['motor-age', 4000],
  ['broadcast', 4000],
  ['contemporary', 4500],
  ['tomorrow', 5300],
  ['canopy', 6100],
  ['riverlight', 7000],
])('caps %s chests at %i coins', (era, cap) => {
  expect(chestCoinCap(era)).toBe(cap);
  expect(chestCoinReward(LEVEL_COUNT, CHEST_ECONOMY_VERSION, era)).toBe(cap);
});
it('derives every era cap from its prices and never pays less than version 2', () => {
  for (const era of ERAS) {
    const middle = era.evolution.prices?.[1] ?? 0;
    expect(chestCoinCap(era.id)).toBe(Math.max(4000, Math.round(middle / 100) * 50));
    let previous = 0;
    for (let level = 1; level <= LEVEL_COUNT; level++) {
      const coins = chestCoinReward(level, 3, era.id);
      expect(coins).toBeGreaterThanOrEqual(Math.max(previous, chestCoinReward(level, 2)));
      expect(coins).toBeLessThanOrEqual(chestCoinCap(era.id));
      previous = coins;
    }
  }
  // Shallow levels keep their chapter value, and an unknown era falls back to 4,000.
  expect(chestCoinReward(1, 3, 'riverlight')).toBe(500);
  expect(chestCoinReward(LEVEL_COUNT, 3, 'atlantis')).toBe(4000);
  expect(chestCoinReward(LEVEL_COUNT, 3)).toBe(4000);
});
// Just at both targets by default: Crystal chests, which pay what version 3 paid.
function lateWin(campaign, chooseRewards, { score = 1000, elapsedMs = 10000, id = 397 } = {}) {
  // Level 397 opens the last chapter, so no chapter gift joins the chest money.
  campaign.records = Object.fromEntries(
    Array.from({ length: id - 1 }, (_, i) => [i + 1, { score: 100, stars: 1 }]),
  );
  return campaign.recordVictory({
    id,
    score,
    target: 1000,
    combo: 1,
    elapsedMs,
    speedTargetMs: 10000,
    chooseRewards,
  });
}
it('pays the town era cap for late chests and records the terms on the receipt', () => {
  const campaign = useCampaignStore();
  campaign.town.era = 'riverlight';
  const coins = campaign.town.coins;
  const rewards = lateWin(campaign, false);
  expect(rewards.map((chest) => chest.items[0].quantity)).toEqual([7000, 7000]);
  expect(campaign.town.coins).toBe(coins + 14000);
  const receipt = campaign.integrity.actions.findLast((action) => action.kind === 'victory');
  expect(receipt.data.economyVersion).toBe(CHEST_ECONOMY_VERSION);
});
it('keeps a pending chest on the era it was earned in', () => {
  const campaign = useCampaignStore();
  campaign.town.era = 'canopy';
  const coins = campaign.town.coins;
  const [tapped, interrupted] = lateWin(campaign, true);
  expect(tapped).toMatchObject({ economyVersion: CHEST_ECONOMY_VERSION, era: 'canopy' });
  campaign.town.era = 'riverlight';
  expect(campaign.claimChest(tapped.id, 'coins').quantity).toBe(6100);
  expect(campaign.claimChest(tapped.id, 'coins')).toBeNull();
  // A reload claims the unopened chest's saved coin fallback under the same terms.
  expect(interrupted.items[0]).toMatchObject({ kind: 'coins', quantity: 6100 });
  campaign.save();
  setActivePinia(createPinia());
  expect(useCampaignStore().town.coins).toBe(coins + 12200);
  expect(useCampaignStore().pendingChests).toEqual([]);
});
it('keeps an old version 2 chest at its original cap in a later era', () => {
  const campaign = useCampaignStore();
  campaign.town.era = 'riverlight';
  campaign.issuedRun = campaign.settledRun = 1;
  campaign.pendingChests = [
    {
      id: '1-score',
      runId: 1,
      source: 'score',
      levelId: LEVEL_COUNT,
      economyVersion: 2,
      items: [{ id: 'coins', quantity: 999999 }],
    },
  ];
  expect(campaign.claimChest('1-score', 'coins').quantity).toBe(4000);
});
it.each([undefined, 'atlantis'])(
  'rejects an imported version 3 chest without a known era (%s)',
  (era) => {
    const campaign = useCampaignStore();
    campaign.town.era = 'riverlight';
    lateWin(campaign, true);
    const file = JSON.parse(campaign.exportSave());
    expect(file.profile.pendingChests).toHaveLength(2);
    expect(() => campaign.importSave(JSON.stringify(file))).not.toThrow();
    for (const chest of file.profile.pendingChests) chest.era = era;
    expect(() => campaign.importSave(JSON.stringify(file))).toThrow();
  },
);

const RADIANT = { score: 1500, elapsedMs: 3333 };
const CELESTIAL = { score: 2000, elapsedMs: 2000 };
const terms = (tier, extra = {}) => ({
  levelId: LEVEL_COUNT,
  economyVersion: CHEST_ECONOMY_VERSION,
  era: 'riverlight',
  source: 'score',
  ...(tier ? { tier } : {}),
  ...extra,
});

it('pays a Crystal chest exactly what version 3 paid, for every prize, level and era', () => {
  for (const era of ERAS)
    for (let levelId = 1; levelId <= LEVEL_COUNT; levelId += 11)
      for (const { id } of CHEST_DROPS) {
        const crystal = { levelId, economyVersion: 4, era: era.id, tier: 'crystal' };
        expect(pendingChestReward(id, crystal)).toEqual(chestReward(id, levelId, 3, era.id));
        expect(chestPurse(crystal)).toBe(0);
      }
});

it('adds a purse at each tier, pairs only Celestial powers and never adds a hammer', () => {
  expect(CHEST_TIERS.map(({ id }) => chestPurse(terms(id)))).toEqual([0, 1400, 2800]);
  const quantity = (prize, tier) => pendingChestReward(prize, terms(tier)).quantity;
  for (const [tier, powers] of [
    ['crystal', 1],
    ['radiant', 1],
    ['celestial', 2],
  ]) {
    expect(quantity('tnt', tier)).toBe(powers);
    expect(quantity('builder-hammer', tier)).toBe(1);
    expect(quantity('coins', tier)).toBe(7000);
  }
});

it.each([1, 2, 3])('gives a version %i chest no tier reward, whatever it claims', (version) => {
  const old = terms('celestial', { economyVersion: version });
  expect(knownChestTerms(old)).toBe(false);
  const campaign = useCampaignStore();
  campaign.issuedRun = campaign.settledRun = 1;
  campaign.pendingChests = [
    { id: '1-score', runId: 1, ...old, items: [{ id: 'coins', quantity: 1 }] },
  ];
  const { quantity } = chestReward('coins', LEVEL_COUNT, version, 'riverlight');
  expect(campaign.claimChest('1-score', 'coins').quantity).toBe(quantity);
  expect(campaign.town.coins).toBe(quantity);
});

it('knows only the tiers a level can give, and none on completion or older chests', () => {
  for (const { id } of CHEST_TIERS) {
    expect(knownChestTerms(terms(id))).toBe(true);
    expect(knownChestTerms(terms(id, { levelId: CHEST_TIER_START_LEVEL }))).toBe(true);
    expect(knownChestTerms(terms(id, { levelId: CHEST_TIER_START_LEVEL - 1 }))).toBe(
      id === 'crystal',
    );
    expect(knownChestTerms(terms(id, { source: 'completion' }))).toBe(false);
  }
  expect(knownChestTerms(terms(undefined))).toBe(false);
  expect(knownChestTerms(terms('platinum'))).toBe(false);
  expect(knownChestTerms(terms(undefined, { source: 'completion' }))).toBe(true);
  expect(knownChestTerms(terms(undefined, { economyVersion: 3 }))).toBe(true);
});

it.each([
  ['crystal', {}, 0],
  ['radiant', RADIANT, 0.2],
  ['celestial', CELESTIAL, 0.4],
])('settles two %s chests the same through every route', (tier, run, purse) => {
  // Level 397 pays the 7,000-coin Riverlight cap; Math.random picks the coin prize.
  for (const route of ['automatic', 'tap', 'skip', 'reload', 'import']) {
    saves.clear();
    setActivePinia(createPinia());
    let campaign = useCampaignStore();
    campaign.town.era = 'riverlight';
    const coins = campaign.town.coins;
    const chests = lateWin(campaign, route !== 'automatic', run);
    expect(chests.map((chest) => chest.tier)).toEqual([tier, tier]);
    if (route === 'tap') {
      for (const chest of chests) {
        const granted = campaign.claimChest(chest.id, 'coins');
        expect(granted.quantity).toBe(7000);
        expect(chestCoinsEarned([{ items: [granted] }])).toBe(7000 * (1 + purse));
        expect(campaign.claimChest(chest.id, 'coins')).toBeNull();
      }
    }
    if (route === 'skip') campaign.settlePendingChests();
    if (route === 'import') campaign.importSave(campaign.exportSave());
    setActivePinia(createPinia());
    campaign = useCampaignStore();
    expect(campaign.town.coins, route).toBe(coins + 2 * 7000 * (1 + purse));
    expect(campaign.pendingChests).toEqual([]);
    const receipt = campaign.integrity.actions.find((action) => action.kind === 'victory');
    expect(receipt.data.chests.map((chest) => chest.tier)).toEqual([tier, tier]);
  }
});

it('never changes the hammer pity counter or the stars with a tier', () => {
  const outcome = (run) => {
    saves.clear();
    setActivePinia(createPinia());
    const campaign = useCampaignStore();
    campaign.chestsWithoutBuilderHammer = 9;
    lateWin(campaign, false, run);
    return [campaign.builderHammers, campaign.chestsWithoutBuilderHammer];
  };
  expect(outcome(CELESTIAL)).toEqual(outcome({}));
  expect(outcome(CELESTIAL)).toEqual([1, 1]);
});

it('stores what fits of a Celestial pair and exchanges the rest', () => {
  Math.random.mockReturnValue(0); // Clear Row
  for (const [room, stored, exchanged] of [
    [2, 2, 0],
    [1, 1, 1],
    [0, 0, 2],
  ]) {
    saves.clear();
    setActivePinia(createPinia());
    const campaign = useCampaignStore();
    campaign.town.era = 'riverlight';
    const [chest] = lateWin(campaign, true, CELESTIAL);
    const slot = campaign.powers.find((power) => power.id === 'clear-row');
    const capacity = bonusCapacity(campaign.town);
    slot.quantity = capacity - room;
    const coins = campaign.town.coins;
    const granted = campaign.claimChest(chest.id, 'clear-row');
    expect(slot.quantity).toBe(capacity - room + stored);
    expect(campaign.town.coins).toBe(coins + 2800 + exchanged * OVERFLOW_COINS);
    expect(chestCoinsEarned([{ items: [granted] }])).toBe(2800 + exchanged * OVERFLOW_COINS);
  }
});

it('reserves room for both copies when two Celestial chests await opening', () => {
  Math.random.mockReturnValue(0);
  const campaign = useCampaignStore();
  campaign.town.era = 'riverlight';
  const capacity = bonusCapacity(campaign.town);
  expect(capacity).toBe(3);
  campaign.powers.find((power) => power.id === 'clear-row').quantity = 1;
  // The first pair fills the last two places, so the second chest rolls another power.
  const [first, second] = lateWin(campaign, true, CELESTIAL);
  expect(first.items[0]).toMatchObject({ id: 'clear-row', quantity: 2 });
  expect(second.items[0].id).not.toBe('clear-row');
  expect(chestRewardFits(campaign, { id: 'clear-row', kind: 'power' })).toBe(false);
  campaign.settlePendingChests();
  for (const { quantity } of campaign.powers) expect(quantity).toBeLessThanOrEqual(capacity);
});

it('rejects an imported chest whose tier its version, level or kind cannot have', () => {
  const campaign = useCampaignStore();
  campaign.town.era = 'riverlight';
  lateWin(campaign, true, CELESTIAL);
  const file = campaign.exportSave();
  expect(() => campaign.importSave(file)).not.toThrow();
  for (const change of [
    { tier: 'platinum' },
    { tier: undefined },
    { economyVersion: 3 },
    { economyVersion: 5 },
    { levelId: 5 },
    { source: 'completion' },
  ]) {
    const edited = JSON.parse(file);
    Object.assign(edited.profile.pendingChests[0], change);
    expect(() => campaign.importSave(JSON.stringify(edited))).toThrow();
  }
});

it('pays a waiting Celestial chest once when the town is open in two tabs', () => {
  const tab = (writer) => {
    townStorage.setWriteGuard(() => writer);
    setActivePinia(createPinia());
    return useCampaignStore();
  };
  const first = tab(true);
  first.town.era = 'riverlight';
  const coins = first.town.coins;
  const chests = lateWin(first, true, CELESTIAL);
  // Another tab without the writer lock sees the chests but cannot store a claim.
  const second = tab(false);
  second.settlePendingChests();
  expect(second.save()).toBe(false);
  expect(JSON.parse(saves.get(SAVE_KEY)).pendingChests).toHaveLength(2);
  townStorage.setWriteGuard(() => true);
  for (const { id } of chests) expect(first.claimChest(id, 'coins').tierCoins).toBe(2800);
  const paid = coins + 2 * (7000 + 2800);
  expect(first.town.coins).toBe(paid);
  // Taking the town over reloads it, so the claim it showed itself is not added again.
  second.reloadLocal();
  expect(second.town.coins).toBe(paid);
  second.settlePendingChests();
  second.save();
  const reopened = tab(true);
  expect(reopened.town.coins).toBe(paid);
  expect(
    reopened.integrity.actions
      .filter(({ kind }) => kind === 'chest-claim')
      .map((a) => a.data.source),
  ).toEqual(['score', 'speed']);
});
