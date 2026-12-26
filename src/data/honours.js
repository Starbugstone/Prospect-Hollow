// Town Honours (issue #60): one registry of honour families, each a ladder of metal
// ranks (bronze → silver → gold → diamond → starlight, with later metals kept for
// future content). A shipped rank's goal is fixed: new levels, eras or bonuses add ranks or
// families at the end and never move an existing goal (see AGENTS.md). Earned
// honours are permanent and keep the requirement version they were earned under.
//
// Every rank declares what it measures as data ({ kind, ... }). The game evaluates
// those measures here and the server evaluates the same exported descriptors in
// backend/src/Honours.php, so both agree on what each honour needs.
import { GEM_TYPES } from '../game/engine/GemFactory';
import { FUSION_STYLES } from '../game/engine/BonusFusion';
import { isEraComplete } from '../game/town/TownEras';
import { LEVEL_COUNT } from './campaign';
import { ERAS } from './eras';
import { HIDDEN_FIND_IDS, hiddenFindFields } from './hiddenFinds';
import { OBSTACLES } from './obstacles';
import { isKnownDistinction, isPlayerDistinction } from './playerDistinctions';
import { wholeNumberOrZero } from './saveFormat';
import { getLevelStarTarget } from './starRating';
import { BANDIT_EVENT } from './town';
import { PERSONAL_AREAS } from './townLandmarks';

// The saved block's shape and the catch-up generation: saves from an older generation
// are re-evaluated once on load. It is not a requirement version (see `version` on a
// rank) and a new rank or family raises it so existing saves earn what they prove.
export const HONOURS_VERSION = 11;
// Ranks in ladder order. A family may stop early; new ranks only ever append.
export const RANK_METALS = Object.freeze(['bronze', 'silver', 'gold', 'diamond', 'starlight']);
const METAL_DIFFICULTY = Object.freeze({
  bronze: 'easy',
  silver: 'medium',
  gold: 'hard',
  diamond: 'hard',
  starlight: 'hard',
});
export const HONOUR_TABS = Object.freeze(['mine', 'town', 'friends']);
export const SHOWCASE_SLOTS = 3;
// Opening star targets are deliberately low, so score ranks count from the first level
// calibrated at the 35th percentile (docs/honours.md).
export const SCORE_FROM_LEVEL = 37;

// Lifetime counters, credited by completed puzzles, continuous collections and town actions. Maps count by key
// (gem type, mine element, fusion key); the server keeps its own copy of the same
// counters from the journal it replays (docs/honours.md, "Trust and offline play").
export const COUNTERS = Object.freeze({
  gems: 'map',
  mine: 'map',
  fusions: 'map',
  forge: 'number',
  guardian: 'number',
  continuousGems: 'number',
  continuousBest: 'number',
  continuousLevels: 'map',
  // Social counts come from the server: different signed-in players who visited this
  // town, and different players' villages visited from it.
  visitors: 'number',
  travels: 'number',
});

// ---------- Fixed goals (calibrated in docs/honours.md) ----------
// Lifetime gems collected in normal and continuous play: bronze, silver, gold.
export const GEM_GOALS = Object.freeze({
  ruby: [500, 10000, 25000],
  sapphire: [500, 10000, 25000],
  emerald: [500, 10000, 25000],
  topaz: [500, 6000, 16000],
  amethyst: [500, 6000, 16000],
  moonstone: [500, 6000, 16000],
  // Later gems join the color sets of levels 403 onwards (see docs/honours.md).
  peridot: [500, 4500, 9000],
  starmetal: [500, 4000, 7800],
});
// Gem families added after the first honours release, by the version that added them.
const GEM_SINCE = Object.freeze({ peridot: 4, starmetal: 4 });
// Diamond ranks added when levels 403–546 took these gems past ~1.3 campaigns of gold.
export const GEM_DIAMONDS = Object.freeze({
  ruby: 40000,
  sapphire: 40000,
  emerald: 40000,
  topaz: 22000,
  amethyst: 20000,
  moonstone: 21000,
  // Added with levels 607–690 (honours generation 10).
  peridot: 18000,
  starmetal: 15500,
});
// Starlight ranks for the gems that levels 607–690 took past their diamond.
export const GEM_STARLIGHTS = Object.freeze({ ruby: 55000, sapphire: 55000, emerald: 55000 });
const GEM_TEXT = Object.freeze({
  ruby: [
    'Ruby Laureate',
    'Collect {goal} rubies in normal or continuous play.',
    '{goal} rubies collected',
  ],
  sapphire: [
    'Sapphire Laureate',
    'Collect {goal} sapphires in normal or continuous play.',
    '{goal} sapphires collected',
  ],
  emerald: [
    'Emerald Laureate',
    'Collect {goal} emeralds in normal or continuous play.',
    '{goal} emeralds collected',
  ],
  topaz: [
    'Topaz Laureate',
    'Collect {goal} topaz in normal or continuous play.',
    '{goal} topaz collected',
  ],
  amethyst: [
    'Amethyst Laureate',
    'Collect {goal} amethysts in normal or continuous play.',
    '{goal} amethysts collected',
  ],
  moonstone: [
    'Moonstone Laureate',
    'Collect {goal} moonstones in normal or continuous play.',
    '{goal} moonstones collected',
  ],
  peridot: [
    'Peridot Laureate',
    'Collect {goal} peridots in normal or continuous play.',
    '{goal} peridots collected',
  ],
  starmetal: [
    'Starmetal Laureate',
    'Collect {goal} starmetal in normal or continuous play.',
    '{goal} starmetal collected',
  ],
});
// The bonus fusions Fusion Master asks for, fixed when it shipped. A later fusion joins a
// new rank or LATER_FUSIONS, never this list.
export const FUSION_MASTER_KEYS = Object.freeze([
  'bomb+bomb',
  'bomb+cross',
  'bomb+rainbow',
  'cross+cross',
  'cross+rainbow',
  'rainbow+rainbow',
]);
export const LATER_FUSIONS = Object.freeze([]);
// Master Quartermaster: this many different powers held at this quantity at once.
export const QUARTERMASTER = Object.freeze({ powers: 5, quantity: 26 });

