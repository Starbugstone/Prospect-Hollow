import {
  AREA_BY_ID,
  PERSONAL_AREAS,
  landmarkOffer,
  areaMaximum,
  areaStage,
  monumentWork,
} from '../src/data/townLandmarks.js';
import { createPinia, setActivePinia } from 'pinia';
import { freshProfile, useCampaignStore } from '../src/stores/campaignStore.js';
import { useGameStore } from '../src/stores/gameStore.js';
import { useInventoryStore } from '../src/stores/inventoryStore.js';
import { generateLevelConfigs, levelConfig } from '../src/game/engine/LevelGenerator.js';
import { miningDepthBonus } from '../src/data/economy.js';
import { BUILDINGS, BANDIT_EVENT } from '../src/data/town.js';
import { SPACE_HELMET } from '../src/data/townAnimals.js';
import { ERAS } from '../src/data/eras.js';
import { eraIndex } from '../src/game/town/TownEras.js';
import { advancePuzzleProduction } from '../src/data/puzzleProduction.js';
import { HOUR_MS, projectRuns } from '../src/game/town/TownRules.js';
import { bonusCapacity, HAMMER_CAPACITY } from '../src/data/rewards.js';

const clone = (value) => JSON.parse(JSON.stringify(value));
const storage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
};
const serverNow = 1780000000000;

function develop(profile, era = ERAS[0].id) {
  profile.town.era = era;
  profile.town.coins = 100000;
  for (const building of BUILDINGS) {
    if (eraIndex(building.introducedEra) > eraIndex(era)) continue;
    profile.town.buildings[building.id] = building.upgrades.length;
    profile.town.buildingEras[building.id] = era;
    profile.town.buildingEraLevels[building.id] = era === ERAS[0].id ? 0 : 3;
  }
}
function saloon(profile) {
  profile.town.buildings.well = 3;
  profile.town.buildings.farm = 3;
  profile.town.buildings.home = 3;
  profile.town.buildings.saloon = 3;
  profile.town.income.at = serverNow - 4 * HOUR_MS;
}
function incident(profile, protectedTown) {
  develop(profile);
  profile.town.completedRuns = 10;
  profile.town.events[BANDIT_EVENT] = {
    id: 1,
    atRun: 10,
    gangSize: 10,
    sheriffLevel: protectedTown ? 5 : 0,
    bankLevel: protectedTown ? 5 : 0,
    targets: ['mine', 'saloon'],
    outcome: protectedTown ? 'protected' : 'stolen',
    loss: protectedTown ? 0 : 20,
    seen: false,
  };
}

/** Actual frontend actions provide regression inputs for backend rule replay.
 * Setup edits describe an already accepted baseline; only the resulting action
 * journal may account for changes after that baseline.
 */
