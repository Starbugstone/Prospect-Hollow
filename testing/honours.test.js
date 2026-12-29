import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import {
  COUNTERS,
  FUSION_MASTER_KEYS,
  GEM_GOALS,
  GEM_DIAMONDS,
  GEM_STARLIGHTS,
  HONOURS,
  HONOURS_VERSION,
  HONOUR_ID,
  HONOUR_TABS,
  LATER_FUSIONS,
  MINE_ELEMENTS,
  NON_MASTERY_ELEMENTS,
  NON_MILESTONE_ERAS,
  NON_SETTLEMENT_HONOURS,
  NON_RESOURCE_HONOURS,
  NON_MONUMENT_HONOURS,
  NON_FIND_HONOURS,
  QUARTERMASTER,
  RANK_METALS,
  SCORE_FROM_LEVEL,
  SHOWCASE_SLOTS,
  backfillHonours,
  bestScoreRun,
  buildHonourCatalog,
  createHonours,
  createRunTally,
  creditCounter,
  creditRun,
  creditContinuous,
  tallyContinuousMine,
  consumedElements,
  eraStep,
  evaluateHonours,
  honourCollection,
  honourFamilies,
  levelElements,
  mergeHonours,
  normalizeHonours,
  pendingAnnouncements,
  publicHonours,
  recordSocial,
  runClaim,
  seedCounts,
  tallySteps,
  validShowcase,
} from '../src/data/honours';
import { elementLevels, levelHonourElements } from '../src/data/honourLevels';
import { LEVELS_PER_CHAPTER, chapterLevelIds } from '../src/data/chapters';
import honourLevels from '../src/data/honourLevels.json';
import { PERSONAL_AREAS } from '../src/data/townLandmarks';
import { COMMISSIONS } from '../src/data/commissions';
import { HIDDEN_FIND_IDS, hiddenFindFields } from '../src/data/hiddenFinds';
import shippedRanks from './fixtures/shipped-honour-ranks.json';
import { GEM_TYPES } from '../src/game/engine/GemFactory';
import { FUSION_STYLES } from '../src/game/engine/BonusFusion';
import { generateLevelConfigs } from '../src/game/engine/LevelGenerator';
import { ERAS } from '../src/data/eras';
import { OBSTACLES } from '../src/data/obstacles';
import { LEVEL_COUNT, POWERS } from '../src/data/campaign';
import { bonusCapacity } from '../src/data/rewards';
import { BUILDING_BY_ID, BUILDINGS, createTown } from '../src/data/town';
import { TOWN_CURRENCIES } from '../src/data/townCurrency';
import { getLevelStarTarget } from '../src/data/starRating';
import { useCampaignStore, SAVE_KEY } from '../src/stores/campaignStore';
import { HONOUR_NOTICE_MODES, useSettingsStore } from '../src/stores/settingsStore';
import { useHonourNavigation } from '../src/composables/useHonourNavigation';
import { frenchText as fr } from '../scripts/eslint-french-text.js';

const target = (id) => getLevelStarTarget(id, null);
const stars = (count, value = 3) =>
  Object.fromEntries(Array.from({ length: count }, (_, i) => [i + 1, { score: 1, stars: value }]));
const powers = (quantity, count = POWERS.length) =>
  POWERS.map((power, index) => ({ id: power.id, quantity: index < count ? quantity : 0 }));
const town = (overrides = {}) => ({
  era: 'frontier',
  buildings: {},
  projects: {},
  buildingEras: {},
  buildingEraLevels: {},
  events: {},
  lastCollections: {},
  ...overrides,
});
const state = (overrides = {}) => ({
  records: {},
  powers: powers(0),
  town: town(),
  honours: createHonours(),
  ...overrides,
});
const added = (overrides) => evaluateHonours(state(overrides)).added;
const earned = (ids, at = 1) =>
  normalizeHonours({ earned: Object.fromEntries(ids.map((id) => [id, { at }])) });
const ranks = (familyId, catalog = HONOURS) =>
  catalog.familyById[familyId].ranks.map((rank) => rank.id);