// Signature mine elements. Completing a puzzle consumes every one of them (objective
// layers, relics or ore orders), so a completed level credits its authored count.
export const MINE_ELEMENTS = Object.freeze([
  {
    id: 'relics',
    name: 'Relic Keeper',
    goals: [10, 125, 360],
    diamond: { goal: 650, since: 4 },
    starlight: { goal: 840, since: 10 },
    obstacle: 'relic',
    art: '/art/relic.svg',
    label: 'Relics',
    requirement: 'Deliver {goal} relics in normal or continuous play.',
    popup: '{goal} relics delivered',
    count: (config) => (config.board ?? []).filter((gem) => gem?.type === 'relic').length,
  },
  {
    id: 'lanterns',
    name: 'Lamplighter',
    goals: [10, 50, 125],
    diamond: { goal: 275, since: 4 },
    starlight: { goal: 350, since: 10 },
    obstacle: 'lantern',
    label: 'Lanterns',
    requirement: 'Light {goal} lanterns in normal or continuous play.',
    popup: '{goal} lanterns lit',
  },
  {
    id: 'surveys',
    name: 'Trail Surveyor',
    goals: [5, 20, 60],
    // Chapter 95 (levels 565–570) took a campaign to 50 trails, so gold fell to 1.2 campaigns.
    diamond: { goal: 75, since: 8 },
    obstacle: 'survey',
    label: 'Survey trails',
    requirement: 'Complete {goal} survey trails.',
    popup: '{goal} survey trails completed',
    // One numbered trail per level, however many markers it has.
    count: (config, tiles) => Number(tiles.some((tile) => obstacle('survey').present(tile))),
  },
  {
    id: 'oreOrders',
    name: 'Ore Merchant',
    goals: [10, 40, 110],
    diamond: { goal: 340, since: 4 },
    starlight: { goal: 540, since: 10 },
    obstacle: 'ore-orders',
    label: 'Ore orders',
    requirement: 'Fill {goal} ore orders.',
    popup: '{goal} ore orders filled',
    count: (config) => (config.oreOrders ?? []).length,
  },
  {
    id: 'cores',
    name: 'Core Engineer',
    goals: [10, 50, 125],
    diamond: { goal: 190, since: 4 },
    starlight: { goal: 235, since: 10 },
    obstacle: 'charge-core',
    label: 'Charge cores',
    requirement: 'Release {goal} charge cores.',
    popup: '{goal} charge cores released',
  },
  {
    id: 'gates',
    name: 'Gate Breaker',
    goals: [10, 50, 130],
    diamond: { goal: 300, since: 4 },
    starlight: { goal: 410, since: 10 },
    obstacle: 'blast-gate',
    label: 'Blast gates',
    requirement: 'Break {goal} blast gates.',
    popup: '{goal} blast gates broken',
  },
  // The crystal mechanics of levels 547–606 (honours generation 8), calibrated on the authored
  // chapters: bronze is the teaching board, silver within one campaign, gold about 1.5. Levels
  // 607–690 use them far more, so each has a diamond at about 1.5 of the longer campaign.
  {
    id: 'traceTwins',
    name: 'Twin Tracer',
    goals: [1, 8, 15],
    diamond: { goal: 60, since: 10 },
    since: 8,
    obstacle: 'trace-twins',
    label: 'Trace twins',
    requirement: 'Fire {goal} pairs of trace twins.',
    popup: '{goal} pairs of trace twins fired',
    // Bronze asks for one pair, in the singular.
    first: { requirement: 'Fire a pair of trace twins.', popup: 'A pair of trace twins fired' },
    // Both stamps of a pair vanish together when either fires. Rounding up the stamps left
    // means a pair is never credited while one of its stamps still stands.
    count: (config, tiles) =>
      Math.ceil(tiles.filter((tile) => obstacle('trace-twins').present(tile)).length / 2),
  },
  {
    id: 'crossgrain',
    name: 'Crossgrain Mender',
    goals: [3, 25, 50],
    diamond: { goal: 105, since: 10 },
    since: 8,
    obstacle: 'crossgrain',
    label: 'Crossgrain crystals',
    requirement: 'Seal {goal} crossgrain crystals.',
    popup: '{goal} crossgrain crystals sealed',
  },
  {
    id: 'chords',
    name: 'Crystal Harmonist',
    goals: [2, 20, 45],
    diamond: { goal: 100, since: 10 },
    since: 8,
    obstacle: 'chord',
    label: 'Chord crystals',
    requirement: 'Complete {goal} chord crystals.',
    popup: '{goal} chord crystals completed',
  },
]);
// Every other mine element is deliberately not a mastery family: common obstacles, or
// too few levels. A new obstacle must join MINE_ELEMENTS or this list.
export const NON_MASTERY_ELEMENTS = Object.freeze([
  'encased-fossil',
  'fossil',
  'spore',
  'root-knot',
  'ice',
  'stone',
  'double-ice',
  'reinforced',
  'frozen',
  'chain',
  'seal-ruby',
  'seal-sapphire',
  'seal-emerald',
  // Floatstones are relics: delivering one counts towards Relic Keeper.
  'floatstone',
  // Starglass appears in a handful of lens chapters; lenses are fixtures, never consumed.
  'starglass',
  'lens',
  // Phase seals wear down like ice and appear in a few chapters.
  'phase-seal',
  // Portals and starbridges are fixtures, never consumed.
  'portal',
  'starbridge',
  // Breakthrough walls open one chamber in a handful of levels.
  'cracked-wall',
  // Gravity switches turn the cavern over; they are tools, not a tally.
  'moon-lock',
  'moon-dial',
]);
// Through the Ages names its eras. Every other enabled era is listed here, so a new era
// is a deliberate decision: a new rank (diamond and beyond) or an entry in this list.
export const NON_MILESTONE_ERAS = Object.freeze([
  'frontier',
  'industrial',
  'post-war',
  'motor-age',
  'aviation',
  'contemporary',
  'tomorrow',
  'canopy',
  'skysail',
  'stargazer',
  'moonward',
  // Through the Ages ends on its diamond rank, "Two Towns, One Sky", for now.
  'hollow-rising',
  // The Far Rim has its own family, Far Rim Listener.
  'quiet-signal',
  // Departure Sound and Glasswater Vale have their own families: Passage Builder and Keeper
  // of Spring.
  'starward-passage',
  'returning-spring',
]);
// Fixed membership is part of a shipped measure. Future content extends the
// collection through another rank/family, never by silently changing these lists.
const MOON_HONOUR_BUILDINGS = Object.freeze([
  'ribbonLanding',
  'settlerDomes',
  'craterIceWell',
  'earthlightGreenhouse',
  'willowkinDome',
  'newHollowCommons',
  'craterHomesteads',
  'moonstoneWorkshop',
  'roverBarn',
  'saucerPad',
  'earthriseLookout',
]);
// New Hollow Rising's buildings on the crater's outer ring: a list of its own, since New
// Hollow Pioneer's is fixed.
const OUTER_RING_HONOUR_BUILDINGS = Object.freeze([
  'ringTram',
  'dewfallCistern',
  'orchardVaults',
  'lanternRow',
  'ringMarket',
  'craterSchool',
  'earthviewTerraces',
  'expeditionGarage',
  'craterInn',
  'starwatchDish',
  'moonballField',
  'craterPondGarden',
]);
// The Quiet Signal's buildings round the Quiet Stone: a list of its own, as the outer
// ring's is. The stone is a fixed landmark and counts for nothing.
const FAR_RIM_HONOUR_BUILDINGS = Object.freeze([
  'listeningHouse',
  'stillwaterBasin',
  'tonewoodConservatory',
  'farRimHomes',
  'resonanceWorkshop',
  'signalTerrace',
  'patternGarden',
]);
// The Starward Passage's buildings round Departure Sound, and The Returning Spring's in
// Glasswater Vale. Two more fixed lists.
const PASSAGE_HONOUR_BUILDINGS = Object.freeze([
  'chartHouse',
  'condenserField',
  'provisionGardens',
  'sailLoft',
  'navigatorsRow',
  'kiteObservatory',
  'departureBerth',
]);
const SPRING_HONOUR_BUILDINGS = Object.freeze([
  'receivingDock',
  'mistTerraces',
  'seedKitchen',
  'seedArchive',
  'graftingHall',
  'gardenHomes',
  'fireflyWalk',
  'firstGrove',
]);
// Building and monument ladders. Bronze asks for one, in the singular (`first`).
const ladder = (goals, since, first) =>
  goals.map((goal, index) => ({
    metal: RANK_METALS[index],
    goal,
    since,
    ...(index === 0 ? first : {}),
  }));
const HONOUR_MONUMENT_SITES = Object.freeze([
  'meadow',
  'monument',
  'motor-court',
  'arts-court',
  'horizon',
  'light-court',
  'stargazer-lawn',
  'homecoming-green',
  'earthrise-plaza',
  'moonstone-garden',
  'moonrock-court',
]);
// The monument sites of the two eras after The Quiet Signal: a list of their own, since
// Landmark Patron's is fixed.
const HORIZON_HONOUR_SITES = Object.freeze(['mariners-reach', 'garden-of-departures']);
// Commissioner's sites, fixed when it shipped. A later commission joins a new rank whose
// own measure lists every site so far, never this list.
const COMMISSION_HONOUR_SITES = Object.freeze(['earthlight-conservatory', 'homecoming-commons']);
// Every commission of release 1.3.0, for the ranks added with the third, fourth and fifth
// (generation 9). Fixed too: a later commission joins a later rank's own list.
const COMMISSION_HONOUR_SITES_1_3 = Object.freeze([
  ...COMMISSION_HONOUR_SITES,
  'willowkin-glade',
  'schoolyard-court',
  'crew-yard',
]);
// Keen Eye's hidden finds (src/data/hiddenFinds.js), fixed when it shipped. A later find
// joins a new rank or NON_FIND_HONOURS, never this list.
const HONOUR_FINDS = Object.freeze(['helmet', 'wanderers']);
// Explicit coverage decisions, with reasons for features without a separate tally.
export const NON_SETTLEMENT_HONOURS = Object.freeze({
  valley: 'Through the Ages covers valley construction and modernization.',
});
export const NON_RESOURCE_HONOURS = Object.freeze({
  coins: 'Coins fund progression; no lifetime coin collection counter is saved.',
});
export const NON_MONUMENT_HONOURS = Object.freeze({
  // Commission sites count for Commissioner, not Landmark Patron. Landmark Patron's site list shipped fixed, so a later site cannot join it.
  'voyagers-court': 'Landmark Patron’s shipped sites are fixed; a later site adds no rank yet.',
  'hollowborn-square': 'Landmark Patron’s shipped sites are fixed; a later site adds no rank yet.',
});
// Every hidden find is counted by Keen Eye; a later one needs a rank or a reason here.
export const NON_FIND_HONOURS = Object.freeze({});
function obstacle(id) {
  return OBSTACLES.find((entry) => entry.id === id) ?? { present: () => false };
}
export const elementArt = (element) =>
  element.art ?? obstacle(element.obstacle).art ?? '/art/obstacles/survey.svg';

