import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, toRaw } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { readFileSync } from 'node:fs';
import {
  QUARTERMASTER,
  HONOURS_VERSION,
  createHonours,
  creditRun,
  levelElements,
  normalizeHonours,
  pendingAnnouncements,
} from '../src/data/honours';
import { levelHonourElements } from '../src/data/honourLevels';
import { BANDIT_EVENT } from '../src/data/town';
import { SAVE_SCHEMA_VERSION } from '../src/data/saveFormat';
import { POWERS } from '../src/data/campaign';
import * as rewards from '../src/data/rewards';
import { GEM_TYPES, createGem } from '../src/game/engine/GemFactory';
import { HintEngine } from '../src/game/engine/HintEngine';
import { levelConfig } from '../src/game/engine/LevelGenerator';
import { createLocalIntegrityPlugin } from '../src/services/localIntegrity';
import { localProfile } from '../src/services/localProfile';
import { createSyncService } from '../src/services/syncService';
import { townStorage } from '../src/services/townStorage';
import { SAVE_KEY, freshProfile, useCampaignStore } from '../src/stores/campaignStore';
import { useGameStore } from '../src/stores/gameStore';
import { eraGate } from '../src/game/town/TownEras';
import { completedEraTown } from './helpers/eraTown';

const { backups, outbox } = vi.hoisted(() => ({ backups: new Map(), outbox: new Map() }));
vi.mock('../src/services/recoveryStore', () => ({
  recoveryStore: {
    putUpload: vi.fn(async (value) => outbox.set(value.id, structuredClone(value))),
    getUpload: vi.fn(async (id, owner, townId) => {
      const value = outbox.get(id);
      return value?.owner === owner && value?.townId === townId ? structuredClone(value) : null;
    }),
    removeUpload: vi.fn(async (id) => outbox.delete(id)),
    put: vi.fn(async (value) => backups.set(value.id, structuredClone(value))),
    get: vi.fn(async (id, owner, townId) => {
      const value = backups.get(id);
      return value?.owner === owner && value?.townId === townId ? structuredClone(value) : null;
    }),
  },
}));

