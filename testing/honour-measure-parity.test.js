import { expect, it } from 'vitest';
import { format, resolveConfig } from 'prettier';
import { COUNTERS, HONOURS, createHonours } from '../src/data/honours';
import { HIDDEN_FIND_IDS, hiddenFindFields } from '../src/data/hiddenFinds';
import { PERSONAL_AREAS } from '../src/data/townLandmarks';
import { getLevelStarTarget } from '../src/data/starRating';
import { LEVEL_COUNT, POWERS } from '../src/data/campaign';
import { ERAS } from '../src/data/eras';
import { createTown } from '../src/data/town';
import { completedEraTown } from './helpers/eraTown';

// The game and backend/src/Honours.php evaluate the same measures separately. This writes
// what the game reads for each rank in a few saved states; backend/tests/honours.php reads
// the same values from the same states. After an intended change to a measure, a shipped
// list or star targets, refresh the file with `npm run export:all`, in Docker.
const FIXTURE = '../backend/tests/fixtures/honour-measures.json';
const compact = (map) => Object.fromEntries(Object.entries(map).filter(([, value]) => value));
const target = (id) => getLevelStarTarget(id, null);

function savedState(edit) {
  const state = {
    records: {},
    powers: POWERS.map((power) => ({ id: power.id, quantity: 0 })),
    town: { era: 'frontier', buildings: {}, projects: {}, buildingEras: {}, buildingEraLevels: {} },
    honours: createHonours(),
  };
  edit(state);
  return JSON.parse(JSON.stringify(state));
}
// A town that finished `era`, with only the fields era progress reads.
function finished(era) {
  const town = completedEraTown(createTown(), era);
  return {
    era,
    buildings: compact(town.buildings),
    projects: {},
    buildingEras: town.buildingEras,
    buildingEraLevels: compact(town.buildingEraLevels),
  };
}
// Every counted goal, `offset` away from its rank in one metal.
const counted = (metal, offset) => (state) => {
  const { counts } = state.honours;
  for (const { metal: own, measure, goal } of HONOURS.definitions) {
    if (own !== metal || !['count', 'social'].includes(measure.kind)) continue;
    if (COUNTERS[measure.counter] !== 'map') counts[measure.counter] = goal + offset;
    else counts[measure.counter][measure.key ?? 'bomb+bomb'] = goal + offset;
  }
};
const sponsored = (choice) => (state) => {
  state.town.personalisation = {
    areas: Object.fromEntries(PERSONAL_AREAS.map((area) => [area.id, [choice(area)]])),
  };
};
const STATES = {
  'a new town': () => {},
  'one short of bronze': counted('bronze', -1),
  'exactly silver': counted('silver', 0),
  'exactly gold': counted('gold', 0),
  'exactly diamond': counted('diamond', 0),
  'exactly starlight': counted('starlight', 0),
  'three fusions, two listed seams and keys no rank lists': ({ honours }) => {
    honours.counts.fusions = { 'bomb+bomb': 3, 'bomb+cross': 1, 'cross+cross': 1, 'later+one': 9 };
    honours.counts.continuousLevels = { 'level-1': 1, 'level-546': 1, 'level-547': 1 };
  },
  'score below its first level and just under bronze': ({ records }) => {
    records[36] = { score: 9 * target(36), stars: 3 };
    records[37] = { score: 1.5 * target(37) - 1, stars: 2 };
  },
  'score at gold, with the last chapter finale and a level outside the game': ({ records }) => {
    records[100] = { score: 2.5 * target(100), stars: 2 };
    records[582] = { score: 3 * target(582), stars: 3 };
    records[LEVEL_COUNT + 1] = { score: 1e9, stars: 1 };
  },
  'powers at and one under the quantity': ({ powers }) => {
    powers.forEach((power, index) => (power.quantity = 25 + (index % 3)));
  },
  'every monument site and commission sponsored': sponsored((area) => area.choices.at(-1)),
  'designs that do not exist': sponsored(() => 'not-a-design'),
  'every hidden find, and moonstones since spent': ({ town }) => {
    for (const id of HIDDEN_FIND_IDS) town[hiddenFindFields(id).run] = 7;
    Object.assign(town, { moonstones: 0, moonstonesEarned: 60 });
  },
  'Riverlight finished': (state) => (state.town = finished('riverlight')),
  'Riverlight with one modernization open': (state) => {
    state.town = finished('riverlight');
    state.town.projects.saloon = { id: 'saloon', stage: 1, wins: 0 };
  },
  'the last era finished': (state) =>
    (state.town = finished(ERAS.findLast((era) => era.enabled).id)),
};

it('hands the server the value the game reads for every rank', async () => {
  const read = new Set();
  const states = Object.entries(STATES).map(([name, edit]) => {
    const state = savedState(edit);
    const values = compact(
      Object.fromEntries(HONOURS.definitions.map((rank) => [rank.id, rank.progress(state).value])),
    );
    for (const id of Object.keys(values)) read.add(HONOURS.byId[id].measure.kind);
    return { name, ...state, honours: state.honours.counts, values };
  });
  // A new measure kind needs a state here in which it counts something.
  expect([...read].sort()).toEqual(
    [...new Set(HONOURS.definitions.map((rank) => rank.measure.kind))].sort(),
  );
  const options = await resolveConfig('package.json');
  await expect(
    await format(JSON.stringify({ states }), { ...options, parser: 'json' }),
  ).toMatchFileSnapshot(FIXTURE);
});