// ---------- Measures ----------
const MAX_COUNT = Number.MAX_SAFE_INTEGER;
const safeCount = wholeNumberOrZero;
const sum = (map) => Object.values(map ?? {}).reduce((total, count) => total + safeCount(count), 0);

// The best single completed normal puzzle for the score family. Continuous records
// are stored separately and never count; a missing or nonpositive target never does.
export function bestScoreRun(records, fromLevel = SCORE_FROM_LEVEL, levelCount = LEVEL_COUNT) {
  let best = null;
  for (let id = fromLevel; id <= levelCount; id++) {
    const record = records?.[id];
    const target = getLevelStarTarget(id, null);
    if (!record || !(target > 0) || !Number.isFinite(record.score)) continue;
    const ratio = record.score / target;
    if (!best || ratio > best.ratio) best = { levelId: id, score: record.score, target, ratio };
  }
  return best;
}
// Era progress as one number: two steps per era, the second once it is complete, so
// "reach an era" and "complete an era" compare like every other goal.
export const eraStep = (eraId, complete = false, eras = ERAS) => {
  const index = eras.findIndex((era) => era.id === eraId);
  return index < 0 ? -1 : index * 2 + (complete ? 1 : 0);
};
const townEraStep = (town, eras) =>
  town?.era ? Math.max(0, eraStep(town.era, isEraComplete(town), eras)) : 0;

/**
 * What a rank measures, by kind. `value(state, measure)` is compared with the rank's
 * goal; `evidence` is kept with the earned honour. backend/src/Honours.php implements
 * the same kinds over the server's records, town, powers and counters.
 */
const MEASURES = Object.freeze({
  stars: {
    value: (state) =>
      Object.values(state.records ?? {}).filter((record) => record?.stars === 3).length,
  },
  score: {
    value: (state, measure, content) =>
      bestScoreRun(state.records, measure.fromLevel, content.levelCount)?.ratio ?? 0,
    evidence: (state, measure, content) => {
      const best = bestScoreRun(state.records, measure.fromLevel, content.levelCount);
      return best && { levelId: best.levelId, score: best.score, target: best.target };
    },
  },
  era: { value: (state, measure, content) => townEraStep(state.town, content.eras) },
  landmark: {
    value: (state, measure) => {
      const area = PERSONAL_AREAS.find((area) => area.id === measure.area);
      const slots = state.town?.personalisation?.areas?.[measure.area];
      return Number(!!area && Array.isArray(slots) && area.choices.includes(slots[0]));
    },
  },
  buildingLevels: {
    value: (state, measure) =>
      measure.buildings.reduce((total, id) => total + safeCount(state.town?.buildings?.[id]), 0),
  },
  resource: { value: (state, measure) => safeCount(state.town?.[measure.earned]) },
  landmarks: {
    value: (state, measure) =>
      measure.areas.reduce((total, area) => total + MEASURES.landmark.value(state, { area }), 0),
  },
  // The highest level with a completion record: a fixed level number is a named milestone.
  level: {
    value: (state) =>
      Object.entries(state.records ?? {}).reduce(
        (best, [id, record]) =>
          /^[1-9]\d{0,5}$/.test(id) && record && typeof record === 'object'
            ? Math.max(best, Number(id))
            : best,
        0,
      ),
  },
  // How many of the listed hidden finds the owner has found in this town at least once:
  // a find saves the completed puzzle count it was found at (`XRun`), which only rises.
  found: {
    value: (state, measure) =>
      measure.finds.filter(
        (find) =>
          HIDDEN_FIND_IDS.includes(find) && safeCount(state.town?.[hiddenFindFields(find).run]) > 0,
      ).length,
  },
  // One counter, or the total of a counter map when no key is named.
  count: {
    value: (state, measure) => {
      const counter = state.honours?.counts?.[measure.counter];
      if (COUNTERS[measure.counter] !== 'map') return safeCount(counter);
      return measure.key ? safeCount(counter?.[measure.key]) : sum(counter);
    },
  },
  // How many of the listed keys of a counter map have been reached at least once.
  distinct: {
    value: (state, measure) =>
      measure.keys.filter((key) => state.honours?.counts?.[measure.counter]?.[key] > 0).length,
  },
  powers: {
    value: (state, measure) =>
      (state.powers ?? []).filter((power) => power?.quantity >= measure.quantity).length,
  },
  // Counted by the server from visits (visitors or travels); the game keeps the highest.
  social: { value: (state, measure) => safeCount(state.honours?.counts?.[measure.counter]) },
});