let values, pinia, games;
beforeEach(() => {
  values = new Map();
  backups.clear();
  outbox.clear();
  games = [];
  vi.stubGlobal('localStorage', {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  });
  pinia = createPinia();
  setActivePinia(pinia);
});
afterEach(() => {
  for (const game of games) game.cancelHint(true);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// A stored profile, opened by an ordinary store or the production mutation guard.
function open(profile = freshProfile(), { guarded = false } = {}) {
  values.set(SAVE_KEY, JSON.stringify(profile));
  pinia = createPinia();
  if (guarded) {
    pinia.use(createLocalIntegrityPlugin());
    createApp({}).use(pinia);
  }
  setActivePinia(pinia);
  return useCampaignStore(pinia);
}
const gameStore = () => {
  const game = useGameStore(pinia);
  games.push(game);
  game.bootstrap();
  return game;
};
const counts = () => toRaw(useCampaignStore(pinia).honours.counts);
const stored = () => JSON.parse(values.get(SAVE_KEY)).honours;
const tnt = (campaign) => campaign.powers.find((power) => power.id === 'tnt').quantity;
const victory = (campaign, { id = 1, ...options } = {}) =>
  campaign.recordVictory({
    id,
    runId: campaign.beginRun('normal', id),
    score: 100,
    target: 6000,
    combo: 1,
    ...options,
  });
// Gems in committed resolutions: ordinary moves, or only the free rescue sweep.
function committedGems(spy, { recovery = false } = {}) {
  const gems = {};
  for (const [resolution] of spy.mock.calls) {
    if (!!resolution.recovery !== recovery) continue;
    for (const step of resolution.steps)
      for (const jewel of step.collectedJewels ?? [])
        if (GEM_TYPES.includes(jewel.type)) gems[jewel.type] = (gems[jewel.type] ?? 0) + 1;
  }
  return gems;
}
const total = (gems) => Object.values(gems).reduce((sum, count) => sum + count, 0);
async function swap(game) {
  const hint = new HintEngine().findBestMove(
    game.board,
    game.tiles,
    game.boardCols,
    game.boardRows,
  );
  expect(await game.resolveSwap(hint.swap.aIndex, hint.swap.bIndex)).toBe(true);
}
// The same gems rearranged so the first row opens with a three-gem match.
function boardWithMatch(board) {
  const next = [...board];
  const type = next[3].type;
  for (const target of [0, 1, 2]) {
    if (next[target].type === type) continue;
    const source = next.findIndex((gem, index) => index > 2 && gem?.type === type);
    [next[target], next[source]] = [next[source], next[target]];
  }
  return next;
}
function protectedRaid(campaign, overrides = {}) {
  campaign.town.completedRuns = 10;
  campaign.town.events[BANDIT_EVENT] = {
    id: 1,
    atRun: 10,
    gangSize: 10,
    sheriffLevel: 3,
    bankLevel: 3,
    targets: ['mine'],
    outcome: 'protected',
    loss: 0,
    seen: false,
    ...overrides,
  };
}

describe('The run tally', () => {
  it('counts committed swaps, powers and post-shuffle matches, never the rescue sweep', async () => {
    const game = gameStore();
    // A fixed seed: on about 2% of random boards boardWithMatch can't make its match.
    expect(game.startLevel(1, undefined, { seed: 1 })).toBe(true);
    const committed = vi.spyOn(game, 'commitResolution');
    await swap(game);
    const afterSwap = total(game.honourTally.gems);
    expect(afterSwap).toBeGreaterThan(0);
    expect(game.honourTally.gems).toEqual(committedGems(committed));

    expect(await game.activateOneTimeBonus('tnt')).toBe(true);
    const afterPower = total(game.honourTally.gems);
    expect(afterPower).toBeGreaterThan(afterSwap);

    expect(await game.shuffleBoard({ recoveryBoard: boardWithMatch(game.board) })).toBe(true);
    expect(total(game.honourTally.gems)).toBeGreaterThan(afterPower);
    expect(game.honourTally.gems).toEqual(committedGems(committed));

    // The free rescue sweep clears the whole board; none of it is counted.
    expect(await game._activatePower('recovery_sweep', 0)).toBe(true);
    expect(total(committedGems(committed, { recovery: true }))).toBeGreaterThan(0);
    expect(game.honourTally.gems).toEqual(committedGems(committed));
    expect(game.collectedJewels).toBeGreaterThan(total(game.honourTally.gems));
    if (!game.levelCleared) {
      game.remainingLayers = 0;
      game.completeLevel();
    }
    expect(game.levelCleared).toBe(true);
    expect(counts().gems).toEqual(committedGems(committed));
  }, 20000);

  it('records real fusion keys from committed steps and skips recovery resolutions', () => {
    const game = gameStore();
    game.startLevel(1);
    const resolution = (recovery) => ({
      board: game.board,
      steps: [{ collectedJewels: [], bonusFusion: { key: 'bomb+cross' } }],
      layersCleared: 0,
      recovery,
    });
    game.commitResolution(resolution(true));
    expect(game.honourTally.fusions).toEqual({});
    game.commitResolution(resolution(false));
    game.commitResolution(resolution(false));
    expect(game.honourTally.fusions).toEqual({ 'bomb+cross': 2 });
  });

  it('credits committed continuous collection but nothing for an unfinished normal puzzle', async () => {
    const profile = freshProfile();
    profile.records[1] = { score: 10, stars: 1 };
    profile.town.buildings.museum = 1;
    const campaign = open(profile);
    const game = gameStore();
    expect(game.startLevel(1, 'continuous')).toBe(true);
    await swap(game);
    expect(game.collectedJewels).toBeGreaterThan(0);
    expect(total(game.honourTally.gems)).toBeGreaterThan(0);
    const continuousCounts = JSON.parse(JSON.stringify(campaign.honours.counts));
    expect(continuousCounts.gems).toEqual(game.honourTally.gems);
    game.remainingLayers = 0;
    game.completeLevel();
    game.exitLevel();

    expect(game.startLevel(1)).toBe(true);
    await swap(game);
    expect(total(game.honourTally.gems)).toBeGreaterThan(0);
    game.exitLevel();
    expect(game.honourTally).toEqual({ gems: {}, fusions: {} });
    expect(game.startLevel(1)).toBe(true);
    game.remainingLayers = 0;
    game.completeLevel();
    expect(game.levelCleared).toBe(true);
    expect(campaign.honours.counts).toEqual(continuousCounts);
  });

  it('does not bank a continuous score or collection when leaving before animation commits', () => {
    const profile = freshProfile();
    profile.records[1] = { score: 1, stars: 1 };
    profile.town.buildings.museum = 1;
    const campaign = open(profile);
    const game = gameStore();
    game.startLevel(1, 'continuous');
    game.animationInProgress = true;
    game._applyScoring([
      { cleared: Array(300).fill(0), collectedJewels: Array(300).fill({ type: 'ruby' }) },
    ]);
    game.exitLevel();
    expect(campaign.honours.counts).toEqual(createHonours().counts);
    expect(campaign.continuousRecords).toEqual({});
  });
});

describe('The town handoff', () => {
  function transfer(game, edit = (snapshot) => snapshot) {
    const snapshot = edit(game.captureHandoff());
    expect(useCampaignStore(pinia).save()).toBe(true);
    townStorage.handoff(snapshot);
    const resume = localProfile.suspendWrites();
    game.exitLevel();
    resume();
    pinia = createPinia();
    setActivePinia(pinia);
    useCampaignStore(pinia);
    const next = gameStore();
    next.restoreHandoff(townStorage.handoff());
    townStorage.handoff(null);
    next.awaitingBoard = false; // As once its renderer has shown the board.
    return next;
  }

  it('carries the tally to the new window and credits it once at victory', async () => {
    const game = gameStore();
    game.startLevel(1);
    await swap(game);
    const tally = JSON.parse(JSON.stringify(game.honourTally));
    expect(total(tally.gems)).toBeGreaterThan(0);
    const next = transfer(game);
    expect(next.honourTally).toEqual(tally);
    next.remainingLayers = 0;
    next.completeLevel();
    expect(counts().gems).toEqual(tally.gems);
    next.completeLevel();
    expect(counts().gems).toEqual(tally.gems);
  });

  it('restores an older snapshot without a tally as an empty one', async () => {
    const game = gameStore();
    game.startLevel(1);
    await swap(game);
    const next = transfer(game, (snapshot) => {
      delete snapshot.state.honourTally;
      return snapshot;
    });
    expect(next.sessionActive).toBe(true);
    expect(next.honourTally).toEqual({ gems: {}, fusions: {} });
    const damaged = transfer(next, (snapshot) => {
      snapshot.state.honourTally = {
        gems: { ruby: -4, topaz: 2 },
        fusions: { constructor: 7, 'bomb+cross': 1 },
      };
      return snapshot;
    });
    expect(damaged.honourTally).toEqual({ gems: { topaz: 2 }, fusions: { 'bomb+cross': 1 } });
  });

  it('preserves the continuous claim across handoff without recrediting the first window’s gems', async () => {
    const profile = freshProfile();
    profile.records[1] = { score: 1, stars: 1 };
    profile.town.buildings.museum = 1;
    open(profile);
    const game = gameStore();
    game.startLevel(1, 'continuous');
    await swap(game);
    const first = JSON.parse(JSON.stringify(counts()));
    const next = transfer(game);
    next.syncContinuous();
    expect(counts()).toEqual(first);
    next.inputPaused = false;
    await swap(next);
    expect(counts().gems).toEqual(next.honourTally.gems);
    expect(counts().continuousGems).toBe(total(next.honourTally.gems));
  });
});

describe('Crediting a victory', () => {
  const tally = { gems: { ruby: 5 }, fusions: { 'bomb+cross': 1 }, mine: { relics: 2 } };

  it('credits a settled normal victory exactly once and claims it in the receipt', () => {
    const campaign = useCampaignStore();
    const runId = campaign.beginRun('normal', 1);
    const finish = () =>
      campaign.recordVictory({ id: 1, runId, score: 100, target: 6000, combo: 1, tally });
    expect(finish()).not.toEqual([]);
    expect(finish()).toEqual([]);
    expect(counts()).toEqual({
      ...createHonours().counts,
      gems: { ruby: 5 },
      fusions: { 'bomb+cross': 1 },
      mine: { relics: 2 },
    });
    // The server credits its own counters from this claim; mine elements it derives
    // from the level itself, so they are not claimed.
    const receipt = campaign.integrity.actions.at(-1);
    expect(receipt.kind).toBe('victory');
    expect(receipt.data.honours).toEqual({ gems: { ruby: 5 }, fusions: { 'bomb+cross': 1 } });
    expect(stored().counts.gems.ruby).toBe(5);
    expect(campaign.honours.earned['fusion-bronze']).toBeTruthy();

    const stale = campaign.beginRun('normal', 1);
    campaign.beginRun('normal', 1);
    expect(
      campaign.recordVictory({ id: 1, runId: stale, score: 1, target: 1, combo: 1, tally }),
    ).toEqual([]);
    expect(counts().gems.ruby).toBe(5);
  });

  it('never credits a continuous run', () => {
    const profile = freshProfile();
    profile.records[1] = { score: 10, stars: 1 };
    profile.town.buildings.museum = 1;
    const campaign = open(profile);
    const runId = campaign.beginRun('continuous', 1);
    campaign.recordVictory({ id: 1, runId, score: 100, target: 6000, combo: 1, tally });
    expect(counts()).toEqual(createHonours().counts);
  });

  it('credits continuous deltas after the coin allowance, persists receipts and never credits them as victories', () => {
    const profile = freshProfile();
    profile.records[1] = { score: 10, stars: 1 };
    profile.town.buildings.museum = 1;
    profile.town.buildings.moonstoneWorkshop = 3;
    const campaign = open(profile, { guarded: true });
    const runId = campaign.beginRun('continuous', 1);
    const visit = (ruby, score = 25000) =>
      campaign.recordContinuous({
        id: 1,
        runId,
        jewels: ruby,
        score,
        tally: { gems: { ruby }, fusions: { 'bomb+cross': 1 }, mine: {} },
      });
    expect(visit(600)).toBe(true);
    expect(visit(600)).toBe(true);
    expect(visit(2600, 100000)).toBe(true);
    expect(campaign.continuousRun.moonstoneJewels).toBe(2600);
    expect(campaign.continuousRecords[1].moonstoneGems).toBe(900);
    expect(campaign.town.moonstoneProduction.stored).toBe(3);
    expect(counts().gems).toEqual({ ruby: 2600 });
    expect(counts().continuousGems).toBe(2600);
    expect(counts().fusions).toEqual({ 'bomb+cross': 1 });
    expect(stored().earned['gem-ruby-bronze'].version).toBe(2);
    expect(stored().earned['endless-seam-bronze']).toBeTruthy();
    expect(campaign.integrity.actions.filter((a) => a.kind === 'continuous')).toHaveLength(2);
    expect(campaign.integrity.actions.at(-1).data).toMatchObject({
      jewels: 2600,
      honours: { version: 1, gems: { ruby: 2600 } },
    });
    expect(campaign.town.completedRuns).toBe(0);
    expect(campaign.records).toEqual(profile.records);
    expect(
      campaign.recordVictory({ id: 1, runId, score: 1e8, target: 1, combo: 10, tally }),
    ).toEqual([]);
    expect(counts().gems.ruby).toBe(2600);
    const normalId = campaign.beginRun('normal', 1);
    campaign.recordVictory({ id: 1, runId: normalId, score: 1, target: 6000, combo: 1, tally });
    expect(counts().gems.ruby).toBe(2605);
    expect(counts().continuousGems).toBe(2600);
  });

  it('rolls back a failed continuous save with its cumulative claim and retries collection once', () => {
    const profile = freshProfile();
    profile.records[1] = { score: 1, stars: 1 };
    profile.town.buildings.museum = 1;
    profile.town.buildings.moonstoneWorkshop = 3;
    const campaign = open(profile);
    const runId = campaign.beginRun('continuous', 1);
    const request = {
      id: 1,
      runId,
      jewels: 900,
      score: 25000,
      tally: { gems: { ruby: 900 }, fusions: {}, mine: {} },
    };
    const original = JSON.parse(JSON.stringify(campaign.honours));
    const save = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw Error('full');
    });
    expect(campaign.recordContinuous(request)).toBe(false);
    expect(campaign.honours).toEqual(original);
    expect(campaign.continuousRun.honours).toBeUndefined();
    expect(campaign.continuousRun.moonstoneJewels).toBeUndefined();
    expect(campaign.town.moonstoneProduction.stored).toBe(0);
    save.mockRestore();
    expect(campaign.recordContinuous(request)).toBe(true);
    expect(campaign.honours.counts.continuousGems).toBe(900);
    expect(campaign.honours.counts.gems.ruby).toBe(900);
    expect(campaign.town.moonstoneProduction.stored).toBe(3);
    expect(campaign.continuousRecords[1].moonstoneGems).toBe(900);
  });

  it('credits mine elements from the completed level configuration, replays included', () => {
    const profile = freshProfile();
    for (let id = 1; id < 249; id++) profile.records[id] = { score: 1, stars: 1 };
    const campaign = open(profile);
    const game = gameStore();
    const complete = () => {
      expect(game.startLevel(249)).toBe(true);
      game.board = game.board.map((gem) => (gem?.type === 'relic' ? createGem('ruby') : gem));
      game.oreOrders = game.oreOrders.map((order) => ({ ...order, progress: order.target }));
      game.remainingLayers = 0;
      game.completeLevel();
      expect(game.levelCleared).toBe(true);
      game.exitLevel();
    };
    complete();
    expect(levelElements(levelConfig(249))).toEqual({ relics: 2, lanterns: 3 });
    expect(counts().mine).toEqual(levelHonourElements(249));
    campaign.town.buildings.museum = 1;
    complete();
    expect(counts().mine).toEqual({ relics: 4, lanterns: 6 });
  });

  it('completes and credits a puzzle after more than 100 moves and the speed target', async () => {
    const campaign = useCampaignStore();
    const game = gameStore();
    game.startLevel(1);
    game.moves = 100;
    game.playClock.elapsed = game.speedTargetMs + 60000;
    game.playClock.started = true;
    await swap(game);
    expect(game.moves).toBe(101);
    expect(game.sessionActive).toBe(true);
    const gems = { ...game.honourTally.gems };
    game.remainingLayers = 0;
    game.completeLevel();
    expect(game.levelCleared).toBe(true);
    expect(campaign.nextLevel).toBe(2);
    expect(counts().gems).toEqual(gems);
  });
});

