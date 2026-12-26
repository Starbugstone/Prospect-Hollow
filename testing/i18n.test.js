import { readFileSync } from 'node:fs';
import { TOWN_PRESENTATIONS } from '../src/data/townPresentations';
import { LANDMARK_OPTIONS, PERSONAL_AREAS } from '../src/data/townLandmarks';
import { CREST_EMBLEMS } from '../src/data/townCrests';
import { CITY_DESCRIPTIONS } from '../src/data/city';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserLocale, locale, setLocale, t, number } from '../src/i18n';
import fr from '../src/i18n/fr.json';
import town from '../src/i18n/town.fr.json';
import problems from '../src/i18n/problems.fr.json';
import { FRENCH_CATALOGS, frenchText } from '../scripts/eslint-french-text.js';
import { generateLevelConfigs } from '../src/game/engine/LevelGenerator';
import { LEVEL_NAMES } from '../src/data/levelNames';
import { PROTOTYPE_BOARDS, prototypeName } from '../src/data/prototypeBoards';
import { MOON_MODERNIZATIONS } from '../src/data/moonModernizations';
import { CHAPTERS, POWERS, CHEST_LABELS } from '../src/data/campaign';
import { CHEST_TEXTS } from '../src/data/chestTexts';
import { CHEST_DROPS } from '../src/data/rewards';
import { FUSION_STYLES } from '../src/game/engine/BonusFusion';
import { BUILDINGS, INITIAL_STORY } from '../src/data/town';
import { OBSTACLES } from '../src/data/obstacles';
import { ERAS } from '../src/data/eras';
import { latestUpdates } from '../src/data/updates';
import { MOTOR_AGE_VARIANTS } from '../src/data/motorAge';
import { INDUSTRIAL_VARIANTS } from '../src/data/industrial';
import { RIVER_RAIL_VARIANTS } from '../src/data/riverRail';
import { incidentScript, incidentStory } from '../src/data/townEvents';

// Every caption and story an incident can show, across defenses and outcomes.
const incidentMessages = () =>
  ['bandits', 'cargo-theft', 'workshop-fire', 'storm-cleanup'].flatMap((kind) =>
    [0, 1, 3].flatMap((level) =>
      [
        ['protected', 0],
        ['stolen', 9],
        ['harmless', 0],
      ].flatMap(([outcome, loss]) =>
        [['warehouse'], ['railDepot'], ['riverPort'], []].flatMap((targets) => {
          const event = {
            kind,
            gangSize: 4,
            sheriffLevel: level,
            bankLevel: level,
            fireStationLevel: level,
            outcome,
            loss,
            targets,
          };
          const story = incidentStory(event);
          return [
            ...incidentScript(event).phases.map(([, phase]) => phase),
            story.speaker,
            story.title,
            story.text,
          ];
        }),
      ),
    ),
  );