// ---------- Families ----------
// Every family's ranks from the content. Ranks list `metal`, `goal` and, when they
// differ from the family, `measure`, `name`, `requirement` and `popup`. A family's
// optional `scope` (a long list of what counts) is shown once, not on every rank.
export function honourFamilies({
  eras = ERAS,
  gemTypes = GEM_TYPES,
  mineElements = MINE_ELEMENTS,
} = {}) {
  const eraLabel = (id) => eras.find((era) => era.id === id)?.label ?? id;
  const era = (metal, id, complete, name, requirement, popup) => ({
    metal,
    name,
    requirement,
    popup,
    goal: eraStep(id, complete, eras),
    measure: { kind: 'era', era: id, complete },
    params: { era: eraLabel(id) },
  });
  const fusionCount = { kind: 'count', counter: 'fusions' };
  return [
    {
      id: 'stars',
      tab: 'mine',
      name: 'Perfect Prospector',
      art: { glyph: 'stars' },
      link: 'museum-stars',
      measure: { kind: 'stars' },
      progress: '{value} / {goal} three-star puzzles',
      requirement: 'Earn three stars on {goal} puzzles.',
      popup: 'Three stars on {goal} puzzles',
      ranks: [
        { metal: 'bronze', goal: 25, name: 'Rising Star' },
        { metal: 'silver', goal: 150, name: 'Star Collector' },
        { metal: 'gold', goal: 300 },
      ],
    },
    {
      id: 'score',
      tab: 'mine',
      name: 'Score Legend',
      art: { glyph: 'score' },
      link: 'museum-score',
      measure: { kind: 'score', fromLevel: SCORE_FROM_LEVEL },
      progress: 'Best so far {value}×',
      requirement:
        'Complete a puzzle from level {level} onward with {goal}× its star score target.',
      params: { level: SCORE_FROM_LEVEL },
      ranks: [
        {
          metal: 'bronze',
          goal: 1.5,
          name: 'Score Hunter',
          popup: 'One and a half times the star target',
        },
        {
          metal: 'silver',
          goal: 2.5,
          name: 'Score Ace',
          popup: 'Two and a half times the star target',
        },
        { metal: 'gold', goal: 3, popup: 'Three times the star target' },
      ],
    },
    {
      id: 'fusion',
      tab: 'mine',
      name: 'Fusion Virtuoso',
      art: { image: '/art/bonuses/rainbow.svg' },
      measure: fusionCount,
      progress: '{value} / {goal} fusions',
      requirement: 'Perform {goal} bonus fusions in normal or continuous play.',
      popup: '{goal} bonus fusions',
      ranks: [
        {
          metal: 'bronze',
          goal: 1,
          name: 'First Fusion',
          requirement: 'Fuse two bonus gems in normal or continuous play.',
          popup: 'Two bonuses became one blast',
          progress: '{value} / {goal} fusion',
        },
        {
          metal: 'silver',
          goal: FUSION_MASTER_KEYS.length,
          name: 'Fusion Master',
          measure: { kind: 'distinct', counter: 'fusions', keys: FUSION_MASTER_KEYS },
          requirement: 'Perform {goal} different bonus fusions in normal or continuous play.',
          popup: '{goal} different fusions performed',
          progress: '{value} / {goal} different fusions',
        },
        { metal: 'gold', goal: 300 },
      ],
    },
    ...gemTypes.map((gem) => {
      const [name, requirement, popup] = GEM_TEXT[gem] ?? [
        `${gem[0].toUpperCase()}${gem.slice(1)} Laureate`,
        'Collect {goal} of this gem in normal or continuous play.',
        '{goal} collected',
      ];
      return {
        id: `gem-${gem}`,
        tab: 'mine',
        name,
        gem,
        art: { image: `/art/${gem}.svg` },
        measure: { kind: 'count', counter: 'gems', key: gem },
        requirement,
        popup,
        // A gem without calibrated goals is listed with no ranks, so it cannot be earned.
        ranks: [
          ...(GEM_GOALS[gem] ?? []).map((goal, index) => ({
            metal: RANK_METALS[index],
            goal,
            ...(GEM_SINCE[gem] ? { since: GEM_SINCE[gem] } : {}),
          })),
          ...(GEM_DIAMONDS[gem]
            ? [{ metal: 'diamond', goal: GEM_DIAMONDS[gem], since: GEM_SINCE[gem] ? 10 : 4 }]
            : []),
          ...(GEM_STARLIGHTS[gem]
            ? [{ metal: 'starlight', goal: GEM_STARLIGHTS[gem], since: 10 }]
            : []),
        ],
      };
    }),
    ...mineElements.map((element) => ({
      // Saved IDs are lower case: oreOrders → mine-ore-orders.
      id: `mine-${element.id.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}`,
      tab: 'mine',
      name: element.name,
      element: element.id,
      art: { image: elementArt(element) },
      link: 'museum-element',
      measure: { kind: 'count', counter: 'mine', key: element.id },
      requirement: element.requirement,
      popup: element.popup,
      // Diamond ranks arrived with the floating seam (levels 403–546), when the longer
      // campaign passed the shipped gold goals, and starlight ranks with levels 607–690.
      // Shipped goals never change.
      ranks: [
        ...element.goals.map((goal, index) => ({
          metal: RANK_METALS[index],
          goal,
          ...(element.since ? { since: element.since } : {}),
          ...(index === 0 ? element.first : {}),
        })),
        ...['diamond', 'starlight'].flatMap((metal) =>
          element[metal] ? [{ metal, ...element[metal] }] : [],
        ),
      ],
    })),
    {
      id: 'far-seam',
      tab: 'mine',
      name: 'Far Seam Prospector',
      art: { image: '/art/rewards/far-seam.svg' },
      measure: { kind: 'level' },
      requirement: 'Complete level {goal}.',
      popup: 'Level {goal} completed',
      progress: 'Furthest level {value} of {goal}',
      // Fixed level numbers, never "all levels": the first new chapter's last level, act V's
      // finale and the pack's finale. A later pack appends a rank with its own level.
      ranks: [
        { metal: 'bronze', goal: 552, since: 8 },
        { metal: 'silver', goal: 582, since: 8 },
        { metal: 'gold', goal: 606, name: 'The Far Seam', since: 8 },
      ],
    },
    {
      id: 'starway',
      tab: 'mine',
      name: 'Starway Prospector',
      art: { image: '/art/rewards/starway.svg' },
      measure: { kind: 'level' },
      requirement: 'Complete level {goal}.',
      popup: 'Level {goal} completed',
      progress: 'Furthest level {value} of {goal}',
      // Fixed level numbers: the finales of chapters 103, 109 and 115 (src/data/starwayLevels.js).
      ranks: [
        { metal: 'bronze', goal: 618, since: 10 },
        { metal: 'silver', goal: 654, since: 10 },
        { metal: 'gold', goal: 690, name: 'First Light', since: 10 },
      ],
    },
    {
      id: 'ages',
      tab: 'town',
      name: 'Through the Ages',
      art: { image: '/art/rewards/era-compass.svg' },
      ranks: [
        era(
          'bronze',
          'river-rail',
          false,
          'Full Steam Ahead',
          'Reach {era}.',
          'A new era begins: {era}',
        ),
        era('silver', 'broadcast', false, 'On the Air', 'Reach {era}.', 'A new era begins: {era}'),
        era(
          'gold',
          'riverlight',
          true,
          'Lantern-lit Hollow',
          'Finish every required building and modernization in {era}.',
          '{era} complete',
        ),
        {
          ...era(
            'diamond',
            'twin-hollows',
            true,
            'Two Towns, One Sky',
            'Finish {era} in the valley and on the Moon.',
            'Two towns, one sky',
          ),
          since: 3,
        },
      ],
    },
    {
      id: 'guardian',
      tab: 'town',
      name: 'Town Guardian',
      art: { image: '/art/rewards/town-bell.svg' },
      measure: { kind: 'count', counter: 'guardian' },
      progress: '{value} / {goal} incidents fully protected',
      requirement: 'Fully protect the town from {goal} incidents, in any era.',
      popup: '{goal} incidents fully protected',
      ranks: [
        { metal: 'bronze', goal: 5, name: 'Watchful Town' },
        { metal: 'silver', goal: 25 },
        { metal: 'gold', goal: 60, name: 'Hollow Sentinel' },
      ],
    },
    {
      id: 'forge',
      tab: 'town',
      name: 'Forge Veteran',
      art: { image: '/art/powers/tnt.svg' },
      link: 'blacksmith',
      measure: { kind: 'count', counter: 'forge' },
      progress: '{value} / {goal} TNT from the forge',
      requirement: 'Collect {goal} TNT from the forge.',
      popup: '{goal} TNT from the forge',
      ranks: [
        { metal: 'bronze', goal: 5, name: 'The Forge Delivers' },
        { metal: 'silver', goal: 100 },
        { metal: 'gold', goal: 250, name: 'Forge Master' },
      ],
    },
    {
      id: 'quartermaster',
      tab: 'town',
      name: 'Master Quartermaster',
      art: { glyph: 'supplies' },
      link: 'supplies',
      measure: { kind: 'powers', quantity: QUARTERMASTER.quantity },
      progress: '{value} / {goal} powers full',
      requirement: 'Hold {goal} different powers at {quantity} each at the same time.',
      popup: '{goal} powers fully stocked',
      params: { quantity: QUARTERMASTER.quantity },
      ranks: [{ metal: 'gold', goal: QUARTERMASTER.powers }],
    },
    {
      id: 'visitors',
      tab: 'friends',
      name: 'Celebrated Town',
      art: { glyph: 'guests' },
      link: 'sharing',
      measure: { kind: 'social', counter: 'visitors' },
      requirement: 'Have {goal} different players visit your shared town.',
      popup: '{goal} different players visited',
      ranks: [
        {
          metal: 'bronze',
          goal: 1,
          name: 'First Guest',
          requirement: 'Have another player visit your shared town.',
          popup: 'Your first visitor came by',
        },
        { metal: 'silver', goal: 5, name: 'Welcoming Host' },
        { metal: 'gold', goal: 15 },
      ],
    },
    {
      id: 'explorer',
      tab: 'friends',
      name: 'Village Explorer',
      art: { glyph: 'travels' },
      link: 'directory',
      measure: { kind: 'social', counter: 'travels' },
      requirement: 'Visit {goal} different players’ villages from this town.',
      popup: '{goal} villages visited',
      ranks: [
        { metal: 'bronze', goal: 5, name: 'Curious Neighbour' },
        { metal: 'silver', goal: 15, name: 'Seasoned Traveller' },
        { metal: 'gold', goal: 30 },
      ],
    },
    {
      id: 'monument',
      tab: 'town',
      name: 'A Lasting Legacy',
      art: { image: '/art/rewards/monument.svg' },
      measure: { kind: 'landmark', area: 'monument' },
      progress: '{value} / {goal} monument built',
      requirement: 'Build your first monument.',
      popup: 'Your first monument stands in the Hollow',
      ranks: [{ metal: 'gold', goal: 1, since: 2 }],
    },
    {
      id: 'new-hollow',
      tab: 'town',
      name: 'New Hollow Pioneer',
      art: { image: '/art/rewards/moon-homestead.svg' },
      measure: { kind: 'buildingLevels', settlement: 'moon', buildings: MOON_HONOUR_BUILDINGS },
      requirement: 'Complete {goal} building levels in New Hollow.',
      popup: '{goal} New Hollow building levels completed',
      progress: '{value} / {goal} New Hollow building levels',
      ranks: ladder([1, 15, 30], 5, {
        requirement: 'Complete a building level in New Hollow.',
        popup: 'Your first New Hollow building level is complete',
        progress: '{value} / {goal} New Hollow building level',
      }),
    },
    {
      id: 'outer-ring',
      tab: 'town',
      name: 'Outer Ring Builder',
      art: { image: '/art/rewards/moon-homestead.svg' },
      measure: {
        kind: 'buildingLevels',
        settlement: 'moon',
        buildings: OUTER_RING_HONOUR_BUILDINGS,
      },
      requirement: 'Complete {goal} building levels on New Hollow’s outer ring.',
      popup: '{goal} outer ring building levels completed',
      progress: '{value} / {goal} outer ring building levels',
      ranks: ladder([1, 15, 30], 6, {
        requirement: 'Complete a building level on New Hollow’s outer ring.',
        popup: 'Your first outer ring building level is complete',
        progress: '{value} / {goal} outer ring building level',
      }),
    },
    {
      id: 'far-rim',
      tab: 'town',
      name: 'Far Rim Listener',
      art: { image: '/art/rewards/moon-homestead.svg' },
      measure: {
        kind: 'buildingLevels',
        settlement: 'moon',
        buildings: FAR_RIM_HONOUR_BUILDINGS,
      },
      requirement: 'Complete {goal} building levels in the Far Rim, beside the Quiet Stone.',
      popup: '{goal} Far Rim building levels completed',
      progress: '{value} / {goal} Far Rim building levels',
      ranks: ladder([1, 9, 18], 7, {
        requirement: 'Complete a building level in the Far Rim, beside the Quiet Stone.',
        popup: 'Your first Far Rim building level is complete',
        progress: '{value} / {goal} Far Rim building level',
      }),
    },
    {
      id: 'starward-passage',
      tab: 'town',
      name: 'Passage Builder',
      art: { image: '/art/rewards/moon-homestead.svg' },
      measure: {
        kind: 'buildingLevels',
        settlement: 'moon',
        buildings: PASSAGE_HONOUR_BUILDINGS,
      },
      requirement: 'Complete {goal} building levels at Departure Sound.',
      popup: '{goal} Departure Sound building levels completed',
      progress: '{value} / {goal} Departure Sound building levels',
      ranks: ladder([1, 9, 18], 11, {
        requirement: 'Complete a building level at Departure Sound.',
        popup: 'Your first Departure Sound building level is complete',
        progress: '{value} / {goal} Departure Sound building level',
      }),
    },
    {
      id: 'returning-spring',
      tab: 'town',
      name: 'Keeper of Spring',
      art: { image: '/art/rewards/moon-homestead.svg' },
      measure: {
        kind: 'buildingLevels',
        settlement: 'moon',
        buildings: SPRING_HONOUR_BUILDINGS,
      },
      requirement: 'Complete {goal} building levels in Glasswater Vale.',
      popup: '{goal} Glasswater Vale building levels completed',
      progress: '{value} / {goal} Glasswater Vale building levels',
      ranks: ladder([1, 12, 21], 11, {
        requirement: 'Complete a building level in Glasswater Vale.',
        popup: 'Your first Glasswater Vale building level is complete',
        progress: '{value} / {goal} Glasswater Vale building level',
      }),
    },
    {
      id: 'saucer-welcome',
      tab: 'town',
      name: 'Shuttle Host',
      art: { image: '/art/rewards/moon-homestead.svg' },
      measure: { kind: 'buildingLevels', settlement: 'moon', buildings: ['saucerPad'] },
      requirement: 'Complete the first Saucer Pad building level in New Hollow.',
      popup: 'New Hollow is ready to welcome shuttles',
      ranks: [{ metal: 'bronze', goal: 1, since: 5 }],
    },
    {
      id: 'moonstone-reserve',
      tab: 'town',
      name: 'Lunar Keepsake Collector',
      art: { image: '/art/rewards/moonstone-reserve.svg' },
      measure: { kind: 'resource', resource: 'moonstones', earned: 'moonstonesEarned' },
      requirement:
        'Earn {goal} moonstone currency from Moon buildings and the workshop. Spent or sold moonstones still count.',
      popup: '{goal} moonstone currency earned over this town’s lifetime',
      progress: '{value} / {goal} lifetime moonstone currency',
      ranks: [10, 60, 180].map((goal, index) => ({ metal: RANK_METALS[index], goal, since: 5 })),
    },
    {
      id: 'landmark-patron',
      tab: 'town',
      name: 'Landmark Patron',
      art: { image: '/art/rewards/monument.svg' },
      measure: { kind: 'landmarks', areas: HONOUR_MONUMENT_SITES },
      requirement: 'Sponsor monuments at {goal} of the listed sites.',
      // Shown once for the family, not on every rank of the ladder.
      scope:
        'Listed sites: Founders’ Meadow, Monument Square, the Promenade, the Arts Quarter, Horizon Park, Riverlight Court, Stargazers’ Lawn, Homecoming Green, Earthrise Plaza, Moonstone Garden and Moonrock Court.',
      popup: '{goal} monument sites sponsored',
      progress: '{value} / {goal} monument sites sponsored',
      ranks: ladder([1, 5, 9], 5, {
        requirement: 'Sponsor a monument at any of the listed sites.',
        popup: 'Your first monument site is sponsored',
        progress: '{value} / {goal} monument site sponsored',
      }),
    },
    {
      id: 'two-horizons',
      tab: 'town',
      name: 'Two Horizons',
      art: { image: '/art/rewards/monument.svg' },
      measure: { kind: 'landmarks', areas: HORIZON_HONOUR_SITES },
      requirement: 'Sponsor monuments at both Mariners’ Reach and the Garden of Departures.',
      popup: 'Mariners’ Reach and the Garden of Departures sponsored',
      progress: '{value} / {goal} horizon sites sponsored',
      ranks: ladder([1, 2], 11, {
        requirement: 'Sponsor a monument at Mariners’ Reach or the Garden of Departures.',
        popup: 'Your first horizon monument is sponsored',
        progress: '{value} / {goal} horizon site sponsored',
      }),
    },
    {
      id: 'commissioner',
      tab: 'town',
      name: 'Commissioner',
      art: { image: '/art/rewards/commission-letter.svg' },
      measure: { kind: 'landmarks', areas: COMMISSION_HONOUR_SITES },
      requirement: 'Sponsor {goal} commissions, in the valley or on the Moon.',
      popup: '{goal} commissions sponsored',
      progress: '{value} / {goal} commissions sponsored',
      ranks: [
        {
          metal: 'bronze',
          goal: 1,
          name: 'First Commission',
          // The first two ranks count only the shipped pair, so they name it: a player with
          // other commissions can hold gold and still have these open.
          requirement:
            'Choose a design for the Earthlight Conservatory or the Homecoming Commons and pay for its first stage.',
          popup: 'Earthlight Conservatory or Homecoming Commons sponsored',
          progress: 'Conservatory or Commons: {value} / {goal}',
          since: 8,
        },
        {
          metal: 'silver',
          goal: 2,
          requirement: 'Sponsor both the Earthlight Conservatory and the Homecoming Commons.',
          popup: 'Earthlight Conservatory and Homecoming Commons sponsored',
          progress: 'Conservatory and Commons: {value} / {goal}',
          since: 8,
        },
        {
          metal: 'gold',
          goal: 3,
          measure: { kind: 'landmarks', areas: COMMISSION_HONOUR_SITES_1_3 },
          since: 9,
        },
        {
          metal: 'diamond',
          goal: 5,
          measure: { kind: 'landmarks', areas: COMMISSION_HONOUR_SITES_1_3 },
          since: 9,
        },
      ],
    },
    {
      id: 'keen-eye',
      tab: 'town',
      name: 'Keen Eye',
      art: { image: '/art/rewards/wandering-pair.svg' },
      measure: { kind: 'found', finds: HONOUR_FINDS },
      progress: '{value} / {goal} hidden finds found',
      ranks: [
        {
          metal: 'bronze',
          goal: 1,
          name: 'Sharp Eyes',
          requirement:
            'In your own town, find the animal in a space helmet or the raccoon out walking with its Willowkin.',
          popup: 'Your first hidden find',
          progress: '{value} / {goal} hidden find found',
          since: 8,
        },
        {
          metal: 'silver',
          goal: 2,
          requirement:
            'In your own town, find both the animal in a space helmet and the raccoon out walking with its Willowkin.',
          popup: 'Both hidden finds found',
          since: 8,
        },
      ],
    },
    {
      id: 'endless-seam',
      tab: 'mine',
      name: 'Endless Seam',
      art: { image: '/art/rewards/endless-seam.svg' },
      measure: { kind: 'count', counter: 'continuousGems' },
      requirement: 'Collect {goal} gems in continuous play.',
      popup: '{goal} gems collected in continuous play',
      progress: '{value} / {goal} continuous gems',
      ranks: [2500, 25000, 100000].map((goal, index) => ({
        metal: RANK_METALS[index],
        goal,
        since: 5,
      })),
    },
    {
      id: 'seam-explorer',
      tab: 'mine',
      name: 'Seam Explorer',
      art: { image: '/art/rewards/endless-seam.svg' },
      measure: {
        kind: 'distinct',
        counter: 'continuousLevels',
        keys: Array.from({ length: 546 }, (_, i) => `level-${i + 1}`),
      },
      requirement: 'Collect at least one gem in continuous play on {goal} of levels 1–546.',
      popup: '{goal} different continuous seams explored',
      progress: '{value} / {goal} continuous seams explored',
      ranks: [12, 90, 300].map((goal, index) => ({ metal: RANK_METALS[index], goal, since: 5 })),
    },
    {
      id: 'continuous-score',
      tab: 'mine',
      name: 'Unbroken Brilliance',
      art: { image: '/art/rewards/endless-seam.svg' },
      measure: { kind: 'count', counter: 'continuousBest' },
      requirement: 'Reach {goal} points in a single continuous visit.',
      popup: '{goal} points in one continuous visit',
      progress: '{value} / {goal} best continuous score',
      ranks: [25000, 100000, 500000].map((goal, index) => ({
        metal: RANK_METALS[index],
        goal,
        since: 5,
      })),
    },
  ];
}