describe('Evaluation at save', () => {
  it('keeps no new honour when the save fails or the profile is read-only', () => {
    const campaign = useCampaignStore();
    expect(campaign.save()).toBe(true);
    const write = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Quota exceeded');
    });
    victory(campaign, { tally: { gems: {}, fusions: { 'bomb+cross': 1 } } });
    expect(campaign.records[1]).toBeTruthy();
    expect(campaign.saveWarning).toBeTruthy();
    expect(campaign.honours.earned['fusion-bronze']).toBeUndefined();
    write.mockRestore();
    expect(campaign.save()).toBe(true);
    expect(campaign.honours.earned['fusion-bronze'].at).toBeGreaterThan(0);
    expect(stored().earned['fusion-bronze']).toBeTruthy();

    const profile = { ...freshProfile(), schemaVersion: SAVE_SCHEMA_VERSION + 1 };
    profile.records[1] = { score: 1, stars: 3 };
    profile.honours = { ...createHonours(), backfilled: 1 };
    const readOnly = open(profile);
    expect(readOnly.readOnly).toBe(true);
    expect(readOnly.save()).toBe(false);
    expect(readOnly.honours.earned).toEqual({});
  });

  it('awards Master Quartermaster once five powers are held at 26 at the same time', () => {
    const supplied = ({ armory = 3, garage = 3, quantity = QUARTERMASTER.quantity } = {}) => {
      const profile = freshProfile();
      profile.town.era = 'motor-age';
      Object.assign(profile.town.buildings, { armory, garage, blacksmith: 1 });
      profile.town.forge = { progress: 0, charge: 1 };
      profile.powers = POWERS.map((power) => ({
        id: power.id,
        quantity: power.id === 'tnt' ? quantity - 1 : quantity,
      }));
      return open(profile);
    };
    // Smaller storage cannot hold 26 of a power, so it never qualifies.
    const partial = supplied({
      garage: 2,
      quantity: rewards.bonusCapacity({ buildings: { armory: 3, garage: 2 } }),
    });
    expect(partial.collectForgeTNT()).toBe(true);
    expect(partial.powers.every((power) => power.quantity === partial.bonusLimit)).toBe(true);
    expect(partial.honours.earned['quartermaster-gold']).toBeUndefined();

    const maximum = supplied();
    expect(maximum.bonusLimit).toBeGreaterThanOrEqual(QUARTERMASTER.quantity);
    expect(maximum.honours.earned['quartermaster-gold']).toBeUndefined();
    expect(maximum.collectForgeTNT()).toBe(true);
    expect(maximum.honours.earned['quartermaster-gold'].at).toBeGreaterThan(0);
    expect(maximum.consumePowerItem('tnt')).toBe(true);
    expect(maximum.honours.earned['quartermaster-gold']).toBeTruthy();
  });
});