describe('The honours registry', () => {
  it('builds every rank as <family>-<metal>, in ladder order, with growing goals', () => {
    expect(new Set(HONOURS.definitions.map((rank) => rank.id)).size).toBe(
      HONOURS.definitions.length,
    );
    for (const family of HONOURS.families) {
      expect(family.id).toMatch(HONOUR_ID);
      expect(HONOUR_TABS, family.id).toContain(family.tab);
      const metals = family.ranks.map((rank) => RANK_METALS.indexOf(rank.metal));
      expect(metals, family.id).toEqual([...metals].sort((a, b) => a - b));
      for (const [index, rank] of family.ranks.entries()) {
        expect(rank.id).toBe(`${family.id}-${rank.metal}`);
        expect(rank.id).toMatch(HONOUR_ID);
        expect(rank.rank).toBe(index + 1);
        expect(rank.since, rank.id).toBeLessThanOrEqual(HONOURS_VERSION);
        if (index) expect(rank.goal, rank.id).toBeGreaterThan(family.ranks[index - 1].goal);
      }
    }
  });

  it('never moves a shipped rank: goals, measures and versions match the release record', () => {
    // A shipped rank may only change by raising its requirement version, which the record
    // must then repeat. New ranks are added to the record in the same change.
    const current = Object.fromEntries(
      HONOURS.definitions.map((rank) => [
        rank.id,
        { goal: rank.goal, measure: rank.measure, version: rank.version },
      ]),
    );
    expect(JSON.parse(JSON.stringify(current))).toEqual(shippedRanks);
  });

  it('rejects ladders out of metal order, unknown measures and unknown tabs', () => {
    const [stars] = honourFamilies();
    const build = (family) => () => buildHonourCatalog([family]);
    expect(build({ ...stars, ranks: [...stars.ranks].reverse() })).toThrow(/metal order/);
    expect(build({ ...stars, measure: { kind: 'luck' } })).toThrow(/measure/);
    expect(build({ ...stars, tab: 'secret' })).toThrow(/tab/);
    expect(build({ ...stars, ranks: [{ metal: 'bronze', goal: Infinity }] })).toThrow(/goal/);
  });

  it('gives every gem a bronze, silver and gold collection goal', () => {
    for (const gem of GEM_TYPES) {
      expect(GEM_GOALS[gem], gem).toHaveLength(3);
      expect(ranks(`gem-${gem}`)).toEqual([
        `gem-${gem}-bronze`,
        `gem-${gem}-silver`,
        `gem-${gem}-gold`,
        ...(GEM_DIAMONDS[gem] ? [`gem-${gem}-diamond`] : []),
        ...(GEM_STARLIGHTS[gem] ? [`gem-${gem}-starlight`] : []),
      ]);
      if (GEM_DIAMONDS[gem]) expect(GEM_DIAMONDS[gem]).toBeGreaterThan(GEM_GOALS[gem][2]);
      if (GEM_STARLIGHTS[gem]) expect(GEM_STARLIGHTS[gem]).toBeGreaterThan(GEM_DIAMONDS[gem]);
    }
  });

  it('makes an explicit decision for every mine element, era and bonus fusion', () => {
    const mastery = MINE_ELEMENTS.map((element) => element.obstacle);
    for (const { id } of OBSTACLES)
      expect(mastery.includes(id) !== NON_MASTERY_ELEMENTS.includes(id), id).toBe(true);
    const milestones = HONOURS.definitions
      .filter((rank) => rank.measure.kind === 'era')
      .map((rank) => rank.measure.era);
    for (const era of ERAS.filter((entry) => entry.enabled))
      expect(milestones.includes(era.id) !== NON_MILESTONE_ERAS.includes(era.id), era.id).toBe(
        true,
      );
    for (const key of Object.keys(FUSION_STYLES))
      expect(FUSION_MASTER_KEYS.includes(key) !== LATER_FUSIONS.includes(key), key).toBe(true);
    for (const key of FUSION_MASTER_KEYS) expect(FUSION_STYLES[key], key).toBeTruthy();
  });

  it('keeps Master Quartermaster within the largest storage the town can build', () => {
    const maxed = { buildings: { armory: 3, garage: BUILDING_BY_ID.garage.upgrades.length } };
    expect(QUARTERMASTER.quantity).toBeLessThanOrEqual(bonusCapacity(maxed));
    expect(QUARTERMASTER.powers).toBeLessThanOrEqual(POWERS.length);
  });

  it('requires an honours decision for every settlement, town currency and monument site', () => {
    const measures = HONOURS.definitions.map((rank) => rank.measure);
    const settlements = new Set(
      [...BUILDINGS, ...PERSONAL_AREAS].map((entry) => entry.settlement ?? 'valley'),
    );
    for (const id of settlements)
      expect(measures.some((m) => m.settlement === id) !== !!NON_SETTLEMENT_HONOURS[id], id).toBe(
        true,
      );
    const resources = new Set([
      ...TOWN_CURRENCIES,
      ...Object.keys(createTown())
        .filter((key) => key.endsWith('Earned'))
        .map((key) => key.slice(0, -6)),
    ]);
    for (const id of resources)
      expect(measures.some((m) => m.resource === id) !== !!NON_RESOURCE_HONOURS[id], id).toBe(true);
    for (const { id } of PERSONAL_AREAS)
      expect(
        measures.some((m) => m.area === id || m.areas?.includes(id)) !== !!NON_MONUMENT_HONOURS[id],
        id,
      ).toBe(true);
    for (const id of HIDDEN_FIND_IDS)
      expect(measures.some((m) => m.finds?.includes(id)) !== !!NON_FIND_HONOURS[id], id).toBe(true);
    // New Moon buildings must not be hidden behind the settlement's existing coverage.
    for (const building of BUILDINGS.filter((b) => b.settlement === 'moon'))
      expect(
        measures.some((m) => m.buildings?.includes(building.id)),
        building.id,
      ).toBe(true);
  });

  it('keeps the generated level element index in step with the level definitions', () => {
    const live = Object.fromEntries(
      generateLevelConfigs()
        .map((level) => [String(level.id), levelElements(level)])
        .filter(([, elements]) => Object.keys(elements).length),
    );
    expect(honourLevels).toEqual(live);
    expect(levelHonourElements(247)).toEqual({ lanterns: 2 });
    const lanterns = Object.entries(live).filter(([, { lanterns }]) => lanterns);
    const levels = lanterns.map(([id]) => Number(id));
    const pieces = lanterns.reduce((sum, [, { lanterns }]) => sum + lanterns, 0);
    const chapters = [levels[0], levels.at(-1)].map((id) => Math.ceil(id / LEVELS_PER_CHAPTER));
    expect(elementLevels('lanterns')).toEqual({ levels, pieces, chapters });
  });

  it('sets mine silver within one campaign and the top rank near one and a half campaigns', () => {
    // Shipped goals never move. A top rank is set at 1.3–1.7 campaigns; as later levels grow
    // the campaign it may drift down, and once it no longer asks for more than 1.2 campaigns
    // the family gets a new rank at the end (docs/honours.md, "Mine families and longer
    // campaigns").
    for (const element of MINE_ELEMENTS) {
      const perCampaign = elementLevels(element.id).pieces;
      const [bronze, silver, gold] = element.goals;
      const top = element.starlight ?? element.diamond ?? { goal: gold, since: element.since ?? 1 };
      expect(bronze, element.id).toBeLessThan(silver);
      expect(silver, element.id).toBeLessThanOrEqual(perCampaign);
      if (element.diamond) expect(element.diamond.goal, element.id).toBeGreaterThan(gold);
      if (element.starlight)
        expect(element.starlight.goal, element.id).toBeGreaterThan(element.diamond.goal);
      expect(top.goal / perCampaign, element.id).toBeGreaterThan(1.2);
      expect(top.goal / perCampaign, element.id).toBeLessThan(1.7);
      if (top.since === HONOURS_VERSION)
        expect(
          top.goal / perCampaign,
          `${element.id} is set at 1.3 campaigns or more`,
        ).toBeGreaterThanOrEqual(1.3);
    }
  });

  it('words a goal of one in the singular, on its rank, its popup and its progress', () => {
    for (const { id, goal, requirement, popup, progressText } of HONOURS.definitions) {
      if (goal !== 1) continue;
      for (const text of [requirement, popup]) expect(text, id).not.toContain('{goal}');
      // "0 / 1 building level", "0 / 1 niveau de bâtiment": no plural word after the goal.
      for (const text of [progressText, fr[progressText]].filter(Boolean))
        expect(text, id).not.toMatch(/\{goal\}.*[^s][sx](?!\p{L})/u);
    }
  });

  it('translates every honour name, requirement, popup and progress line', () => {
    const strings = HONOURS.definitions.flatMap((rank) =>
      [rank.name, rank.requirement, rank.popup, rank.progressText].filter(Boolean),
    );
    const params = HONOURS.definitions.flatMap((rank) =>
      Object.values(rank.params()).filter((value) => typeof value === 'string'),
    );
    const labels = MINE_ELEMENTS.map((element) => element.label);
    for (const text of [...strings, ...params, ...labels]) expect(fr[text], text).toBeTruthy();
  });
});