// One rank definition, with the family's defaults. An invalid ladder throws, so a
// broken content change fails its tests instead of shipping an unreachable honour.
function defineRank(family, rank, index, content) {
  const metalIndex = RANK_METALS.indexOf(rank.metal);
  const previous = family.ranks[index - 1];
  if (metalIndex < 0 || (previous && RANK_METALS.indexOf(previous.metal) >= metalIndex))
    throw new Error(`${family.id} lists its ranks out of metal order.`);
  const baseMeasure = rank.measure ?? family.measure;
  const mastery = ['gems', 'fusions', 'mine'].includes(baseMeasure?.counter);
  // Explicitly approved on 2026-10-24: normal and continuous collection share
  // mastery counters. Existing earned entries keep their original version.
  const measure = mastery ? { ...baseMeasure, modes: ['normal', 'continuous'] } : baseMeasure;
  if (!MEASURES[measure?.kind]) throw new Error(`${family.id} has no known measure.`);
  if (!(rank.goal >= 0) || !Number.isFinite(rank.goal))
    throw new Error(`${family.id}-${rank.metal} needs a finite goal.`);
  const params = { ...family.params, ...rank.params, goal: rank.goal };
  const { value, evidence } = MEASURES[measure.kind];
  return {
    id: `${family.id}-${rank.metal}`,
    family: family.id,
    tab: family.tab,
    rank: index + 1,
    metal: rank.metal,
    difficulty: METAL_DIFFICULTY[rank.metal],
    // The requirement version: raise it when a shipped goal must change (it should not).
    version: rank.version ?? (mastery ? 2 : 1),
    // The catch-up generation (HONOURS_VERSION) that added this rank, for the "New
    // rank" marker. A rank added later sets it to the raised HONOURS_VERSION.
    since: rank.since ?? 1,
    name: rank.name ?? family.name,
    requirement: rank.requirement ?? family.requirement,
    scope: family.scope ?? null,
    popup: rank.popup ?? family.popup,
    progressText: rank.progress ?? family.progress ?? null,
    goal: rank.goal,
    measure,
    art: family.art,
    link: family.link ?? null,
    gem: family.gem,
    element: family.element,
    params: () => params,
    progress: (state) => ({ value: value(state, measure, content), goal: rank.goal }),
    qualifies: (state) =>
      value(state, measure, content) >= rank.goal
        ? (evidence?.(state, measure, content) ?? {})
        : null,
  };
}