afterEach(() => setLocale('en'));
describe('One browser language across the game and town', () => {
  it.each([
    [['fr-FR', 'en-US'], 'fr'],
    [['fr-CA'], 'fr'],
    [['en-GB', 'fr'], 'en'],
    [['de-DE', 'fr-BE'], 'fr'],
    [['de-DE'], 'en'],
    [[], 'en'],
  ])('chooses the first supported browser preference from %s', (languages, expected) => {
    expect(browserLocale(languages)).toBe(expected);
  });
  it('translates game, settings, construction, and variable messages consistently', () => {
    setLocale('fr-FR');
    expect(locale.value).toBe('fr');
    expect(t('Exit mine')).toBe('Quitter la mine');
    expect(t('Start building')).toBe('Lancer la construction');
    expect(t('Reset all progress')).toBe('Tout réinitialiser');
    expect(t('Enter the mine: play level {level}', { level: 3 })).toBe(
      'Entrer dans la mine : jouer au niveau 3',
    );
    expect(number(1234)).toBe(new Intl.NumberFormat('fr').format(1234));
    setLocale('en-US');
    expect(t('Start building')).toBe('Start building');
  });
  it('keeps a translated catalog for all levels, chapters, rewards, and town content', () => {
    const messages = [
      ...latestUpdates(Infinity).flatMap((update) => [update.title, update.text]),
      ...LANDMARK_OPTIONS.flatMap((o) => [o.label, o.detail]),
      ...PERSONAL_AREAS.map((a) => a.label),
      ...CREST_EMBLEMS.map((e) => e.label),
      ...LEVEL_NAMES,
      ...Object.values(CITY_DESCRIPTIONS).flat(),
      ...generateLevelConfigs().map((level) => level.tip),
      ...Object.values(MOON_MODERNIZATIONS).flatMap((era) =>
        Object.values(era).flatMap(({ name, steps }) => [name, ...steps]),
      ),
      ...PROTOTYPE_BOARDS.flatMap((board) => [
        board.chapterName,
        prototypeName(board.key),
        board.level.tip,
      ]),
      'Prototype board',
      'Prototype cleared in {moves} moves',
      'A board on trial. Nothing is saved: no rewards, records or powers.',
      ...OBSTACLES.flatMap((item) => [item.name, item.instruction]),
      ...CHAPTERS.map((c) => c.name),
      ...POWERS.map((p) => p.label),
      ...Object.values(CHEST_LABELS),
      ...Object.values(CHEST_TEXTS).flatMap((texts) => Object.values(texts)),
      ...Object.values(INITIAL_STORY),
      ...ERAS.flatMap((era) => [era.label, era.yearLabel, ...(era.story ? [era.story] : [])]),
      ...Object.values(RIVER_RAIL_VARIANTS).flat(),
      ...Object.values(INDUSTRIAL_VARIANTS).flat(),
      ...Object.values(MOTOR_AGE_VARIANTS).flat(),
      ...CHEST_DROPS.map((drop) => drop.label),
      ...Object.values(FUSION_STYLES).flatMap((style) => [style.label, style.detail]),
      ...incidentMessages(),
      ...Object.values(TOWN_PRESENTATIONS).flatMap((definition) => [
        definition.title,
        ...definition.chapters.map((chapter) => chapter.text),
      ]),
      'Something is happening on the Moon',
      'Something is happening in the valley',
      'Moon event waiting',
      'Valley event waiting',
      'Watch',
      'Later',
    ];
    for (const building of BUILDINGS)
      messages.push(
        building.name,
        building.shortName,
        building.purpose,
        ...building.stages,
        ...building.upgrades.flatMap((u) => [u.title, u.benefit, u.story, u.speaker]),
      );
    expect(messages.filter((message) => !Object.hasOwn(frenchText, message))).toEqual([]);
  });
  it('preserves placeholders and safely falls back for proper names and unknown messages', () => {
    setLocale('fr');
    expect(t('Prospect Hollow')).toBe('Prospect Hollow');
    expect(t('constructor')).toBe('constructor');
    expect(t(123)).toBe(123);
    for (const [english, french] of Object.entries(frenchText))
      expect((french.match(/\{\w+\}/g) ?? []).sort()).toEqual(
        (english.match(/\{\w+\}/g) ?? []).sort(),
      );
  });
});

it('stops waiting for failure messages that never arrive', async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.doMock('../src/i18n/problems.fr.json', () => new Promise(() => {}));
  try {
    const i18n = await import('../src/i18n');
    i18n.setLocale('fr');
    const shown = vi.fn();
    i18n.problemFrenchSoon().then(shown);
    await vi.advanceTimersByTimeAsync(900);
    expect(shown).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(shown).toHaveBeenCalledOnce();
  } finally {
    vi.doUnmock('../src/i18n/problems.fr.json');
    vi.useRealTimers();
    vi.resetModules();
  }
});

// A page whose text cannot download. Browsers remember a failed import() until a reload, so
// the mocked one fails every time; `readFile` answers the later tries, which fetch the file.
async function withFailedText({ files, readFile }, check) {
  const online = [];
  const failed = () => {
    throw new Error('Failed to fetch dynamically imported module');
  };
  vi.resetModules();
  for (const file of files) vi.doMock(`../src/i18n/${file}`, failed);
  const fetched = [];
  const actual = await vi.importActual('../src/game/town/assets/assetFiles');
  vi.doMock('../src/game/town/assets/assetFiles', () => ({
    ...actual,
    readJsonAsset: (url) => {
      fetched.push(url.pathname.split('/').pop());
      return (readFile ?? actual.readJsonAsset)(url);
    },
  }));
  vi.stubGlobal('addEventListener', (type, listener) => type === 'online' && online.push(listener));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const i18n = await import('../src/i18n');
    i18n.setLocale('fr');
    await i18n.problemFrench();
    await check({ i18n, online, fetched });
  } finally {
    for (const file of files) vi.doUnmock(`../src/i18n/${file}`);
    vi.doUnmock('../src/game/town/assets/assetFiles');
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  }
}
const TEXTS = {
  'fr.json': ['My towns', fr],
  'town.fr.json': ['Visit the sheriff', town],
  'problems.fr.json': ['Too many requests. Please wait and try again.', problems],
};