describe('Measures', () => {
  it('counts completed Moon building levels, the optional pad and lifetime currency independently of gems', () => {
    const moon = town({
      buildings: {
        ribbonLanding: 3,
        settlerDomes: 3,
        craterIceWell: 3,
        earthlightGreenhouse: 3,
        willowkinDome: 3,
      },
      projects: { roverBarn: { level: 3 } },
      moonstonesEarned: 60,
      moonstones: 0,
    });
    expect(added({ town: moon })).toEqual(
      expect.arrayContaining([
        'new-hollow-bronze',
        'new-hollow-silver',
        'moonstone-reserve-bronze',
        'moonstone-reserve-silver',
      ]),
    );
    expect(added({ town: moon })).not.toContain('new-hollow-gold');
    expect(added({ town: moon })).not.toContain('saucer-welcome-bronze');
    expect(added({ town: moon })).not.toContain('gem-moonstone-bronze');
    expect(added({ town: town({ buildings: { saucerPad: 1 } }) })).toContain(
      'saucer-welcome-bronze',
    );
    expect(added({ town: town({ moonstones: 1000, moonstonesEarned: 9 }) })).not.toContain(
      'moonstone-reserve-bronze',
    );
    for (const value of [-1, NaN, '180', 1.5])
      expect(added({ town: town({ moonstonesEarned: value }) })).not.toContain(
        'moonstone-reserve-bronze',
      );
  });

  it('sponsors every monument site with valid choices while preserving Monument Square’s shipped meaning', () => {
    const commissions = new Set(COMMISSIONS.map(({ site }) => site));
    for (const area of PERSONAL_AREAS.filter(({ id }) => !NON_MONUMENT_HONOURS[id])) {
      // A commission counts for Commissioner and never for Landmark Patron's fixed list.
      // A later commission only counts toward the later ranks whose own list names it.
      const ranks = commissions.has(area.id)
        ? HONOURS.familyById.commissioner.ranks.filter((rank) =>
            rank.measure.areas.includes(area.id),
          )
        : ['landmark-patron-bronze', 'two-horizons-bronze']
            .map((id) => HONOURS.byId[id])
            .filter((rank) => rank.measure.areas.includes(area.id));
      const other = commissions.has(area.id) ? 'landmark-patron-bronze' : 'commissioner-bronze';
      const t = town({ personalisation: { areas: { [area.id]: [area.choices[0]] } } });
      const ids = added({ town: t });
      expect(ranks.length, area.id).toBeGreaterThan(0);
      for (const rank of ranks) expect(rank.progress(state({ town: t })).value, rank.id).toBe(1);
      if (ranks[0].goal === 1) expect(ids, area.id).toContain(ranks[0].id);
      expect(ids, area.id).not.toContain(other);
      expect(ids.includes('monument-gold'), area.id).toBe(area.id === 'monument');
      t.personalisation.areas[area.id] = ['invented-design'];
      for (const rank of ranks) expect(rank.progress(state({ town: t })).value, rank.id).toBe(0);
    }
  });

  it('counts the five 1.3.0 commissions for gold and diamond, the shipped two for silver', () => {
    const sponsored = (...sites) =>
      town({
        personalisation: {
          areas: Object.fromEntries(
            sites.map((site) => [site, [PERSONAL_AREAS.find(({ id }) => id === site).choices[0]]]),
          ),
        },
      });
    // Three commissions without the Commons: gold, but silver's shipped pair is not complete.
    const three = added({
      town: sponsored('earthlight-conservatory', 'schoolyard-court', 'crew-yard'),
    });
    expect(three).toEqual(expect.arrayContaining(['commissioner-bronze', 'commissioner-gold']));
    expect(three).not.toContain('commissioner-silver');
    expect(three).not.toContain('commissioner-diamond');
    // A Moon commission alone counts only toward the later ranks.
    expect(added({ town: sponsored('crew-yard') })).not.toContain('commissioner-bronze');
    const all = sponsored(...COMMISSIONS.map(({ site }) => site));
    expect(added({ town: all })).toEqual(
      expect.arrayContaining(['commissioner-silver', 'commissioner-gold', 'commissioner-diamond']),
    );
    for (const id of ['commissioner-gold', 'commissioner-diamond']) {
      expect(HONOURS.byId[id].since).toBe(9);
      expect(HONOURS.byId[id].progress(state({ town: all })).value).toBe(5);
    }
  });

  it('counts commissions sponsored: one, then both of the shipped sites', () => {
    const both = town({
      personalisation: {
        areas: {
          'earthlight-conservatory': ['crystal-nursery'],
          'homecoming-commons': ['bandstand'],
        },
      },
    });
    expect(added({ town: both })).toEqual(
      expect.arrayContaining(['commissioner-bronze', 'commissioner-silver']),
    );
    expect(added({ town: both })).not.toContain('landmark-patron-bronze');
    expect(HONOURS.byId['commissioner-silver'].progress(state()).value).toBe(0);
  });

  it('counts fired trace pairs, sealed crossgrain and completed chord crystals', () => {
    const tiles = [
      ...Array.from({ length: 4 }, () => ({ signal: 'trace', signalHealth: 1 })),
      ...Array.from({ length: 3 }, () => ({ signal: 'crossgrain', signalHealth: 2 })),
      ...Array.from({ length: 2 }, () => ({ signal: 'chord', signalHealth: 3 })),
      { signal: 'lantern' },
    ];
    expect(levelElements({ tiles })).toMatchObject({ traceTwins: 2, crossgrain: 3, chords: 2 });
    // Continuous play credits a pair once both stamps have gone.
    const config = { tiles };
    const rest = (gone) =>
      tiles.map((tile, index) => (gone.includes(index) ? { ...tile, signalHealth: 0 } : tile));
    expect(consumedElements(config, { tiles: rest([0]) }).traceTwins).toBeUndefined();
    expect(consumedElements(config, { tiles: rest([0, 1]) }).traceTwins).toBe(1);
    const honours = creditRun(createHonours(), { mine: { traceTwins: 1, chords: 3 } });
    expect(added({ honours })).toEqual(
      expect.arrayContaining(['mine-trace-twins-bronze', 'mine-chords-bronze']),
    );
    expect(added({ honours })).not.toContain('mine-crossgrain-bronze');
    expect(HONOURS.byId['mine-trace-twins-bronze']).toMatchObject({
      requirement: 'Fire a pair of trace twins.',
      popup: 'A pair of trace twins fired',
    });
    expect(HONOURS.byId['mine-trace-twins-silver'].requirement).toBe(
      'Fire {goal} pairs of trace twins.',
    );
  });

  it('places Far Seam Prospector on the last levels of chapters 92, 97 and 101', () => {
    expect(LEVEL_COUNT).toBeGreaterThanOrEqual(606);
    const finale = (chapter) => Math.max(...chapterLevelIds(chapter - 1));
    expect(ranks('far-seam').map((id) => HONOURS.byId[id].goal)).toEqual([
      finale(92),
      finale(97),
      finale(101),
    ]);
    const levels = new Map(generateLevelConfigs().map((level) => [level.id, level]));
    for (const id of [552, 582, 606]) expect(levels.get(id), `level ${id}`).toBeTruthy();
    // A replayed normal victory on the real level records it, and the milestone follows.
    expect(added({ records: { 606: { score: getLevelStarTarget(606, null), stars: 3 } } })).toEqual(
      expect.arrayContaining(['far-seam-bronze', 'far-seam-silver', 'far-seam-gold']),
    );
  });

  it('reaches Far Seam Prospector at fixed levels, never "all levels"', () => {
    const done = (...ids) => Object.fromEntries(ids.map((id) => [id, { score: 1000, stars: 1 }]));
    expect(added({ records: done(1, 551) })).not.toContain('far-seam-bronze');
    expect(added({ records: done(552) })).toContain('far-seam-bronze');
    expect(added({ records: done(582) })).toEqual(
      expect.arrayContaining(['far-seam-bronze', 'far-seam-silver']),
    );
    expect(added({ records: done(606) })).toContain('far-seam-gold');
    for (const records of [{ 606: null }, { '0606': { score: 1 } }, { 'level-606': { score: 1 } }])
      expect(added({ records }), JSON.stringify(records)).not.toContain('far-seam-bronze');
    expect(HONOURS.byId['far-seam-gold'].progress(state({ records: done(560) })).value).toBe(560);
    expect(ranks('far-seam').map((id) => HONOURS.byId[id].goal)).toEqual([552, 582, 606]);
  });

  it('places Starway Prospector on the finales of chapters 103, 109 and 115', () => {
    const finale = (chapter) => Math.max(...chapterLevelIds(chapter - 1));
    expect(ranks('starway').map((id) => HONOURS.byId[id].goal)).toEqual([
      finale(103),
      finale(109),
      finale(115),
    ]);
    const done = (id) => added({ records: { [id]: { score: 1000, stars: 1 } } });
    expect(done(606)).not.toContain('starway-bronze');
    expect(done(618)).toContain('starway-bronze');
    expect(done(653)).not.toContain('starway-silver');
    expect(done(690)).toEqual(
      expect.arrayContaining(['far-seam-gold', 'starway-silver', 'starway-gold']),
    );
  });

  it('counts the hidden finds the owner found in their own town, once each', () => {
    const found = (fields) => town(fields);
    const run = (id) => hiddenFindFields(id).run;
    expect(added({ town: found({ [run('wanderers')]: 912 }) })).toContain('keen-eye-bronze');
    expect(added({ town: found({ [run('helmet')]: 3 }) })).toContain('keen-eye-bronze');
    const both = found({ [run('helmet')]: 3, [run('wanderers')]: 912 });
    expect(added({ town: both })).toEqual(
      expect.arrayContaining(['keen-eye-bronze', 'keen-eye-silver']),
    );
    // A find made while visiting another town, an unknown find or a malformed run is not
    // a find in this town.
    for (const fields of [
      { [hiddenFindFields('wanderers').visitAt]: 1_700_000_000_000 },
      { [run('wanderers')]: 0 },
      { [run('wanderers')]: -4 },
      { [run('wanderers')]: '912' },
      { [run('wanderers')]: 1.5 },
      { [run('unicorn')]: 12 },
    ])
      expect(added({ town: found(fields) }), JSON.stringify(fields)).not.toContain(
        'keen-eye-bronze',
      );
    const catalog = buildHonourCatalog(
      honourFamilies().map((family) =>
        family.id === 'keen-eye'
          ? { ...family, measure: { kind: 'found', finds: ['helmet', 'unicorn'] } }
          : family,
      ),
    );
    expect(
      catalog.byId['keen-eye-silver'].progress(
        state({ town: found({ helmetRun: 3, unicornRun: 5 }) }),
      ).value,
    ).toBe(1);
  });

  it('credits continuous collection cumulatively with version 2 mastery and leaves completion measures untouched', () => {
    const claim = { gems: { ruby: 500 }, fusions: { 'bomb+cross': 1 }, mine: { relics: 10 } };
    let honours = creditContinuous(createHonours(), null, claim, 1, 25000);
    honours = creditContinuous(honours, claim, claim, 1, 25000);
    expect(honours.counts.gems.ruby).toBe(500);
    expect(honours.counts.mine.relics).toBe(10);
    expect(honours.counts.continuousGems).toBe(500);
    const ids = added({ honours });
    expect(ids).toEqual(
      expect.arrayContaining([
        'gem-ruby-bronze',
        'fusion-bronze',
        'mine-relics-bronze',
        'continuous-score-bronze',
      ]),
    );
    expect(ids.some((id) => /^(stars|ages|score)-/.test(id))).toBe(false);
    for (const family of HONOURS.families.filter((f) => /^(gem-|mine-|fusion$)/.test(f.id)))
      for (const rank of family.ranks) expect(rank.version).toBe(2);
    const legacy = earned(['gem-ruby-bronze']);
    const result = evaluateHonours(state({ honours: legacy }));
    expect(result.honours.earned['gem-ruby-bronze']).toEqual(legacy.earned['gem-ruby-bronze']);
    expect(result.honours.earned['gem-ruby-bronze'].version).toBe(1);
  });

  it('counts partial mine consumption once and excludes recovery pieces', () => {
    const config = {
      board: [{ type: 'relic' }],
      tiles: [
        { signal: 'lantern', signalHealth: 1 },
        { bonusOnly: true, health: 2 },
      ],
      oreOrders: [{ target: 3 }],
    };
    const tally = createRunTally();
    expect(consumedElements(config, { board: [], tiles: [], oreOrders: [] })).toEqual({
      relics: 1,
      lanterns: 1,
      oreOrders: 1,
      gates: 1,
    });
    tallyContinuousMine(tally, config, config.board, config.tiles, [{ target: 3, progress: 0 }]);
    expect(tally.mine).toEqual({});
    const tiles = [
      { signal: 'lantern', signalHealth: 0 },
      { bonusOnly: true, health: 1 },
    ];
    tallyContinuousMine(tally, config, [], tiles, [{ target: 3, progress: 3 }]);
    expect(tally.mine).toEqual({ relics: 1, lanterns: 1, oreOrders: 1 });
    tiles[1].health = 0;
    tallyContinuousMine(tally, config, [], tiles, [{ target: 3, progress: 3 }], { recovery: true });
    tallyContinuousMine(tally, config, [], tiles, [{ target: 3, progress: 3 }]);
    expect(tally.mine.gates).toBeUndefined();
  });
  it('counts three-star puzzles for the stars ladder', () => {
    expect(added({ records: stars(24) })).toEqual([]);
    expect(added({ records: stars(25) })).toEqual(['stars-bronze']);
    expect(added({ records: stars(149) })).not.toContain('stars-silver');
    expect(added({ records: stars(150) })).toContain('stars-silver');
    expect(added({ records: stars(400, 2) })).toEqual([]);
  });

  it('awards score ranks from level 37 at exactly their multiple of the target', () => {
    const id = SCORE_FROM_LEVEL;
    const at = (multiple, level = id) => ({
      records: { [level]: { score: multiple * target(level), stars: 2 } },
    });
    expect(added(at(1.5))).toEqual(['score-bronze']);
    expect(added({ records: { [id]: { score: 2.5 * target(id) - 1, stars: 2 } } })).toEqual([
      'score-bronze',
    ]);
    expect(evaluateHonours(state(at(2.5))).honours.earned['score-silver'].evidence).toEqual({
      levelId: id,
      score: 2.5 * target(id),
      target: target(id),
    });
    // One point short of gold, then exactly gold.
    const short = { records: { [id]: { score: 3 * target(id) - 1, stars: 3 } } };
    expect(added(short)).toEqual(['score-bronze', 'score-silver']);
    expect(added(at(3))).toEqual(['score-bronze', 'score-silver', 'score-gold']);
    expect(added(at(10, id - 1))).toEqual([]);
    // A level past the campaign has no star target, so it never counts.
    const beyond = LEVEL_COUNT + 1;
    expect(
      bestScoreRun({ [beyond]: { score: 1e9, stars: 3 } }, SCORE_FROM_LEVEL, beyond),
    ).toBeNull();
  });

  it('announces only the highest new rank of a family', () => {
    const { honours, added: ids } = evaluateHonours(
      state({ records: { 200: { score: 3 * target(200), stars: 3 } } }),
    );
    expect(ids).toEqual(expect.arrayContaining(['score-bronze', 'score-silver', 'score-gold']));
    const score = pendingAnnouncements(honours).filter(
      (entry) => entry.definition.family === 'score',
    );
    expect(score.map((entry) => entry.id)).toEqual(['score-gold']);
  });

  it('counts eras in two steps each: reached, then completed', () => {
    expect(eraStep('frontier')).toBe(0);
    expect(eraStep('industrial')).toBe(4);
    expect(eraStep('industrial', true)).toBe(5);
    expect(eraStep('starlight')).toBe(-1);
    expect(added({ town: town({ era: 'frontier' }) })).toEqual([]);
    expect(added({ town: town({ era: 'river-rail' }) })).toEqual(['ages-bronze']);
    expect(added({ town: town({ era: 'contemporary' }) })).toEqual(['ages-bronze', 'ages-silver']);
    // Reaching the last era is not completing it.
    expect(added({ town: town({ era: 'riverlight' }) })).toEqual(['ages-bronze', 'ages-silver']);
  });

  it('counts fusions by kind: one, every listed kind, then a hundred', () => {
    const fused = (fusions) => added({ honours: creditRun(createHonours(), { fusions }) });
    expect(fused({ 'bomb+cross': 1 })).toEqual(['fusion-bronze']);
    const everyKind = Object.fromEntries(FUSION_MASTER_KEYS.map((key) => [key, 1]));
    expect(fused(everyKind)).toEqual(['fusion-bronze', 'fusion-silver']);
    expect(fused({ 'bomb+bomb': 299 })).toEqual(['fusion-bronze']);
    expect(fused({ 'bomb+bomb': 300 })).toEqual(['fusion-bronze', 'fusion-gold']);
  });

  it('counts gems, mine elements, forge collections and protected incidents', () => {
    let honours = creditRun(createHonours(), {
      gems: { ruby: GEM_GOALS.ruby[1] },
      mine: { lanterns: MINE_ELEMENTS.find((element) => element.id === 'lanterns').goals[0] },
    });
    for (let i = 0; i < 5; i++)
      honours = creditCounter(creditCounter(honours, 'forge'), 'guardian');
    expect(added({ honours })).toEqual([
      'gem-ruby-bronze',
      'gem-ruby-silver',
      'mine-lanterns-bronze',
      'guardian-bronze',
      'forge-bronze',
    ]);
  });

  it('needs five powers held at 26 at the same time, and spending never revokes it', () => {
    expect(added({ powers: powers(QUARTERMASTER.quantity, QUARTERMASTER.powers - 1) })).toEqual([]);
    expect(added({ powers: powers(QUARTERMASTER.quantity - 1) })).toEqual([]);
    const full = evaluateHonours(state({ powers: powers(QUARTERMASTER.quantity) }));
    expect(full.added).toEqual(['quartermaster-gold']);
    const spent = evaluateHonours(state({ powers: powers(0), honours: full.honours }));
    expect(spent.honours.earned['quartermaster-gold']).toBeTruthy();
  });

  it('ranks the server’s social counts and keeps the highest of each', () => {
    let honours = recordSocial(createHonours(), { visitors: 4, travels: 5 });
    expect(recordSocial(honours, { visitors: 3, travels: 'many' })).toBeNull();
    expect(added({ honours })).toEqual(['visitors-bronze', 'explorer-bronze']);
    honours = recordSocial(honours, { visitors: 15, travels: 30 });
    expect(added({ honours })).toEqual([
      'visitors-bronze',
      'visitors-silver',
      'visitors-gold',
      'explorer-bronze',
      'explorer-silver',
      'explorer-gold',
    ]);
    expect(
      mergeHonours(recordSocial(createHonours(), { visitors: 9 }), honours).counts,
    ).toMatchObject({ visitors: 15, travels: 30 });
  });
});