/**
 * The catalog: `definitions` (one per rank, in family and ladder order), `byId`,
 * `families` ({ id, tab, name, ranks }) and `familyById`. A family still waiting for its
 * goals has no rank: `familyById` knows it, but `families`, which the views list and count,
 * leaves it out. Tests build catalogs from
 * edited family lists to prove that new ranks and eras extend it safely.
 */
export function buildHonourCatalog(
  families = honourFamilies(),
  content = { eras: ERAS, levelCount: LEVEL_COUNT },
) {
  const built = families.map((family) => {
    if (!HONOUR_TABS.includes(family.tab)) throw new Error(`${family.id} has no known tab.`);
    // Showcases hold family and player distinction IDs side by side.
    if (isPlayerDistinction(family.id))
      throw new Error(`${family.id} uses the player distinction prefix.`);
    return {
      id: family.id,
      tab: family.tab,
      name: family.name,
      ranks: family.ranks.map((rank, index) => defineRank(family, rank, index, content)),
    };
  });
  const definitions = built.flatMap((family) => family.ranks);
  // Looked up with IDs from saves and other towns: no prototype, so `constructor` finds nothing.
  const index = (entries) =>
    Object.assign(
      Object.create(null),
      Object.fromEntries(entries.map((entry) => [entry.id, entry])),
    );
  const byId = index(definitions);
  if (Object.keys(byId).length !== definitions.length)
    throw new Error('Honour IDs must be unique.');
  return {
    definitions,
    byId,
    families: built.filter((family) => family.ranks.length),
    familyById: index(built),
  };
}
export const HONOURS = buildHonourCatalog();

// ---------- Saved state ----------
// profile.honours = {
//   version, earned: { [id]: { at: ms|null, version, evidence?, seen, announced, backfilled? } },
//   counts: { gems: { [gem]: n }, mine: { [element]: n }, fusions: { [key]: n },
//             forge: n, guardian: n, visitors: n },
//   showcase: [familyId], backfilled: generation, seenGeneration: generation
// }
// `backfilled` is the last catch-up generation run on this save and `seenGeneration`
// the last one whose new ranks the player has looked at in the collection.
// It is presentation and history, not money. The server keeps its own counters from the
// receipts it replays (a first cloud enrollment starts from these counts) and publishes
// only the honours it can prove.
const emptyCounts = () =>
  Object.fromEntries(
    Object.entries(COUNTERS).map(([name, shape]) => [name, shape === 'map' ? {} : 0]),
  );
export const createHonours = () => ({
  version: HONOURS_VERSION,
  earned: {},
  counts: emptyCounts(),
  showcase: [],
  backfilled: 0,
  seenGeneration: HONOURS_VERSION,
});
const KEY = /^[a-zA-Z][\w+-]{0,39}$/;
export const HONOUR_ID = /^[a-z][a-z0-9-]{0,47}$/;
const ID = HONOUR_ID;
const countMap = (value) =>
  Object.fromEntries(
    Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {})
      .filter(([key, count]) => KEY.test(key) && safeCount(count) > 0)
      .map(([key, count]) => [key, safeCount(count)]),
  );
const normalizeCounts = (counts) =>
  Object.fromEntries(
    Object.entries(COUNTERS).map(([name, shape]) => [
      name,
      shape === 'map' ? countMap(counts?.[name]) : safeCount(counts?.[name]),
    ]),
  );