it.each([
  [['fr.json']],
  [['town.fr.json']],
  [['problems.fr.json']],
  [['fr.json', 'problems.fr.json', 'town.fr.json']],
])('downloads %s again when the connection returns', (files) =>
  withFailedText({ files }, async ({ i18n, online, fetched }) => {
    for (const file of files) expect(i18n.t(TEXTS[file][0])).toBe(TEXTS[file][0]);
    await online[0]();
    for (const [message, text] of Object.values(TEXTS)) expect(i18n.t(message)).toBe(text[message]);
    expect(fetched).toEqual(files);
  }),
);

it('waits for the main text too before it writes a screen that shows a failure', () =>
  withFailedText({ files: ['fr.json'] }, async ({ i18n }) => {
    await i18n.problemFrenchSoon();
    expect(i18n.t('My towns')).toBe(fr['My towns']);
  }));

it('tries once more when the connection returned during a download that fails', async () => {
  const downloads = [];
  const readFile = () => new Promise((resolve, reject) => downloads.push({ resolve, reject }));
  await withFailedText({ files: ['fr.json'], readFile }, async ({ i18n, online }) => {
    const text = i18n.loadFrench(true);
    await vi.waitFor(() => expect(downloads).toHaveLength(1));
    online[0]();
    downloads[0].reject(new Error('Timed out'));
    await vi.waitFor(() => expect(downloads).toHaveLength(2));
    downloads[1].reject(new Error('Timed out'));
    await text;
    // The connection returned once, so the next cloud request waits as usual.
    await i18n.problemFrench();
    expect(downloads).toHaveLength(2);
    online[0]();
    downloads[2].resolve(fr);
    await vi.waitFor(() => expect(i18n.t('My towns')).toBe(fr['My towns']));
  });
});

it('leaves the text alone after a failure once the player reads English', async () => {
  const downloads = [];
  const readFile = () => new Promise((resolve, reject) => downloads.push({ resolve, reject }));
  await withFailedText({ files: ['fr.json'], readFile }, async ({ i18n, online }) => {
    const text = i18n.loadFrench(true);
    await vi.waitFor(() => expect(downloads).toHaveLength(1));
    online[0]();
    i18n.setLocale('en');
    downloads[0].reject(new Error('Timed out'));
    await text;
    expect(downloads).toHaveLength(1);
    // Choosing French again asks for it at once.
    i18n.setLocale('fr');
    await vi.waitFor(() => expect(downloads).toHaveLength(2));
    downloads[1].resolve(fr);
    await vi.waitFor(() => expect(i18n.t('My towns')).toBe(fr['My towns']));
  });
});

it('asks for a file that stays missing at most every 30 seconds', async () => {
  const readFile = () => Promise.reject(new Error('Asset unavailable: 404'));
  await withFailedText({ files: ['fr.json'], readFile }, async ({ i18n, online, fetched }) => {
    vi.useFakeTimers();
    // A village visit sends a request every few seconds.
    for (let second = 0; second < 36; second += 3) {
      await i18n.problemFrench();
      await vi.advanceTimersByTimeAsync(3000);
    }
    expect(fetched).toHaveLength(2);
    // Seconds later, the connection returning and choosing French again do not wait.
    await online.at(-1)();
    expect(fetched).toHaveLength(3);
    i18n.setLocale('en');
    i18n.setLocale('fr');
    await i18n.problemFrench();
    expect(fetched).toHaveLength(4);
  });
});

it('keeps every French text in one catalog', () => {
  const catalogs = FRENCH_CATALOGS.map((file) =>
    Object.keys(JSON.parse(readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'))),
  );
  expect(catalogs.flat()).toHaveLength(new Set(catalogs.flat()).size);
});
it('opens the town with its French text, and without it when the download stalls', async () => {
  vi.useFakeTimers();
  vi.resetModules();
  vi.doMock('../src/components/town/TownView.vue', () => ({ default: 'town' }));
  let arrive;
  vi.doMock('../src/i18n/town.fr.json', () => new Promise((resolve) => (arrive = resolve)));
  try {
    const i18n = await import('../src/i18n');
    i18n.setLocale('fr');
    const { loadTown } = await import('../src/services/loadTown');
    const opened = vi.fn();
    loadTown().then(opened);
    await vi.advanceTimersByTimeAsync(2900);
    expect(opened).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(opened).toHaveBeenCalledWith(expect.objectContaining({ default: 'town' }));
    arrive({ default: town });
    await vi.waitFor(() => expect(i18n.t('Visit the sheriff')).toBe(town['Visit the sheriff']));
  } finally {
    vi.doUnmock('../src/components/town/TownView.vue');
    vi.doUnmock('../src/i18n/town.fr.json');
    vi.useRealTimers();
    vi.resetModules();
  }
});