export function createIntegrityFixtures() {
  const original = {
    now: Date.now,
    random: Math.random,
    crypto: Object.getOwnPropertyDescriptor(globalThis, 'crypto'),
    localStorage: Object.getOwnPropertyDescriptor(globalThis, 'localStorage'),
    sessionStorage: Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage'),
  };
  let uuid = 0;
  let seed = 1;
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: { randomUUID: () => `00000000-0000-4000-8000-${String(++uuid).padStart(12, '0')}` },
  });
  Date.now = () => serverNow;
  Math.random = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const fixtures = [];
  const expectSuccess = (result, name) => {
    if (result === false || result === null || result === undefined)
      throw new Error(`Fixture action failed: ${name}`);
  };
  const fixture = (name, setup, action, transform = () => {}) => {
    seed = 12345;
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage() });
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage() });
    setActivePinia(createPinia());
    const baseline = freshProfile();
    setup(baseline);
    const campaign = useCampaignStore();
    campaign.$patch(baseline);
    expectSuccess(campaign.save(), name);
    const before = clone(campaign.profile());
    action(campaign);
    const after = clone(campaign.profile());
    if (!after.integrity.actions.length) throw new Error(`Fixture has no journal: ${name}`);
    transform(before, after);
    fixtures.push({ name, before, after, serverNow });
    campaign.endRun(campaign.activeRun);
  };
  const victory = (campaign, options = {}, level = generateLevelConfigs(1)[0]) => {
    const runId = campaign.beginRun('normal', level.id);
    const rewards = campaign.recordVictory({
      id: level.id,
      runId,
      score: level.chestTarget,
      target: level.chestTarget,
      starTarget: level.starScoreTarget,
      combo: 4,
      elapsedMs: level.speedTargetMs + 3600000,
      speedTargetMs: level.speedTargetMs,
      jewels: 217,
      bonusGems: 2,
      comboCounts: { 2: 3, 5: 1 },
      multiMatchCounts: { 2: 2 },
      ...options,
    });
    if (!rewards.length) throw new Error('Fixture victory was not settled.');
    return rewards;
  };
  try {
    fixture(
      'victory after 175 moves and an expired speed target',
      () => {},
      (campaign) => {
        const game = useGameStore();
        game.bootstrap();
        // A given seed, so starting the level doesn't draw from the flow's own random sequence.
        expectSuccess(game.startLevel(1, 'normal', { seed: 1 }), 'long victory start');
        game.moves = 175;
        game.remainingLayers = 0;
        game.playClock.started = true;
        game.playClock.elapsed = game.speedTargetMs + 3600000;
        game.score = game.starScoreTarget * 2;
        game.maxCascade = 5;
        game.collectedJewels = 1200;
        game.completeLevel();
        if (!campaign.records[1]) throw new Error('Long puzzle did not complete.');
        game.cancelHint(true);
        game.exitLevel();
      },
    );
    fixture(
      'run start saved while the puzzle is active',
      () => {},
      (campaign) => {
        expectSuccess(campaign.beginRun('normal', 1), 'run start');
      },
    );
    fixture(
      'chosen chest reward and victory shop refresh',
      (profile) => {
        profile.town.buildings.shop = 1;
      },
      (campaign) => {
        const [chest] = victory(campaign, { chooseRewards: true });
        expectSuccess(campaign.claimChest(chest.id, 'coins'), 'chosen chest');
      },
    );
    fixture(
      'reload settles a full-bag forced coin chest without changing its pity counter',
      (profile) => {
        profile.builderHammers = HAMMER_CAPACITY;
        profile.chestsWithoutBuilderHammer = 9;
        for (const power of profile.powers) power.quantity = bonusCapacity(profile.town);
      },
      (campaign) => {
        victory(campaign, { chooseRewards: true });
        campaign.reloadLocal();
        if (campaign.pendingChests.length)
          throw new Error('Reload did not settle the saved chest.');
      },
    );
    fixture(
      'shop purchase uses its real price and inventory quantity',
      (profile) => {
        profile.town.coins = 1000;
        profile.town.buildings.shop = 1;
        profile.shopVisit = 1;
        profile.shopStock = [{ id: 'clear-row', sold: false }];
      },
      (campaign) => expectSuccess(campaign.buyShopItem('clear-row', 1), 'shop purchase'),
    );
    fixture(
      'first free building and a paid construction purchase',
      (profile) => {
        profile.town.coins = 10000;
      },
      (campaign) => {
        for (const id of ['well', 'farm', 'home'])
          expectSuccess(campaign.upgradeBuilding(id, 0), id);
        expectSuccess(campaign.upgradeBuilding('home', 1), 'paid house construction');
      },
    );
    fixture(
      'finish ready normal construction',
      (profile) => {
        profile.town.buildings.home = 1;
        profile.town.projects.home = { id: 'home', stage: 2, wins: 1, required: 1 };
      },
      (campaign) => expectSuccess(campaign.finishConstruction('home', 2), 'finish house'),
    );
    fixture(
      'builder hammer finishes a new stage',
      (profile) => {
        profile.town.buildings.home = 1;
        profile.builderHammers = 1;
      },
      (campaign) => expectSuccess(campaign.useBuilderHammer('home', 1), 'hammer house'),
    );
    const starterHomes = (profile, hammers) => {
      Object.assign(profile.town.buildings, { well: 3, farm: 3, home: 2 });
      profile.town.coins = 1000;
      profile.builderHammers = hammers;
    };
    fixture(
      'finishing the last starter-project building grants a builder hammer',
      (profile) => {
        starterHomes(profile, 0);
        profile.town.projects.home = { id: 'home', stage: 3, wins: 1, required: 1 };
      },
      (campaign) => {
        expectSuccess(campaign.finishConstruction('home', 3), 'finish the starter homes');
        if (campaign.builderHammers !== 1) throw new Error('The starter project paid no hammer.');
      },
    );
    fixture(
      'a hammer that finishes a starter project is paid back',
      (profile) => starterHomes(profile, 1),
      (campaign) => {
        expectSuccess(campaign.useBuilderHammer('home', 2), 'hammer the starter homes');
        if (campaign.builderHammers !== 1) throw new Error('The starter project paid no hammer.');
      },
    );
    fixture(
      'a starter project pays its hammer past the hammer limit',
      (profile) => {
        starterHomes(profile, HAMMER_CAPACITY);
        profile.town.projects.home = { id: 'home', stage: 3, wins: 1, required: 1 };
      },
      (campaign) => {
        expectSuccess(campaign.finishConstruction('home', 3), 'finish at the hammer limit');
        if (campaign.builderHammers !== HAMMER_CAPACITY + 1)
          throw new Error('The starter project hammer stopped at the limit.');
      },
    );
    fixture(
      'modernization purchase uses its era price',
      (profile) => {
        develop(profile, 'river-rail');
        profile.town.buildingEras.well = 'frontier';
        profile.town.buildingEraLevels.well = 0;
      },
      (campaign) => expectSuccess(campaign.upgradeBuilding('well', 3), 'modernize well'),
    );
    fixture(
      'finish ready modernization keeps functional services',
      (profile) => {
        develop(profile, 'river-rail');
        profile.town.buildingEras.well = 'frontier';
        profile.town.buildingEraLevels.well = 0;
        profile.town.projects.well = {
          id: 'well',
          type: 'modernization',
          stage: 3,
          fromEra: 'frontier',
          targetEra: 'river-rail',
          eraLevel: 1,
          wins: 2,
          required: 2,
          cost: 800,
        };
      },
      (campaign) => expectSuccess(campaign.finishConstruction('well', 3), 'finish modernization'),
    );
    fixture(
      'forge collection grants one TNT',
      (profile) => {
        profile.town.buildings.blacksmith = 1;
        profile.town.forge = { progress: 0, charge: 1 };
      },
      (campaign) => expectSuccess(campaign.collectForgeTNT(), 'forge'),
    );
    fixture(
      'moonstones production, collection and sale',
      (profile) => {
        develop(profile, 'twin-hollows');
        profile.town.completedRuns = 30;
        profile.town.moonstones = 10;
        profile.town.moonstonesEarned = 10;
      },
      (campaign) => {
        for (let n = 0; n < 35; n++) victory(campaign);
        expectSuccess(campaign.collectMoonstones(), 'moonstone collection');
        expectSuccess(campaign.sellMoonstones(10), 'moonstone sale');
      },
    );
    const legacyMoon = (profile) => {
      profile.schemaVersion = 3;
      profile.town.moonstoneVersion = 1;
      profile.town.moonstoneProduction = {
        progress: profile.town.moonstoneProduction.progress,
        charge: profile.town.moonstoneProduction.stored,
      };
    };
    fixture(
      'legacy moonstone victories stop after one batch before migration',
      (profile) => {
        develop(profile, 'twin-hollows');
      },
      (campaign) => {
        for (let n = 0; n < 12; n++) victory(campaign);
      },
      (before, after) => {
        legacyMoon(before);
        after.town.moonstoneProduction = { progress: 0, stored: 3 };
        for (const action of after.integrity.actions)
          if (action.kind === 'victory') action.data.moonstoneVersion = 1;
      },
    );
    fixture(
      'legacy moonstone ready batch survives a larger workshop level',
      (profile) => {
        develop(profile, 'twin-hollows');
        profile.town.moonstoneProduction.stored = 1;
      },
      (campaign) => {
        for (let n = 0; n < 4; n++) victory(campaign);
      },
      (before, after) => {
        legacyMoon(before);
        after.town.moonstoneProduction = { progress: 0, stored: 1 };
        for (const action of after.integrity.actions)
          if (action.kind === 'victory') action.data.moonstoneVersion = 1;
      },
    );
    fixture(
      'legacy moonstone collection then migration',
      (profile) => {
        develop(profile, 'twin-hollows');
        profile.town.moonstoneProduction.stored = 3;
      },
      (campaign) => expectSuccess(campaign.collectMoonstones(), 'legacy collection'),
      (before, after) => {
        legacyMoon(before);
        delete after.integrity.actions.find((a) => a.kind === 'moonstone-collect').data
          .moonstoneVersion;
      },
    );
    fixture(
      'pending legacy moonstone victories then new stock production and collection',
      (profile) => {
        develop(profile, 'twin-hollows');
      },
      (campaign) => {
        let production = { progress: 0, charge: 0 };
        for (let n = 0; n < 12; n++) {
          victory(campaign);
          if (!production.charge) production = advancePuzzleProduction(production, 3, 3);
          campaign.town.moonstoneProduction = {
            progress: production.progress,
            stored: production.charge,
          };
          campaign.integrity.actions.findLast((a) => a.kind === 'victory').data.moonstoneVersion =
            1;
        }
        victory(campaign);
        expectSuccess(campaign.collectMoonstones(), 'mixed receipt collection');
      },
      (before) => legacyMoon(before),
    );
    fixture(
      'continuous moonstone lifetime allowance, duplicate settlement and retry',
      (profile) => {
        develop(profile, 'twin-hollows');
      },
      (campaign) => {
        const run = campaign.beginRun('continuous', 1);
        for (const jewels of [299, 299, 600, 750])
          expectSuccess(
            campaign.recordContinuous({ id: 1, runId: run, jewels, score: jewels }),
            'continuous stock',
          );
        const retry = campaign.beginRun('continuous', 1);
        expectSuccess(
          campaign.recordContinuous({ id: 1, runId: retry, jewels: 1500, score: 1500 }),
          'continuous retry',
        );
      },
    );
    fixture(
      'continuous full workshop keeps crediting gems across collection in the same run',
      (profile) => {
        develop(profile, 'twin-hollows');
        profile.town.moonstoneProduction = { progress: 2, stored: 29 };
      },
      (campaign) => {
        const run = campaign.beginRun('continuous', 1);
        for (const jewels of [750, 1000])
          expectSuccess(
            campaign.recordContinuous({ id: 1, runId: run, jewels, score: jewels }),
            'full stock',
          );
        expectSuccess(campaign.collectMoonstones(), 'full collection');
        expectSuccess(
          campaign.recordContinuous({ id: 1, runId: run, jewels: 1300, score: 1300 }),
          'resumed stock',
        );
      },
    );
    fixture(
      'Moon construction grants one moonstone once',
      (profile) => {
        develop(profile, 'twin-hollows');
        profile.town.buildings.ribbonLanding = 0;
        profile.town.projects.ribbonLanding = {
          id: 'ribbonLanding',
          stage: 1,
          wins: 2,
          required: 2,
        };
      },
      (campaign) => expectSuccess(campaign.finishConstruction('ribbonLanding', 1), 'Moon finish'),
    );
    fixture('saloon collection preserves four offline hours', saloon, (campaign) => {
      if (campaign.collectSaloonIncome() <= 0) throw new Error('Offline income was not collected.');
    });
    fixture('visitor reserve collection and a VIP purchase', saloon, (campaign) => {
      expectSuccess(campaign.collectSaloonForVisitor(serverNow - 1000), 'visitor collection');
      if (
        campaign.collectVipSpending({
          tour: 'fixture-tour',
          stop: 0,
          building: 'saloon',
          visitor: { vip: true },
        }) !== 10
      )
        throw new Error('VIP did not spend the ordinary reward.');
    });
    fixture(
      'VIP purchase at chapter 91',
      (profile) => {
        saloon(profile);
        // A validated normal record, independent of town era and continuous scores.
        profile.records[541] = { score: 1000, stars: 1 };
      },
      (campaign) => {
        if (
          campaign.collectVipSpending({
            tour: 'deep-fixture-tour',
            stop: 0,
            building: 'saloon',
            visitor: { vip: true },
          }) !== 910
        )
          throw new Error('VIP did not spend at mine depth.');
      },
    );
    // Chapters 92–101: the server accepts their chests and VIP depth from the exported rules.
    const finished = (profile, last) => {
      for (let id = 1; id <= last; id++) profile.records[id] = { score: 1000, stars: 1 };
    };
    fixture(
      'first victory on level 547 after a finished 546-level campaign',
      (profile) => finished(profile, 546),
      (campaign) => {
        if (campaign.nextLevel !== 547) throw new Error('Level 547 was not offered.');
        const [chest] = victory(campaign, { chooseRewards: true }, levelConfig(547));
        expectSuccess(campaign.claimChest(chest.id, 'coins'), 'level 547 coin chest');
      },
    );
    fixture(
      'coin chest on level 606, the last of chapter 101',
      (profile) => finished(profile, 605),
      (campaign) => {
        const [chest] = victory(campaign, { chooseRewards: true }, levelConfig(606));
        expectSuccess(campaign.claimChest(chest.id, 'coins'), 'level 606 coin chest');
      },
    );
    fixture(
      'VIP purchase at chapter 101',
      (profile) => {
        saloon(profile);
        profile.records[606] = { score: 1000, stars: 1 };
      },
      (campaign) => {
        if (
          campaign.collectVipSpending({
            tour: 'deepest-fixture-tour',
            stop: 0,
            building: 'saloon',
            visitor: { vip: true },
          }) !==
          10 + miningDepthBonus(10, 606)
        )
          throw new Error('VIP did not spend at the depth of chapter 101.');
      },
    );
    fixture(
      'space helmet found once for its completed puzzle',
      (profile) => {
        develop(profile, SPACE_HELMET.debut);
        profile.town.completedRuns = 12;
        profile.town.helmetRun = 11;
      },
      (campaign) => {
        if (!(campaign.findHidden('helmet') > 0)) throw new Error('The helmet paid nothing.');
        if (campaign.findHidden('helmet') !== null) throw new Error('The helmet paid twice.');
      },
    );
    fixture(
      'raid bell refund and ordinary raid acknowledgment',
      (profile) => {
        incident(profile, false);
      },
      (campaign) => {
        expectSuccess(campaign.ringTownBell(1), 'raid bell');
        expectSuccess(campaign.markRaidSeen(1), 'raid seen');
      },
    );
    fixture(
      'protected raid bounty and rescheduling retain the seen receipt',
      (profile) => {
        incident(profile, true);
      },
      (campaign) => {
        expectSuccess(campaign.markRaidSeen(1), 'capture bounty');
        campaign.resolveBandits();
        if (campaign.town.nextRaidRun === null) throw new Error('The next raid was not scheduled.');
      },
    );
    fixture(
      'continuous mode grants its existing economic reward',
      (profile) => {
        profile.town.buildings.museum = 1;
        profile.records[1] = { score: 1, stars: 1 };
      },
      (campaign) => {
        const runId = campaign.beginRun('continuous', 1);
        expectSuccess(
          campaign.recordContinuous({ id: 1, runId, jewels: 250, score: 10000 }),
          'continuous',
        );
        expectSuccess(
          campaign.recordContinuous({ id: 1, runId, jewels: 250, score: 20000 }),
          'continuous score after its economic reward',
        );
      },
    );
    fixture(
      'the first continuous score before ten jewels grants no coins',
      (profile) => {
        profile.town.buildings.museum = 1;
        profile.records[1] = { score: 1, stars: 1 };
      },
      (campaign) => {
        const runId = campaign.beginRun('continuous', 1);
        expectSuccess(
          campaign.recordContinuous({ id: 1, runId, jewels: 3, score: 300 }),
          'continuous score',
        );
      },
    );
    fixture(
      'continuous honours grow beyond the coin allowance without a victory',
      (profile) => {
        develop(profile, 'twin-hollows');
        for (let id = 1; id <= 249; id++) profile.records[id] = { score: 1, stars: 1 };
      },
      (campaign) => {
        const runId = campaign.beginRun('continuous', 249);
        const visit = (ruby, score, relics) =>
          campaign.recordContinuous({
            id: 249,
            runId,
            jewels: ruby,
            score,
            tally: { gems: { ruby }, fusions: { 'bomb+cross': 1 }, mine: { relics } },
          });
        expectSuccess(visit(600, 25000, 1), 'continuous first collection');
        expectSuccess(visit(600, 25000, 1), 'continuous retry');
        expectSuccess(visit(2600, 100000, 2), 'continuous collection beyond coins');
      },
    );
    fixture(
      'era progression uses the shared next-era gate',
      (profile) => develop(profile),
      (campaign) => {
        expectSuccess(campaign.advanceEra('frontier'), 'era advance');
      },
    );
    fixture(
      'new cozy era plot uses the shared purchase lifecycle',
      (profile) => {
        const era = ERAS.find((entry) => entry.id === 'canopy') ?? ERAS.at(-1);
        develop(profile, era.id);
        const building = BUILDINGS.find((entry) => entry.introducedEra === era.id);
        if (!building) throw new Error('No current era plot is available to verify.');
        profile.town.buildings[building.id] = 0;
        profile.town.buildingEraLevels[building.id] = 0;
      },
      (campaign) => {
        const building = BUILDINGS.find(
          (entry) =>
            entry.introducedEra === campaign.town.era && !campaign.town.buildings[entry.id],
        );
        expectSuccess(campaign.upgradeBuilding(building.id, 0), 'cozy plot');
      },
    );
    fixture(
      'consuming a stored power records one deduction',
      (profile) => {
        profile.powers.find((power) => power.id === 'tnt').quantity = 1;
      },
      () => expectSuccess(useInventoryStore().consumeItem('tnt'), 'power spend'),
    );
    fixture(
      'finishing the sheriff fully defends a waiting raid',
      (profile) => {
        incident(profile, false);
        const event = profile.town.events[BANDIT_EVENT];
        // Receipts keep service levels: a level-2 sheriff covers 4 riders, a finished one 10.
        Object.assign(event, { sheriffLevel: 2, bankLevel: 5, outcome: 'stolen', loss: 15 });
        profile.town.buildings.sheriff = 2;
        profile.town.income.at = serverNow;
        const required = projectRuns('sheriff', 3);
        profile.town.projects.sheriff = { id: 'sheriff', stage: 3, wins: required, required };
      },
      (campaign) => {
        expectSuccess(campaign.finishConstruction('sheriff', 3), 'sheriff');
        if (campaign.town.events[BANDIT_EVENT].outcome !== 'protected')
          throw new Error('Full cover did not protect the waiting raid.');
      },
    );
    fixture(
      'a continuous score without coins is followed by another run',
      (profile) => {
        profile.town.buildings.museum = 1;
        profile.records[1] = { score: 1, stars: 1 };
      },
      (campaign) => {
        const runId = campaign.beginRun('continuous', 1);
        expectSuccess(
          campaign.recordContinuous({ id: 1, runId, jewels: 3, score: 300 }),
          'continuous score',
        );
        campaign.endRun(runId);
        campaign.beginRun('normal', 2);
      },
    );
    fixture(
      'an older saloon starts its income once before collecting',
      (profile) => {
        saloon(profile);
        profile.town.income = { at: null, stored: 0, remainder: 0 };
      },
      (campaign) => {
        campaign.accrueSaloonIncome(serverNow - 2 * HOUR_MS);
        if (campaign.collectSaloonIncome(serverNow) <= 0)
          throw new Error('Income since the first checkpoint was not collected.');
      },
    );
    fixture(
      'an era advance after the cloud saw the last transition pending',
      (profile) => {
        develop(profile, 'river-rail');
        profile.town.transition = {
          id: 'frontier:river-rail',
          from: 'frontier',
          to: 'river-rail',
          pending: true,
        };
      },
      (campaign) => {
        expectSuccess(campaign.acknowledgeEra(), 'era cinematic');
        expectSuccess(campaign.advanceEra('river-rail'), 'era advance');
      },
    );
    fixture(
      'offline Town Honours: claimed victories, a forge collection and a protected raid',
      (profile) => {
        incident(profile, true);
        profile.town.forge = { progress: 0, charge: 1 };
        // Levels 55 and 56 hold relics, which the server credits from the level itself.
        for (let id = 1; id < 55; id++) profile.records[id] = { score: 1, stars: 1 };
      },
      (campaign) => {
        expectSuccess(campaign.markRaidSeen(1), 'protected raid seen');
        expectSuccess(campaign.collectForgeTNT(), 'forge');
        const levels = generateLevelConfigs();
        victory(
          campaign,
          { tally: { gems: { ruby: 120, topaz: 40 }, fusions: { 'bomb+cross': 1 } } },
          levels[54],
        );
        victory(
          campaign,
          { tally: { gems: { ruby: 30, sapphire: 20 }, fusions: { 'cross+cross': 2 } } },
          levels[55],
        );
      },
    );
    // A site of an era still being built has no playable town to stand in yet: the server
    // refuses that era's saves, so its fixture joins once the era is enabled.
    const playable = PERSONAL_AREAS.filter(
      (area) => ERAS.find((era) => era.id === area.era)?.enabled,
    );
    for (const { area, oldFoundation } of playable.flatMap((area) => [
      { area, oldFoundation: false },
      ...(area.currency === 'moonstones' ? [{ area, oldFoundation: true }] : []),
    ]))
      fixture(
        `optional landmark ${area.id}: ${oldFoundation ? 'version-2 foundation then current upgrades' : 'construction and upgrades'}`,
        (profile) => {
          // Earlier landmarks keep their Riverlight fixture; later ones need their own era.
          develop(profile, eraIndex(area.era) > eraIndex('riverlight') ? area.era : 'riverlight');
          profile.town.coins = 10000000;
          if (area.currency === 'moonstones') {
            profile.town.moonstones = profile.town.moonstonesEarned = 10000;
            profile.town.completedRuns = 10000;
          }
        },
        (campaign) => {
          const buy = (choice) => {
            const offer = landmarkOffer(campaign.town, area, choice);
            expectSuccess(
              campaign.personalise([
                {
                  kind: 'area',
                  id: area.id,
                  slot: 0,
                  value: choice,
                  expectedChoice: offer.expectedChoice,
                  expectedLevel: offer.expectedLevel,
                  ...(oldFoundation && !offer.expectedLevel
                    ? { monumentVersion: 2, currency: 'moonstones', price: 60 }
                    : {}),
                },
              ]),
              'landmark purchase',
            );
          };
          // Completed puzzles build each level; the player unveils it before the next.
          const build = () => {
            const work = monumentWork(campaign.town, area);
            for (let n = work.wins; n < work.required; n++) victory(campaign);
            expectSuccess(campaign.unveilMonument(area.id, work.level), 'monument unveiling');
          };
          // A site that waits for a commission elsewhere opens with the first stage there.
          const opener = area.opens?.sites && AREA_BY_ID[area.opens.sites[0]];
          if (opener) {
            const offer = landmarkOffer(campaign.town, opener, opener.choices[0]);
            expectSuccess(
              campaign.personalise([
                {
                  kind: 'area',
                  id: opener.id,
                  slot: 0,
                  value: opener.choices[0],
                  expectedChoice: offer.expectedChoice,
                  expectedLevel: offer.expectedLevel,
                },
              ]),
              'opening commission purchase',
            );
          }
          buy(area.choices[0]);
          build();
          while (areaStage(campaign.town, area) < areaMaximum(campaign.town, area)) {
            buy(area.choices[0]);
            build();
          }
        },
      );
    // Appended last so the generated identifiers of earlier flows stay put.
    fixture(
      'VIP purchase at a New Hollow shop',
      (profile) => develop(profile, 'twin-hollows'),
      (campaign) => {
        if (
          campaign.collectVipSpending({
            tour: 'moon-fixture-tour',
            stop: 0,
            building: 'newHollowCommons',
            visitor: { vip: true },
          }) !== 10
        )
          throw new Error('A Moon VIP did not spend the valley amount.');
      },
    );
    fixture(
      'unlimited workshop and forge production with partial TNT collection',
      (profile) => {
        develop(profile, 'twin-hollows');
        profile.town.completedRuns = 100;
        profile.town.forge = { charge: 0, progress: 0 };
        profile.town.moonstoneProduction = { stored: 0, progress: 0 };
        profile.powers.find((power) => power.id === 'tnt').quantity =
          bonusCapacity(profile.town) - 2;
      },
      (campaign) => {
        for (let n = 0; n < 35; n++) {
          const [chest] = victory(campaign, { chooseRewards: true });
          expectSuccess(campaign.claimChest(chest.id, 'coins'), 'coin chest');
        }
        if (campaign.town.moonstoneProduction.stored !== 33 || campaign.town.forge.charge <= 1)
          throw new Error('Uncollected production stopped.');
        expectSuccess(campaign.collectForgeTNT(), 'partial forge collection');
        const runId = campaign.beginRun('continuous', 1);
        expectSuccess(
          campaign.recordContinuous({ id: 1, runId, jewels: 900, score: 900 }),
          'continuous credit above former storage capacity',
        );
      },
    );
    fixture(
      'continuous gems before workshop construction never become production',
      (profile) => {
        develop(profile, 'twin-hollows');
        profile.town.buildings.moonstoneWorkshop = 0;
        profile.town.projects.moonstoneWorkshop = {
          id: 'moonstoneWorkshop',
          stage: 1,
          wins: 3,
          required: 3,
        };
      },
      (campaign) => {
        const runId = campaign.beginRun('continuous', 1);
        for (const jewels of [250, 750])
          expectSuccess(
            campaign.recordContinuous({ id: 1, runId, jewels, score: 100 }),
            'unbuilt gems',
          );
        expectSuccess(campaign.finishConstruction('moonstoneWorkshop', 1), 'workshop completion');
        expectSuccess(
          campaign.recordContinuous({ id: 1, runId, jewels: 1050, score: 100 }),
          'new workshop gems',
        );
        if (campaign.continuousRecords[1].moonstoneGems !== 300)
          throw new Error('Unbuilt gems became workshop production.');
      },
    );
    // Every 1.3.0 commission sponsored, Moon first, so the server verifies Commissioner's
    // later ranks from its own replay of the purchases.
    fixture(
      'every commission sponsored, the Willowkin Glade opened from the Moon',
      (profile) => {
        develop(profile, 'hollow-rising');
        profile.town.coins = 10000000;
      },
      (campaign) => {
        for (const id of [
          'earthlight-conservatory',
          'willowkin-glade',
          'schoolyard-court',
          'crew-yard',
          'homecoming-commons',
        ]) {
          const area = AREA_BY_ID[id];
          const offer = landmarkOffer(campaign.town, area, area.choices[0]);
          expectSuccess(
            campaign.personalise([
              {
                kind: 'area',
                id,
                slot: 0,
                value: area.choices[0],
                expectedChoice: offer.expectedChoice,
                expectedLevel: offer.expectedLevel,
              },
            ]),
            `commission purchase at ${id}`,
          );
        }
      },
    );
    // Tiered chests: the server derives each tier and its reward from the same run.
    const tierRun = (scoreTimes, speedParts, level) => ({
      score: level.chestTarget * scoreTimes,
      elapsedMs: level.speedTargetMs / speedParts,
    });
    const lateTown = (last, full) => (profile) => {
      finished(profile, last);
      develop(profile, 'canopy');
      if (full)
        for (const power of profile.powers) power.quantity = bonusCapacity(profile.town) - 1;
    };
    const tiers = (chests, ...expected) => {
      if (chests.map(({ tier }) => tier).join() !== expected.join())
        throw new Error(`Expected ${expected} chests.`);
      return chests;
    };
    fixture(
      'a Celestial pair of powers and a Radiant coin chest, stopped on by the player',
      lateTown(546),
      (campaign) => {
        const level = levelConfig(547);
        const [score, speed] = tiers(
          victory(campaign, { ...tierRun(2, 3, level), chooseRewards: true }, level),
          'celestial',
          'radiant',
        );
        if (campaign.claimChest(score.id, 'tnt').quantity !== 2)
          throw new Error('A Celestial chest did not pay two copies.');
        expectSuccess(campaign.claimChest(speed.id, 'coins'), 'Radiant coins');
      },
    );
    fixture(
      'Celestial chests settled at once with room for one copy of each power',
      lateTown(36, true),
      (campaign) => {
        const level = levelConfig(37);
        tiers(victory(campaign, tierRun(2, 5, level), level), 'celestial', 'celestial');
      },
    );
    fixture('a reload settles two unopened tiered chests', lateTown(120), (campaign) => {
      const level = levelConfig(121);
      tiers(
        victory(campaign, { ...tierRun(1.5, 5, level), chooseRewards: true }, level),
        'radiant',
        'celestial',
      );
      campaign.reloadLocal();
      if (campaign.pendingChests.length) throw new Error('Reload kept a tiered chest.');
    });
    fixture('tiered chests still waiting to be opened', lateTown(120), (campaign) => {
      const level = levelConfig(121);
      victory(campaign, { ...tierRun(2, 5, level), chooseRewards: true }, level);
      if (campaign.pendingChests.length !== 2) throw new Error('Expected two waiting chests.');
    });
    fixture(
      'an opening level stays Crystal at five times its score target',
      lateTown(35),
      (campaign) => {
        const level = levelConfig(36);
        tiers(victory(campaign, tierRun(5, 20, level), level), 'crystal', 'crystal');
      },
    );
    return { version: 1, fixtures };
  } finally {
    Date.now = original.now;
    Math.random = original.random;
    for (const key of ['crypto', 'localStorage', 'sessionStorage']) {
      if (original[key]) Object.defineProperty(globalThis, key, original[key]);
      else delete globalThis[key];
    }
  }
}