describe('Run tallies', () => {
  it('counts each committed gem and every real fusion, never the rescue sweep', () => {
    const tally = tallySteps(createRunTally(), [
      {
        collectedJewels: [{ type: 'ruby' }, { type: 'ruby' }, { type: 'relic' }],
        bonusFusion: { key: 'bomb+cross' },
      },
      { collectedJewels: [{ type: 'topaz' }], bonusFusion: { key: 'bomb+cross' } },
      { collectedJewels: [], bonusFusion: { targets: [1, 2] } },
    ]);
    expect(tally).toEqual({ gems: { ruby: 2, topaz: 1 }, fusions: { 'bomb+cross': 2 } });
    const sweep = tallySteps(createRunTally(), [{ collectedJewels: [{ type: 'ruby' }] }], {
      recovery: true,
    });
    expect(sweep.gems).toEqual({});
  });

  it('claims only gems and known fusions in the victory receipt; mine elements stay server-side', () => {
    expect(
      runClaim({
        gems: { ruby: 3, opal: -1 },
        fusions: { 'bomb+cross': 1, constructor: 4 },
        mine: { relics: 2 },
      }),
    ).toEqual({ gems: { ruby: 3 }, fusions: { 'bomb+cross': 1 } });
  });
});

describe('Backfill and seeds', () => {
  const protectedIncident = {
    id: 1,
    outcome: 'protected',
    loss: 0,
    seen: true,
  };

  it('seeds forge and guardian from what the save proves, nothing else', () => {
    const seeded = seedCounts(
      createHonours(),
      town({
        lastCollections: { blacksmith: 5 },
        events: { 'dusty-trail-visitors': protectedIncident },
      }),
    );
    expect(seeded.counts).toMatchObject({ forge: 1, guardian: 1, gems: {}, mine: {} });
    const unseen = town({
      events: { 'dusty-trail-visitors': { ...protectedIncident, seen: false } },
    });
    expect(seedCounts(createHonours(), unseen).counts.guardian).toBe(0);
    const harmless = town({
      events: { 'dusty-trail-visitors': { ...protectedIncident, outcome: 'harmless' } },
    });
    expect(seedCounts(createHonours(), harmless).counts.guardian).toBe(0);
    // Seeds never lower a count.
    const many = creditCounter(creditCounter(createHonours(), 'forge'), 'forge');
    expect(seedCounts(many, town({ lastCollections: { blacksmith: 5 } })).counts.forge).toBe(2);
  });

  it('earns what an older save proves with an unknown date, once per generation', () => {
    const honours = backfillHonours(
      state({
        records: stars(25),
        town: town({ era: 'industrial', lastCollections: { blacksmith: 5 } }),
        honours: { ...createHonours(), backfilled: 0 },
      }),
    );
    expect(Object.keys(honours.earned)).toEqual(['stars-bronze', 'ages-bronze']);
    expect(honours.counts.forge).toBe(1);
    expect(honours.earned['ages-bronze']).toMatchObject({ at: null, backfilled: true });
    expect(honours.backfilled).toBe(HONOURS_VERSION);
    expect(backfillHonours(state({ records: stars(3), honours }))).toEqual(honours);
  });
});