describe('The forge', () => {
  const forge = (edit = () => {}) => {
    const profile = freshProfile();
    profile.town.buildings.blacksmith = 1;
    profile.town.forge = { progress: 0, charge: 1 };
    edit(profile);
    return open(profile);
  };

  it('counts each successful collection once', () => {
    const campaign = forge((profile) => {
      profile.honours.counts.forge = 4;
    });
    expect(campaign.collectForgeTNT()).toBe(true);
    expect(campaign.collectForgeTNT()).toBe(false);
    expect(counts().forge).toBe(5);
    expect(campaign.honours.earned['forge-bronze']).toBeTruthy();
    expect(stored().counts.forge).toBe(5);
  });

  it('counts no blocked or failed collection', () => {
    const full = forge((profile) => {
      profile.powers.find((power) => power.id === 'tnt').quantity = rewards.bonusCapacity(
        profile.town,
      );
    });
    expect(full.collectForgeTNT()).toBe(false);
    expect(counts().forge).toBe(0);
    const cooling = forge((profile) => {
      profile.town.lastCollections.blacksmith = Date.now();
    });
    expect(cooling.collectForgeTNT()).toBe(false);
    // The saved collection time proves the earlier collection; the blocked one adds none.
    expect(counts().forge).toBe(1);
    const mining = forge();
    mining.beginRun('normal', 1);
    expect(mining.collectForgeTNT()).toBe(false);
    expect(counts().forge).toBe(0);
    const failing = forge();
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new Error('Quota exceeded');
    });
    expect(failing.collectForgeTNT()).toBe(false);
    expect(counts().forge).toBe(0);
    expect(failing.honours.earned).toEqual({});
  });

  it('ignores TNT from chests and the shop', () => {
    vi.spyOn(rewards, 'rollChestReward').mockReturnValue(rewards.chestReward('tnt'));
    const campaign = forge((profile) => {
      profile.town.coins = 1000;
      profile.town.buildings.shop = 1;
      profile.shopVisit = 1;
      profile.shopStock = [{ id: 'tnt', sold: false }];
    });
    expect(campaign.buyShopItem('tnt', 1)).toBe(true);
    const [chest] = victory(campaign, { chooseRewards: true });
    expect(campaign.claimChest(chest.id, 'tnt').id).toBe('tnt');
    expect(tnt(campaign)).toBe(2);
    expect(counts().forge).toBe(0);
    expect(campaign.honours.earned['forge-bronze']).toBeUndefined();
  });
});