// Two copies of the same counters: the larger of each, never the sum, so retries,
// restores and two tabs cannot double-count.
const maxCounts = (a, b) =>
  Object.fromEntries(
    Object.entries(COUNTERS).map(([name, shape]) => {
      if (shape !== 'map') return [name, Math.max(a[name], b[name])];
      const keys = new Set([...Object.keys(a[name]), ...Object.keys(b[name])]);
      return [
        name,
        Object.fromEntries(
          [...keys].map((key) => [key, Math.max(a[name][key] ?? 0, b[name][key] ?? 0)]),
        ),
      ];
    }),
  );

function normalizeEarned(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const at = Number.isSafeInteger(entry.at) && entry.at > 0 ? entry.at : null;
  const version = Number.isSafeInteger(entry.version) && entry.version > 0 ? entry.version : 1;
  const evidence =
    entry.evidence && typeof entry.evidence === 'object' && !Array.isArray(entry.evidence)
      ? Object.fromEntries(
          Object.entries(entry.evidence).filter(
            ([key, value]) =>
              /^\w{1,24}$/.test(key) &&
              (Number.isFinite(value) || (typeof value === 'string' && value.length <= 40)),
          ),
        )
      : undefined;
  return {
    at,
    version,
    ...(evidence && Object.keys(evidence).length ? { evidence } : {}),
    seen: entry.seen === true,
    announced: entry.announced === true,
    ...(entry.backfilled === true ? { backfilled: true } : {}),
  };
}
// Unknown honour IDs from a newer version are preserved, not dropped or displayed.
export function normalizeHonours(saved) {
  const honours = createHonours();
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return honours;
  if (Number.isSafeInteger(saved.version) && saved.version > 0) honours.version = saved.version;
  for (const [id, entry] of Object.entries(saved.earned ?? {})) {
    if (!ID.test(id)) continue;
    const earned = normalizeEarned(entry);
    if (earned) honours.earned[id] = earned;
  }
  honours.counts = normalizeCounts(saved.counts);
  honours.showcase = [
    ...new Set(
      (Array.isArray(saved.showcase) ? saved.showcase : []).filter(
        (id) => typeof id === 'string' && ID.test(id),
      ),
    ),
  ].slice(0, SHOWCASE_SLOTS);
  honours.backfilled = wholeNumberOrZero(saved.backfilled);
  if (saved.seenGeneration !== undefined)
    honours.seenGeneration = wholeNumberOrZero(saved.seenGeneration);
  return honours;
}

// Two copies of the same town: earned entries are unioned (permanent, earliest date
// wins) and counts take the larger value. The first copy's showcase wins when it has
// one, including an empty one: clearing the showcase is a choice, not a missing value.
export function mergeHonours(local, incoming) {
  const a = normalizeHonours(local);
  const b = normalizeHonours(incoming);
  const merged = createHonours();
  merged.version = Math.max(a.version, b.version);
  for (const id of new Set([...Object.keys(a.earned), ...Object.keys(b.earned)])) {
    const [x, y] = [a.earned[id], b.earned[id]];
    if (!x || !y) {
      merged.earned[id] = { ...(x ?? y) };
      continue;
    }
    const first = x.at !== null && (y.at === null || x.at <= y.at) ? x : y;
    merged.earned[id] = { ...first, seen: x.seen || y.seen, announced: x.announced || y.announced };
  }
  merged.counts = maxCounts(a.counts, b.counts);
  merged.showcase = Array.isArray(local?.showcase) ? a.showcase : b.showcase;
  merged.backfilled = Math.max(a.backfilled, b.backfilled);
  merged.seenGeneration = Math.max(a.seenGeneration, b.seenGeneration);
  return merged;
}

// A copy of the same town replacing the live one (backup import, cloud pull, restore)
// keeps every earned honour and the larger counts; the incoming showcase wins when saved.
// Returns `profile` itself when the live copy adds nothing.
export function keepHonours(profile, live) {
  if (!live?.honours || !profile || typeof profile !== 'object') return profile;
  const honours = mergeHonours(profile.honours, live.honours);
  return JSON.stringify(honours) === JSON.stringify(normalizeHonours(profile.honours))
    ? profile
    : { ...profile, honours };
}

// ---------- Crediting (pure; the campaign store persists results) ----------
// The run tally lives in the game store and travels with the town handoff. Mine
// elements are added from the level configuration at completion.
export const createRunTally = () => ({ gems: {}, fusions: {} });
// A tally restored from a handoff snapshot; snapshots older than honours have none.
export const normalizeRunTally = (saved) => ({
  gems: countMap(saved?.gems),
  fusions: Object.fromEntries(
    Object.entries(countMap(saved?.fusions)).filter(([key]) => Object.hasOwn(FUSION_STYLES, key)),
  ),
  ...(saved?.mine ? { mine: countMap(saved.mine) } : {}),
  ...(saved?.excludedMine ? { excludedMine: countMap(saved.excludedMine) } : {}),
});
const add = (map, key, count = 1) => {
  map[key] = Math.min(MAX_COUNT, (map[key] ?? 0) + count);
};
// Committed resolution steps only: collectedJewels already counts each removed gem once
// and excludes refills, previews, bonuses and relics. Real swap fusions carry a key;
// the free recovery sweep's technical fusion does not, and the sweep is excluded.
export function tallySteps(tally, steps, { recovery = false } = {}) {
  if (recovery || !Array.isArray(steps)) return tally;
  for (const step of steps) {
    for (const jewel of step?.collectedJewels ?? [])
      if (GEM_TYPES.includes(jewel?.type)) add(tally.gems, jewel.type);
    const key = step?.bonusFusion?.key;
    if (key && FUSION_STYLES[key]) add(tally.fusions, key);
  }
  return tally;
}
// The run's claim in its victory receipt, which the server credits to its own counters.
export const runClaim = (tally) => ({
  gems: countMap(tally?.gems),
  fusions: normalizeRunTally(tally).fusions,
});
// Mine elements a completed level consumes, from its authored configuration.
export function levelElements(config, elements = MINE_ELEMENTS) {
  if (!config) return {};
  const tiles = (config.tiles ?? []).filter(Boolean);
  return Object.fromEntries(
    elements
      .map((element) => [
        element.id,
        element.count
          ? element.count(config, tiles)
          : tiles.filter((tile) => obstacle(element.obstacle).present(tile)).length,
      ])
      .filter(([, count]) => count > 0),
  );
}
// Partial continuous visits credit only consumed pieces, never the whole authored
// board. Survey trails count once their last marker is lit. Recovery is excluded.
export function consumedElements(config, { board, tiles, oreOrders }) {
  const authored = levelElements(config);
  const remaining = levelElements({
    board,
    tiles: (tiles ?? [])
      .filter((tile) => (tile?.health ?? 0) + (tile?.signalHealth ?? 0) > 0)
      .map((tile) => (tile.signal && !tile.signalHealth ? { ...tile, signal: null } : tile)),
    oreOrders: (oreOrders ?? []).filter((order) => order.progress < order.target),
  });
  return Object.fromEntries(
    Object.entries(authored)
      .map(([key, total]) => [key, Math.max(0, total - (remaining[key] ?? 0))])
      .filter(([, count]) => count > 0),
  );
}
export function tallyContinuousMine(
  tally,
  config,
  board,
  tiles,
  oreOrders,
  { recovery = false } = {},
) {
  const consumedPieces = consumedElements(config, { board, tiles, oreOrders });
  tally.mine ??= {};
  for (const [key, consumed] of Object.entries(consumedPieces)) {
    if (recovery) {
      tally.excludedMine ??= {};
      tally.excludedMine[key] = Math.max(
        tally.excludedMine[key] ?? 0,
        consumed - (tally.mine[key] ?? 0),
      );
    }
    const count = Math.max(0, consumed - (tally.excludedMine?.[key] ?? 0));
    if (count) tally.mine[key] = count;
  }
  return tally;
}
// Cumulative per-visit claims make retries, score-only updates and handoffs
// idempotent. Only their growth is credited; normal victories use a separate path.
export function creditContinuous(honours, previous, claim, levelId, score) {
  const next = normalizeHonours(honours);
  for (const counter of ['gems', 'fusions', 'mine']) {
    for (const [key, count] of Object.entries(claim[counter] ?? {})) {
      const delta = Math.max(0, count - (previous?.[counter]?.[key] ?? 0));
      add(next.counts[counter], key, delta);
      if (counter === 'gems')
        next.counts.continuousGems = Math.min(MAX_COUNT, next.counts.continuousGems + delta);
    }
  }
  if (sum(claim.gems) > 0) next.counts.continuousLevels[`level-${levelId}`] = 1;
  next.counts.continuousBest = Math.max(next.counts.continuousBest, safeCount(score));
  return next;
}
// Credit one completed normal puzzle (or replay). Called once per settled run.
export function creditRun(honours, { gems = {}, fusions = {}, mine = {} } = {}) {
  const next = normalizeHonours(honours);
  for (const [name, map] of Object.entries({ gems, fusions, mine }))
    for (const [key, count] of Object.entries(countMap(map))) add(next.counts[name], key, count);
  return next;
}
// TNT collected from the forge or fully protected incidents.
export function creditCounter(honours, counter, amount = 1) {
  const next = normalizeHonours(honours);
  next.counts[counter] = Math.min(MAX_COUNT, next.counts[counter] + safeCount(amount));
  return next;
}
// The owner's guestbook reports the server's social counts ({ visitors, travels });
// keep the highest of each. Null when nothing grew.
export function recordSocial(honours, reported) {
  const next = normalizeHonours(honours);
  let grew = false;
  for (const counter of ['visitors', 'travels']) {
    const count = safeCount(reported?.[counter]);
    if (count > next.counts[counter]) {
      next.counts[counter] = count;
      grew = true;
    }
  }
  return grew ? next : null;
}
// A finalized incident the town came through completely: protected with no loss. A
// harmless zero-loss raid on an empty purse is not protection.
export const protectedIncident = (event) =>
  !!event && event.outcome === 'protected' && event.loss === 0;