describe('Saved honours', () => {
  it('normalizes bounded values and preserves unknown future honours', () => {
    const honours = normalizeHonours({
      earned: { 'future-honour': { at: 5, seen: true }, 'Bad Id!': {}, 'stars-bronze': 7 },
      counts: {
        gems: { ruby: 4, sapphire: -1 },
        fusions: { 'bomb+cross': 2, 'no way': 1 },
        forge: 2.5,
        mine: { lanterns: 3 },
        guardian: 1,
      },
      showcase: ['a', 'b', 'c', 'd'],
      seenGeneration: -2,
    });
    expect(Object.keys(honours.earned)).toEqual(['future-honour']);
    expect(honours.counts).toEqual({
      ...createHonours().counts,
      gems: { ruby: 4 },
      mine: { lanterns: 3 },
      fusions: { 'bomb+cross': 2 },
      forge: 0,
      guardian: 1,
      visitors: 0,
      travels: 0,
    });
    expect(Object.keys(honours.counts)).toEqual(Object.keys(COUNTERS));
    expect(honours.showcase).toHaveLength(SHOWCASE_SLOTS);
    expect(honours.seenGeneration).toBe(0);
  });

  it('merges two copies of a town without summing counts or losing honours', () => {
    const a = creditRun(earned(['stars-bronze'], 200), {
      gems: { ruby: 10 },
      fusions: { 'bomb+bomb': 1 },
    });
    const b = creditRun(earned(['stars-bronze', 'mine-lanterns-bronze'], 100), {
      gems: { ruby: 7 },
      fusions: { 'cross+cross': 2 },
    });
    const merged = mergeHonours(a, b);
    expect(merged.counts.gems.ruby).toBe(10);
    expect(merged.counts.fusions).toEqual({ 'bomb+bomb': 1, 'cross+cross': 2 });
    expect(merged.earned['stars-bronze'].at).toBe(100);
    expect(Object.keys(merged.earned).sort()).toEqual(['mine-lanterns-bronze', 'stars-bronze']);
    expect(mergeHonours(merged, merged)).toEqual(merged);
  });

  it('keeps a cleared showcase and falls back only when a copy has none', () => {
    const chosen = { ...createHonours(), showcase: ['stars'] };
    expect(mergeHonours({ ...createHonours(), showcase: [] }, chosen).showcase).toEqual([]);
    const { showcase, ...older } = createHonours();
    expect(showcase).toEqual([]);
    expect(mergeHonours(older, chosen).showcase).toEqual(['stars']);
    expect(mergeHonours(undefined, chosen).showcase).toEqual(['stars']);
  });

  it('publishes only earned honours, dates, score evidence and the showcase', () => {
    const honours = normalizeHonours({
      earned: {
        'score-silver': { at: 9, evidence: { levelId: 40, score: 5, target: 2 } },
        'ages-bronze': { at: 3, evidence: { era: 'industrial' } },
        'from-the-future': { at: 1 },
      },
      counts: { gems: { ruby: 99 } },
    });
    honours.showcase = validShowcase(['score', 'mine-lanterns', 'ages'], honours);
    expect(publicHonours(honours)).toEqual({
      version: HONOURS_VERSION,
      earned: {
        'score-silver': { at: 9, evidence: { levelId: 40, score: 5, target: 2 } },
        'ages-bronze': { at: 3 },
      },
      showcase: ['score', 'ages'],
    });
  });

  it('shows Mine, Town and Friends tabs with earned families first', () => {
    const [mine, townTab, friends] = honourCollection(
      state({ honours: earned(['gem-moonstone-silver']) }),
    );
    expect([mine.id, townTab.id, friends.id]).toEqual(['mine', 'town', 'friends']);
    expect(mine.families[0]).toMatchObject({
      id: 'gem-moonstone',
      earned: { id: 'gem-moonstone-silver' },
      next: { definition: { id: 'gem-moonstone-gold' } },
    });
    expect(mine).toMatchObject({ earned: 1, fresh: 1 });
    expect(townTab.families.map((family) => family.id)).toEqual([
      'ages',
      'guardian',
      'forge',
      'quartermaster',
      'monument',
      'new-hollow',
      'outer-ring',
      'far-rim',
      'starward-passage',
      'returning-spring',
      'saucer-welcome',
      'moonstone-reserve',
      'landmark-patron',
      'two-horizons',
      'commissioner',
      'keen-eye',
    ]);
    expect(friends.families.map((family) => family.id)).toEqual(['visitors', 'explorer']);
  });

  it('names a skipped rank as the next goal once every higher rank is earned', () => {
    // 300 fusions can come before six different kinds: gold is held without silver.
    const view = (ids) =>
      honourCollection(
        state({ honours: { ...creditRun(earned(ids), { fusions: { 'bomb+bomb': 300 } }) } }),
      )
        .flatMap((tab) => tab.families)
        .find((family) => family.id === 'fusion');
    expect(view(['fusion-bronze', 'fusion-gold'])).toMatchObject({
      earned: { id: 'fusion-gold' },
      next: { definition: { id: 'fusion-silver' }, progress: { value: 1, goal: 6 } },
    });
    expect(view(['fusion-bronze', 'fusion-silver', 'fusion-gold']).next).toBe(null);
  });
});