describe('Town Guardian', () => {
  it('counts every fully protected incident, in any era, and announces its ranks', () => {
    const campaign = useCampaignStore();
    for (let id = 1; id <= 5; id++) {
      protectedRaid(campaign, { id });
      expect(campaign.markRaidSeen(id)).toBe(true);
    }
    expect(counts().guardian).toBe(5);
    expect(campaign.honours.earned['guardian-bronze'].at).toBeGreaterThan(0);
    expect(stored().counts.guardian).toBe(5);
    expect(pendingAnnouncements(campaign.honours).map((entry) => entry.id)).toEqual([
      'guardian-bronze',
    ]);

    campaign.town.era = 'industrial';
    protectedRaid(campaign, { id: 6, kind: 'workshop-fire', fireStationLevel: 3 });
    expect(campaign.markRaidSeen(6)).toBe(true);
    expect(campaign.markRaidSeen(6)).toBe(false);
    expect(counts().guardian).toBe(6);
  });

  it('counts nothing for a harmless raid on a poor town or an incident with losses', () => {
    const campaign = useCampaignStore();
    protectedRaid(campaign, { outcome: 'harmless', sheriffLevel: 0, bankLevel: 0 });
    expect(campaign.markRaidSeen(1)).toBe(true);
    protectedRaid(campaign, { id: 2, outcome: 'stolen', loss: 20, sheriffLevel: 0 });
    expect(campaign.markRaidSeen(2)).toBe(true);
    expect(counts().guardian).toBe(0);
    expect(campaign.honours.earned).toEqual({});
  });
});