// ---------- Evaluation ----------
// Evaluates every not-yet-earned honour against the saved state and returns a
// normalized copy plus the newly earned IDs. Backfill records an unknown date.
export function evaluateHonours(
  state,
  { at = Date.now(), backfill = false, catalog = HONOURS } = {},
) {
  const honours = normalizeHonours(state.honours);
  const view = { ...state, honours };
  const added = [];
  for (const definition of catalog.definitions) {
    if (honours.earned[definition.id]) continue;
    const evidence = definition.qualifies(view);
    if (!evidence) continue;
    honours.earned[definition.id] = normalizeEarned({
      at: backfill ? null : at,
      version: definition.version,
      evidence,
      backfilled: backfill,
    });
    added.push(definition.id);
  }
  if (backfill) honours.backfilled = HONOURS_VERSION;
  return { honours, added };
}
// Counters a save already proves without its history: a saved forge collection time
// is at least one collection, and a seen, fully protected incident is at least one.
// The server seeds its counters with the same rule (Honours::seed).
export function seedCounts(honours, town) {
  const next = normalizeHonours(honours);
  if (Number.isSafeInteger(town?.lastCollections?.blacksmith))
    next.counts.forge = Math.max(next.counts.forge, 1);
  const incident = town?.events?.[BANDIT_EVENT];
  if (incident?.seen && protectedIncident(incident))
    next.counts.guardian = Math.max(next.counts.guardian, 1);
  return next;
}
// Saves from an older generation earn what their state already proves, with an unknown
// date. Other counts are never inferred: they start when honours arrive.
export function backfillHonours(state, catalog = HONOURS) {
  const current = normalizeHonours(state.honours);
  if (current.backfilled >= HONOURS_VERSION) return current;
  return evaluateHonours(
    { ...state, honours: seedCounts(current, state.town) },
    { backfill: true, catalog },
  ).honours;
}

// ---------- Presentation helpers ----------
// One announcement per family (the highest new rank).
export function pendingAnnouncements(honours, catalog = HONOURS) {
  const saved = normalizeHonours(honours);
  const byFamily = new Map();
  for (const [id, entry] of Object.entries(saved.earned)) {
    const definition = catalog.byId[id];
    if (!definition || entry.announced) continue;
    const current = byFamily.get(definition.family);
    if (!current || definition.rank > current.definition.rank)
      byFamily.set(definition.family, { id, definition, entry });
  }
  return [...byFamily.values()];
}
function familyView(family, state, honours) {
  const earned = family.ranks.filter((definition) => honours.earned[definition.id]);
  const top = earned.at(-1) ?? null;
  // The next rank up, or once the top is earned a rank skipped on the way: Fusion Virtuoso's
  // 300 fusions can come before Fusion Master's six kinds.
  const open = family.ranks.filter((definition) => !honours.earned[definition.id]);
  const next = open.find((definition) => definition.rank > (top?.rank ?? 0)) ?? open[0] ?? null;
  return {
    id: family.id,
    tab: family.tab,
    definition: top ?? next,
    earned: top ? { id: top.id, ...honours.earned[top.id] } : null,
    ranks: family.ranks.map((definition) => ({
      definition,
      earned: honours.earned[definition.id] ?? null,
    })),
    next: next && { definition: next, progress: next.progress({ ...state, honours }) },
    fresh: earned.some((definition) => !honours.earned[definition.id].seen),
    // A rank added by a later update that the player has not looked at yet.
    newRank: family.ranks.some(
      (definition) => !honours.earned[definition.id] && definition.since > honours.seenGeneration,
    ),
    showcased: honours.showcase.includes(family.id),
  };
}
// Collection tabs: earned families first, then goals still to reach, in catalog order.
export function honourCollection(state, catalog = HONOURS) {
  const honours = normalizeHonours(state.honours);
  return HONOUR_TABS.map((tab) => {
    const families = catalog.families
      .filter((family) => family.tab === tab)
      .map((family) => familyView(family, state, honours));
    return {
      id: tab,
      families: [
        ...families.filter((family) => family.earned),
        ...families.filter((family) => !family.earned),
      ],
      earned: families.filter((family) => family.earned).length,
      total: families.length,
      fresh: families.filter((family) => family.fresh || family.newRank).length,
    };
  });
}
// Showcase slots hold earned families, so a later rank upgrades the same slot, and at
// most one player distinction the player received (`received`, keyed by ID: see
// src/data/playerDistinctions.js).
export function validShowcase(ids, honours, { catalog = HONOURS, received = {} } = {}) {
  const saved = normalizeHonours(honours);
  let distinction = false;
  return [...new Set(ids)]
    .filter((id) => {
      if (isPlayerDistinction(id)) {
        if (distinction || !Object.hasOwn(received, id)) return false;
        return (distinction = true);
      }
      return catalog.familyById[id]?.ranks.some((definition) => saved.earned[definition.id]);
    })
    .slice(0, SHOWCASE_SLOTS);
}
// The showcase saved after an edit here (`ids`, valid) with what a newer version put in it.
// This version cannot show or remove those IDs, so they keep their place while a slot is
// free: a family only with a rank earned in it, and a distinction only when none is chosen.
export function keepUnknownShowcase(ids, honours, { catalog = HONOURS } = {}) {
  const { showcase, earned } = normalizeHonours(honours);
  const next = [...ids];
  showcase.forEach((id, index) => {
    const unknown = isPlayerDistinction(id)
      ? !isKnownDistinction(id) && !next.some(isPlayerDistinction)
      : !Object.hasOwn(catalog.familyById, id) &&
        // A rank is `<family>-<metal>`: `gem` is no family of `gem-ruby-bronze`.
        Object.keys(earned).some(
          (rank) => rank.startsWith(id) && rank.lastIndexOf('-') === id.length,
        );
    if (unknown && next.length < SHOWCASE_SLOTS) next.splice(index, 0, id);
  });
  return next;
}
// The only honours data a visitor receives: earned IDs, dates, the public part of the
// score evidence and the showcase order. Never counts, progress or the private save.
export function publicHonours(honours, catalog = HONOURS) {
  const saved = normalizeHonours(honours);
  const earned = {};
  for (const [id, entry] of Object.entries(saved.earned)) {
    const definition = catalog.byId[id];
    if (!definition) continue;
    earned[id] = { at: entry.at };
    if (definition.measure.kind === 'score' && entry.evidence?.levelId)
      earned[id].evidence = {
        levelId: entry.evidence.levelId,
        score: entry.evidence.score,
        target: entry.evidence.target,
      };
  }
  return {
    version: HONOURS_VERSION,
    earned,
    showcase: validShowcase(saved.showcase, saved, { catalog }),
  };
}