describe('Extending the registry with later content', () => {
  // A later update: Diamond for the stars ladder and a new era for Through the Ages.
  const starlight = { id: 'starlight', label: 'Starlight Age', enabled: true };
  const eras = [...ERAS, starlight];
  const later = buildHonourCatalog(
    honourFamilies({ eras }).map((family) => {
      if (family.id === 'stars')
        return { ...family, ranks: [...family.ranks, { metal: 'diamond', goal: 500, since: 2 }] };
      // Through the Ages shipped its diamond with Twin Hollows; a ladder without one
      // still shows how a later era rank joins it.
      if (family.id === 'ages' && !family.ranks.some((rank) => rank.metal === 'diamond'))
        return {
          ...family,
          ranks: [
            ...family.ranks,
            {
              metal: 'diamond',
              goal: eraStep('starlight', true, eras),
              measure: { kind: 'era', era: 'starlight', complete: true },
              params: { era: starlight.label },
              since: 2,
            },
          ],
        };
      return family;
    }),
    { eras, levelCount: LEVEL_COUNT + 120 },
  );

  it('keeps every shipped rank and its goal exactly as it was', () => {
    for (const rank of HONOURS.definitions)
      expect(later.byId[rank.id], rank.id).toMatchObject({
        goal: rank.goal,
        measure: rank.measure,
        metal: rank.metal,
        rank: rank.rank,
      });
    expect(ranks('stars', later).at(-1)).toBe('stars-diamond');
  });

  it('keeps earned honours and marks the new rank until the player has looked', () => {
    const goldHolder = evaluateHonours(state({ records: stars(350) })).honours;
    expect(goldHolder.earned['stars-gold']).toBeTruthy();
    const view = (seenGeneration) =>
      honourCollection(
        state({ records: stars(350), honours: { ...goldHolder, seenGeneration } }),
        later,
      )[0].families.find((family) => family.id === 'stars');
    expect(view(1)).toMatchObject({
      earned: { id: 'stars-gold' },
      newRank: true,
      next: { definition: { id: 'stars-diamond' }, progress: { value: 350, goal: 500 } },
    });
    expect(view(2).newRank).toBe(false);
    const diamond = evaluateHonours(state({ records: stars(500), honours: goldHolder }), {
      catalog: later,
    });
    expect(diamond.added).toEqual(['stars-diamond']);
    expect(diamond.honours.earned['stars-gold']).toEqual(goldHolder.earned['stars-gold']);
  });

  it('leaves a gem without calibrated goals known but impossible to earn or list', () => {
    const opal = buildHonourCatalog(honourFamilies({ gemTypes: [...GEM_TYPES, 'opal'] }));
    expect(opal.familyById['gem-opal'].ranks).toEqual([]);
    const honours = creditRun(createHonours(), { gems: { opal: 1e6 } });
    expect(evaluateHonours(state({ honours }), { catalog: opal }).added).toEqual([]);
    const listed = (catalog) => honourCollection(state(), catalog).map((tab) => tab.total);
    expect(listed(opal)).toEqual(listed(HONOURS));
  });
});