describe('Through the Ages', () => {
  it('reaches its gold rank when the town completes the Riverlight Age', () => {
    const profile = freshProfile();
    profile.town = completedEraTown(profile.town, 'broadcast');
    let campaign = open(profile, { guarded: true });
    expect(campaign.save()).toBe(true);
    expect(Object.keys(campaign.honours.earned)).toEqual(['ages-bronze', 'ages-silver']);
    const later = JSON.parse(JSON.stringify(campaign.profile()));
    later.town = completedEraTown(later.town, 'riverlight');
    campaign = open(later, { guarded: true });
    // Skysail follows Riverlight, so a finished Riverlight town is ready to move on.
    expect(eraGate(campaign.town).available).toBe(true);
    expect(campaign.save()).toBe(true);
    expect(campaign.honours.earned['ages-gold']).toBeTruthy();
  }, 20000);
});

describe('Backfilling older saves', () => {
  it('earns what the saved state proves with an unknown date, once, without inferring counts', () => {
    const legacy = freshProfile();
    delete legacy.honours;
    for (let id = 1; id <= 25; id++) legacy.records[id] = { score: 1, stars: 3 };
    legacy.town.completedRuns = 10;
    legacy.town.events[BANDIT_EVENT] = {
      id: 1,
      atRun: 10,
      gangSize: 10,
      sheriffLevel: 3,
      targets: ['mine'],
      outcome: 'protected',
      loss: 0,
      seen: true,
    };
    const campaign = open(legacy);
    const before = values.get(SAVE_KEY);
    const backfilled = JSON.parse(JSON.stringify(campaign.honours));
    expect(Object.keys(backfilled.earned)).toEqual(['stars-bronze']);
    expect(backfilled.earned['stars-bronze']).toMatchObject({ at: null, backfilled: true });
    // Only what the save proves: the seen, fully protected incident counts once.
    expect(backfilled.counts).toEqual({ ...createHonours().counts, guardian: 1 });
    expect(backfilled.backfilled).toBeGreaterThan(0);
    expect(values.get(SAVE_KEY)).toBe(before);
    campaign.reloadLocal();
    expect(campaign.honours).toEqual(backfilled);

    expect(campaign.save()).toBe(true);
    expect(stored()).toEqual(backfilled);
    campaign.reloadLocal();
    expect(campaign.honours).toEqual(backfilled);
  });

  it('does not backfill again once the current version has run', () => {
    const profile = freshProfile();
    for (let id = 1; id <= 25; id++) profile.records[id] = { score: 1, stars: 3 };
    profile.honours.backfilled = HONOURS_VERSION;
    const campaign = open(profile);
    expect(campaign.honours.earned).toEqual({});
    expect(campaign.save()).toBe(true);
    expect(campaign.honours.earned['stars-bronze'].at).toBeGreaterThan(0);
  });

  // Saves exported from the main branch, before honours existed.
  const mainSave = (name) =>
    JSON.parse(readFileSync(new URL(`./fixtures/main-beta-save-${name}.json`, import.meta.url)))
      .profile;

  it('backfills a main-branch save with what its records and town prove', () => {
    const campaign = open(mainSave('contemporary'));
    expect(Object.keys(campaign.honours.earned)).toEqual([
      'stars-bronze',
      'stars-silver',
      'stars-gold',
      'ages-bronze',
      'ages-silver',
    ]);
    expect(Object.values(campaign.honours.earned).every((entry) => entry.at === null)).toBe(true);
    expect(campaign.honours.counts).toEqual(createHonours().counts);
    const industrial = open(mainSave('industrial'));
    expect(Object.keys(industrial.honours.earned)).toEqual(['ages-bronze']);
  });
});