describe('Campaign store honours state', () => {
  let saved;
  beforeEach(() => {
    saved = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    });
    setActivePinia(createPinia());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('finds nothing for a name every object inherits, in an edited save too', () => {
    const honours = { ...earned(['stars-bronze', 'constructor']), showcase: ['constructor'] };
    expect(validShowcase(['constructor', 'stars'], honours)).toEqual(['stars']);
    expect(publicHonours(honours)).toMatchObject({ showcase: [] });
    expect(Object.keys(publicHonours(honours).earned)).toEqual(['stars-bronze']);
    expect(pendingAnnouncements(honours).map(({ id }) => id)).toEqual(['stars-bronze']);
  });

  it('saves honours with the profile and accepts only earned families in the showcase', () => {
    const campaign = useCampaignStore();
    campaign.honours = { ...earned(['score-silver']), seenGeneration: 0 };
    expect(campaign.setHonourShowcase(['score', 'mine-lanterns', 'score'])).toBe(true);
    expect(campaign.honours.showcase).toEqual(['score']);
    expect(campaign.markHonoursSeen()).toBe(true);
    expect(campaign.honours.earned['score-silver'].seen).toBe(true);
    expect(campaign.honours.seenGeneration).toBe(HONOURS_VERSION);
    expect(campaign.markHonoursSeen()).toBe(false);
    expect(JSON.parse(saved.get(SAVE_KEY)).honours.showcase).toEqual(['score']);
    campaign.reloadLocal();
    expect(campaign.honours.showcase).toEqual(['score']);
    expect(campaign.honours.earned['score-silver'].seen).toBe(true);
  });

  it('keeps a showcased honour of a newer version when this one edits the showcase', () => {
    const campaign = useCampaignStore();
    const showing = (showcase) => {
      campaign.honours = { ...earned(['stars-bronze', 'score-silver', 'comet-gold']), showcase };
    };
    // The editor lists the families this version knows, so it saves without the other one.
    showing(['comet', 'stars']);
    campaign.setHonourShowcase(['stars', 'score']);
    expect(campaign.honours.showcase).toEqual(['comet', 'stars', 'score']);
    campaign.setHonourShowcase(['score', 'stars']);
    expect(campaign.honours.showcase).toEqual(['comet', 'score', 'stars']);
    campaign.setHonourShowcase([]);
    expect(campaign.honours.showcase).toEqual(['comet']);
    // A later player distinction too, but never beside the one chosen here.
    showing(['stars', 'player-later']);
    campaign.setHonourShowcase(['score', 'stars']);
    expect(campaign.honours.showcase).toEqual(['score', 'player-later', 'stars']);
    campaign.setHonourShowcase(['player-alpha', 'stars'], { 'player-alpha': { at: 1 } });
    expect(campaign.honours.showcase).toEqual(['player-alpha', 'stars']);
    // Three choices made here fill the showcase; an unearned unknown ID is not kept.
    campaign.honours = { ...earned(['stars-bronze', 'score-silver', 'ages-bronze', 'comet-gold']) };
    campaign.honours.showcase = ['comet'];
    campaign.setHonourShowcase(['stars', 'score', 'ages']);
    expect(campaign.honours.showcase).toEqual(['stars', 'score', 'ages']);
    showing(['nebula', 'stars']);
    campaign.setHonourShowcase(['stars']);
    expect(campaign.honours.showcase).toEqual(['stars']);
    // An earned ID without a metal names no family.
    campaign.honours = { ...earned(['stars-bronze', 'comets']), showcase: ['comet', 'stars'] };
    campaign.setHonourShowcase(['stars']);
    expect(campaign.honours.showcase).toEqual(['stars']);
    // Part of a known family's ID is not a later family.
    for (const id of ['gem', 'new', 'mine']) {
      campaign.honours = {
        ...earned(['stars-bronze', 'gem-ruby-bronze', 'new-hollow-bronze', 'mine-relics-gold']),
        showcase: [id, 'stars'],
      };
      campaign.setHonourShowcase(['stars']);
      expect(campaign.honours.showcase, id).toEqual(['stars']);
    }
  });

  it('records the guestbook’s social counts', () => {
    const campaign = useCampaignStore();
    expect(campaign.recordTownSocial({ visitors: 5, travels: 2 })).toBe(true);
    expect(campaign.recordTownSocial({ visitors: 2 })).toBe(false);
    expect(campaign.honours.counts).toMatchObject({ visitors: 5, travels: 2 });
    expect(Object.keys(campaign.honours.earned)).toEqual(['visitors-bronze', 'visitors-silver']);
  });
});