describe('Replacing a town copy', () => {
  const earned = (honours) => Object.keys(honours.earned).sort();

  it('keeps honours when a backup of the same town is imported, but not another town’s', () => {
    const campaign = useCampaignStore();
    victory(campaign, { tally: { gems: { ruby: 100 }, fusions: { 'bomb+cross': 1 } } });
    const backup = campaign.exportSave();
    victory(campaign, { id: 2, tally: { gems: { ruby: 450 }, fusions: {} } });
    campaign.markHonoursSeen();
    const live = JSON.parse(JSON.stringify(campaign.honours));
    expect(earned(live)).toEqual(['fusion-bronze', 'gem-ruby-bronze']);

    campaign.importSave(backup);
    expect(campaign.records[2]).toBeUndefined();
    expect(campaign.honours.counts.gems.ruby).toBe(550);
    expect(earned(campaign.honours)).toEqual(earned(live));
    expect(campaign.honours.earned['fusion-bronze'].seen).toBe(true);
    expect(stored().counts.gems.ruby).toBe(550);

    const other = JSON.parse(backup);
    other.town = { id: crypto.randomUUID(), name: 'Elsewhere' };
    campaign.importSave(JSON.stringify(other));
    expect(campaign.honours.counts.gems.ruby).toBe(100);
    expect(earned(campaign.honours)).toEqual(['fusion-bronze']);

    expect(campaign.resetProgress()).toBe(true);
    expect(campaign.honours).toEqual(createHonours());
  });

  describe('through cloud sync', () => {
    let owner, api, sync;
    const honours = (id, at, ruby) =>
      creditRun(normalizeHonours({ earned: { [id]: { at } } }), { gems: { ruby } });
    const profile = (extra = {}) => ({
      schemaVersion: 2,
      records: {},
      continuousRecords: {},
      powers: [],
      town: { era: 'frontier', buildings: {}, coins: 1 },
      ...extra,
    });
    const remote = (revision, data) => ({
      townId: townStorage.active().meta.id,
      name: 'Dustwater',
      revision,
      profile: data,
      updatedAt: 100,
      publicId: 'public-id',
      isPublic: false,
    });
    beforeEach(() => {
      townStorage.save(profile({ honours: honours('stars-bronze', 5, 10) }));
      owner = { id: 'owner-a' };
      townStorage.account(owner);
      townStorage.attach(
        remote(1, townStorage.active().profile),
        owner.id,
        townStorage.active().meta.sequence,
      );
      api = vi.fn();
      sync = createSyncService({ storage: townStorage, request: api, account: () => owner });
    });

    it('keeps local honours when a newer cloud copy is downloaded, then uploads them', async () => {
      api.mockResolvedValue(remote(2, profile({ honours: honours('mine-lanterns-bronze', 7, 4) })));
      await sync.sync();
      const local = townStorage.active();
      expect(earned(local.profile.honours)).toEqual(['mine-lanterns-bronze', 'stars-bronze']);
      expect(local.profile.honours.counts.gems.ruby).toBe(10);
      expect(local.meta).toMatchObject({ baseRevision: 2, dirty: true });
      api.mockImplementation(async (_, body) => (body ? remote(3, body.profile) : remote(2)));
      await sync.sync();
      expect(api.mock.calls.at(-1)[1].profile.honours.counts.gems.ruby).toBe(10);
      expect(townStorage.active().meta.dirty).toBe(false);
    });

    it('adopts a cloud copy that already holds every honour unchanged', async () => {
      const newer = honours('stars-bronze', 5, 12);
      api.mockResolvedValue(remote(2, profile({ honours: newer })));
      await sync.sync();
      expect(townStorage.active().profile.honours).toEqual(newer);
      expect(townStorage.active().meta.dirty).toBe(false);
    });

    it('reads the server’s verified list as bookkeeping, not as progress made here', async () => {
      // The stored copy adds `verified`; the game never keeps it, so its next save omits it.
      const cloudCopy = (coins) => {
        const data = profile({
          honours: { ...honours('stars-bronze', 5, 12), verified: ['stars-bronze'] },
        });
        data.town.coins = coins;
        return data;
      };
      api.mockResolvedValue(remote(2, cloudCopy(1)));
      await sync.sync();
      const opened = structuredClone(townStorage.active().profile);
      opened.honours = normalizeHonours(opened.honours);
      townStorage.save(opened);
      expect(townStorage.active().meta.dirty).toBe(false);
      // An idle device therefore loads another device's progress without a conflict.
      api.mockResolvedValue(remote(3, cloudCopy(9)));
      await sync.sync();
      expect(townStorage.active().profile.town.coins).toBe(9);
      expect(townStorage.active().meta.recovery).toBeUndefined();
      expect(townStorage.active().meta.desyncNotice).toBeFalsy();
    });

    it('keeps honours from a diverged local copy when the server copy wins', async () => {
      townStorage.save(profile({ honours: honours('stars-bronze', 5, 30) }));
      api.mockResolvedValue(
        remote(2, profile({ honours: honours('mine-ore-orders-bronze', 9, 20) })),
      );
      await sync.sync();
      const local = townStorage.active();
      expect(earned(local.profile.honours)).toEqual(['mine-ore-orders-bronze', 'stars-bronze']);
      expect(local.profile.honours.counts.gems.ruby).toBe(30);
      expect(backups.get(local.meta.recovery.id).profile.honours.counts.gems.ruby).toBe(30);
      expect(local.meta.dirty).toBe(true);
    });

    it('restores an older save without losing honours earned since', async () => {
      api.mockImplementation(async (_, body) => (body ? remote(2, body.profile) : remote(1)));
      const { id, sequence, baseRevision } = townStorage.active().meta;
      await sync.restore(id, profile(), { sequence, baseRevision });
      const uploaded = api.mock.calls.at(-1)[1].profile;
      expect(earned(uploaded.honours)).toEqual(['stars-bronze']);
      expect(uploaded.honours.counts.gems.ruby).toBe(10);
      expect(earned(townStorage.active().profile.honours)).toEqual(['stars-bronze']);
    });
  });
});