describe('Honour presentation preferences and navigation', () => {
  let saved;
  beforeEach(() => {
    saved = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
    });
    setActivePinia(createPinia());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the Full, Quiet or Off notice choice on this device only', () => {
    expect(useSettingsStore().honourNotices).toBe('full');
    useSettingsStore().setHonourNotices('quiet');
    useSettingsStore().setHonourNotices('loud');
    expect(HONOUR_NOTICE_MODES).toEqual(['full', 'quiet', 'off']);
    setActivePinia(createPinia());
    expect(useSettingsStore().honourNotices).toBe('quiet');
  });

  it('lets the popup open the collection and a detail open a filtered museum', () => {
    const navigation = useHonourNavigation();
    navigation.openCollection('mine-lanterns');
    navigation.openMuseumFor('mine-lanterns');
    expect(useHonourNavigation().requests).toEqual({
      collection: { familyId: 'mine-lanterns' },
      museum: { familyId: 'mine-lanterns' },
    });
    navigation.closeCollection();
    navigation.clearMuseumRequest();
    expect(navigation.requests).toEqual({ collection: null, museum: null });
  });
});

describe('First monument: one permanent distinction', () => {
  const monumentTown = (choice) =>
    town({ era: 'industrial', personalisation: { areas: { monument: [choice] } } });
  it('has exactly one rank and awards any of the five monuments', () => {
    expect(ranks('monument')).toEqual(['monument-gold']);
    for (const choice of PERSONAL_AREAS.find((area) => area.id === 'monument').choices) {
      expect(added({ town: monumentTown(choice) })).toContain('monument-gold');
    }
    for (const choice of [null, 'unknown', 'headframe']) {
      expect(added({ town: monumentTown(choice) })).not.toContain('monument-gold');
    }
    expect(added({ town: town() })).not.toContain('monument-gold');
  });
  it('keeps the original award when replaced or restored and never adds another tier', () => {
    const first = evaluateHonours(state({ town: monumentTown('founders-arch') }), { at: 123 });
    for (const choice of ['guardian', null]) {
      const next = evaluateHonours(state({ town: monumentTown(choice), honours: first.honours }), {
        at: 456,
      });
      expect(next.added).not.toContain('monument-gold');
      expect(next.honours.earned['monument-gold']).toEqual(first.honours.earned['monument-gold']);
    }
  });
  it('treats an unknown landmark parcel as zero progress', () => {
    const catalog = buildHonourCatalog(
      honourFamilies().map((family) =>
        family.id === 'monument'
          ? { ...family, measure: { kind: 'landmark', area: 'unknown' } }
          : family,
      ),
    );
    const view = state({ town: town({ personalisation: { areas: { unknown: ['guardian'] } } }) });
    expect(catalog.byId['monument-gold'].progress(view).value).toBe(0);
    expect(evaluateHonours(view, { catalog }).added).not.toContain('monument-gold');
  });
  it('catches up generation 7 saves with commissions and finds they already made', () => {
    const old = state({
      town: town({
        era: 'quiet-signal',
        helmetRun: 40,
        personalisation: { areas: { 'homecoming-commons': ['story-hall'] } },
      }),
      honours: { ...createHonours(), version: 7, backfilled: 7, seenGeneration: 7 },
    });
    const honours = backfillHonours(old);
    for (const id of ['commissioner-bronze', 'keen-eye-bronze'])
      expect(honours.earned[id], id).toMatchObject({ at: null, backfilled: true, version: 1 });
    expect(honours.earned['commissioner-silver']).toBeUndefined();
    const view = honourCollection(old)
      .find((tab) => tab.id === 'town')
      .families.filter((family) => ['commissioner', 'keen-eye'].includes(family.id));
    expect(view.map((family) => family.newRank)).toEqual([true, true]);
  });

  it('catches up generation 8 saves with three commissions once, showing gold as new', () => {
    const areas = {
      'earthlight-conservatory': ['crystal-nursery'],
      'homecoming-commons': ['story-hall'],
      'willowkin-glade': ['story-tree'],
    };
    const old = state({
      town: town({ era: 'hollow-rising', personalisation: { areas } }),
      honours: {
        ...createHonours(),
        version: 8,
        backfilled: 8,
        seenGeneration: 8,
        earned: Object.fromEntries(
          ['commissioner-bronze', 'commissioner-silver'].map((id) => [
            id,
            { at: 1, version: 1, evidence: {} },
          ]),
        ),
      },
    });
    const honours = backfillHonours(old);
    expect(honours.earned['commissioner-gold']).toMatchObject({ at: null, backfilled: true });
    expect(honours.earned['commissioner-diamond']).toBeUndefined();
    // Earned ranks keep what they were earned under.
    expect(honours.earned['commissioner-bronze']).toMatchObject({ at: 1, version: 1 });
    expect(honours.earned['commissioner-bronze'].backfilled).toBeFalsy();
    expect(backfillHonours({ ...old, honours })).toEqual(honours);
    const family = honourCollection(old)
      .find((tab) => tab.id === 'town')
      .families.find((entry) => entry.id === 'commissioner');
    expect(family.newRank).toBe(true);
  });

  it('catches up saves from the previous honour generation once', () => {
    const old = state({
      town: monumentTown('world-tree'),
      honours: { ...createHonours(), version: 1, backfilled: 1, seenGeneration: 1 },
    });
    const honours = backfillHonours(old);
    expect(honours.earned['monument-gold']).toMatchObject({
      at: null,
      backfilled: true,
      version: 1,
    });
    expect(honours.backfilled).toBe(HONOURS_VERSION);
    expect(backfillHonours({ ...old, honours })).toEqual(honours);
  });
});