describe('The local mutation guard', () => {
  it('blocks console honour edits while normal actions still earn them', () => {
    const profile = freshProfile();
    profile.town.buildings.blacksmith = 1;
    profile.town.forge = { progress: 0, charge: 1 };
    profile.honours.counts.forge = 4;
    const campaign = open(profile, { guarded: true });
    campaign.honours = normalizeHonours({ earned: { 'score-gold': { at: 1 } } });
    campaign.honours.earned['score-gold'] = { at: 1, version: 1 };
    campaign.honours.counts.forge = 49;
    campaign.$patch({ honours: { counts: { forge: 49 } } });
    expect(campaign.honours.earned).toEqual({});
    expect(campaign.honours.counts.forge).toBe(4);

    expect(campaign.collectForgeTNT()).toBe(true);
    expect(Object.keys(campaign.honours.earned)).toEqual(['forge-bronze']);
    expect(campaign.updateEarnedHonours(['forge-bronze'], 'seen')).toBe(false);
    expect(campaign.setHonourShowcase(['forge'])).toBe(true);
    expect(campaign.markHonoursAnnounced(['forge-bronze'])).toBe(true);
    expect(campaign.markHonoursSeen()).toBe(true);
    expect(campaign.honours.earned['forge-bronze']).toMatchObject({
      seen: true,
      announced: true,
    });
    expect(campaign.honours.showcase).toEqual(['forge']);
  });
});
