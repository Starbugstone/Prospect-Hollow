import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { ESLint } from 'eslint';
import { createPinia, setActivePinia } from 'pinia';
import { h, ref } from 'vue';
import App from '../src/App.vue';
import GameViewStatus from '../src/components/GameViewStatus.vue';
import HonourCollectionHost from '../src/components/honours/HonourCollectionHost.vue';
import TownMoonView from '../src/components/town/TownMoonView.vue';
import TownScene from '../src/components/town/TownScene.vue';
import { useHonourNavigation } from '../src/composables/useHonourNavigation';
import {
  KEEP_PROGRESS,
  PAGE_MARKER,
  UNSAVED,
  UNSAVED_SESSION,
  usePageReload,
} from '../src/composables/usePageReload';
import { useGraphicsRecovery } from '../src/composables/useGraphicsRecovery';
import { MOON_SETTLEMENT } from '../src/data/settlements';
import { createTown } from '../src/data/town';
import { loadFrench, problemFrench, setLocale, t } from '../src/i18n';
import { asyncGameDialog } from '../src/services/asyncGameView';
import { loadCode } from '../src/services/loadCode';
import { useGameStore } from '../src/stores/gameStore';
import { useSettingsStore } from '../src/stores/settingsStore';
import {
  clientComponent,
  findNode,
  mountComponent,
  nodeText,
  settle,
} from './helpers/componentMount';

// A browser never downloads a failed chunk again, so opening the view once more or trying
// again cannot help: the player needs the reload.
const missing = vi.hoisted(() => () => {
  throw new TypeError('Failed to fetch dynamically imported module');
});
vi.mock('../src/components/honours/HonourCollection.vue', missing);
vi.mock('../src/game/town/moon/MoonScene', missing);
vi.mock('../src/game/town/TownDiorama', missing);
vi.mock('../src/components/LazyDialogStatus.vue', async (importOriginal) => {
  const { clientComponent } = await import('./helpers/componentMount');
  const dialog = (await importOriginal()).default;
  return { default: clientComponent(dialog, 'src/components/LazyDialogStatus.vue') };
});

let unmount, page, clock;
const gamePage = async () => ({ ok: true, text: async () => `${PAGE_MARKER} />` });
beforeAll(() => Promise.all([loadFrench(), problemFrench()]));
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('location', { reload: vi.fn(), pathname: '/play', search: '?play=a' });
  page = vi.fn(gamePage);
  clock = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (clock += 1000));
  vi.stubGlobal('fetch', page);
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('document', {
    activeElement: null,
    documentElement: {},
    body: { nodeName: 'BODY' },
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { devicePixelRatio: 1 }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(async () => {
  unmount?.();
  await setLocale('en');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const button = (root, text) =>
  findNode(root, (node) => node.type === 'button' && nodeText(node).trim() === text);
const LANGUAGES = [
  ['en', 'Reload the game', 'Town Honours'],
  ['fr', 'Recharger le jeu', 'Distinctions de la ville'],
];

it.each(LANGUAGES)(
  'offers a reload for a dialog that cannot load (%s)',
  async (locale, reload, title) => {
    await setLocale(locale);
    const { openCollection, requests } = useHonourNavigation();
    openCollection('stars');
    const mounted = mountComponent(
      clientComponent(HonourCollectionHost, 'src/components/honours/HonourCollectionHost.vue'),
    );
    unmount = mounted.unmount;
    await vi.waitFor(() => expect(button(mounted.root, reload)).toBeTruthy());
    const dialog = findNode(mounted.root, (node) => node.type === 'dialog');
    expect(dialog.props['aria-label']).toBe(title);
    await button(mounted.root, reload).props.onClick();
    expect(location.reload).toHaveBeenCalledOnce();
    // The dialog still closes, so the game behind it stays playable.
    button(mounted.root, '×').props.onClick();
    await settle();
    expect(requests.collection).toBeNull();
    expect(findNode(mounted.root, (node) => node.type === 'dialog')).toBeFalsy();
  },
);

it.each(LANGUAGES)('offers a reload beside the flat Moon map (%s)', async (locale, reload) => {
  await setLocale(locale);
  const Moon = clientComponent(TownMoonView, 'src/components/town/TownMoonView.vue');
  const mounted = mountComponent(Moon, { town: { ...createTown(), era: 'twin-hollows' } });
  unmount = mounted.unmount;
  expect(button(mounted.root, reload)).toBeFalsy();
  await vi.waitFor(() => expect(button(mounted.root, reload)).toBeTruthy());
  await button(mounted.root, reload).props.onClick();
  expect(location.reload).toHaveBeenCalledOnce();
});

function valley(prepare, provide) {
  let state;
  const Scene = clientComponent(
    TownScene,
    'src/components/town/TownScene.vue',
    undefined,
    (setup) => {
      prepare?.(setup);
      state = setup;
    },
  );
  const pinia = createPinia();
  setActivePinia(pinia);
  const mounted = mountComponent(
    Scene,
    { town: createTown(), now: 0, needChips: [] },
    { pinia, provide },
  );
  unmount = mounted.unmount;
  return { root: mounted.root, unmount, state };
}
const notice = (root) => findNode(root, (node) => node.props.role === 'alert');

it.each(LANGUAGES)('offers a reload for a valley that cannot load (%s)', async (locale, reload) => {
  await setLocale(locale);
  const { root } = valley();
  await vi.waitFor(() => expect(notice(root)).toBeTruthy());
  expect(button(root, t('Try again'))).toBeFalsy();
  expect(nodeText(notice(root))).toContain(t('This view could not load'));
  await button(root, reload).props.onClick();
  expect(location.reload).toHaveBeenCalledOnce();
});

it('still lets the player try again when the graphics could not start', async () => {
  const { root, state } = valley((setup) => {
    const scene = { animals: [], vipArrivals: { reset() {} } };
    setup.scene = new Proxy(scene, { get: (_, key) => (scene[key] ??= vi.fn()) });
  });
  await settle();
  state.recoverGraphics(new Error('WebGL unavailable'));
  await settle();
  expect(button(root, 'Try again')).toBeTruthy();
  expect(button(root, 'Reload the game')).toBeFalsy();
});

it('asks for a reload only when the map code itself is missing', async () => {
  const make = () =>
    useGraphicsRecovery({ scene: () => null, release() {}, restart() {}, fail() {} });
  const lost = make();
  await expect(lost.load(missing)).rejects.toThrow('dynamically imported');
  expect(lost.needsReload.value).toBe(true);
  const found = make();
  await expect(found.load(async () => 'scene')).resolves.toBe('scene');
  // Graphics that could not start may well start on the next try.
  await found.recover(new Error('WebGL unavailable'));
  expect(found.needsReload.value).toBe(false);
});

// The three notices that offer a reload, each on a view whose code is missing.
const NOTICES = {
  dialog(provide) {
    useHonourNavigation().openCollection('stars');
    return mountComponent(
      clientComponent(HonourCollectionHost, 'src/components/honours/HonourCollectionHost.vue'),
      {},
      { provide },
    );
  },
  moon(provide) {
    const Moon = clientComponent(TownMoonView, 'src/components/town/TownMoonView.vue');
    return mountComponent(Moon, { town: { ...createTown(), era: 'twin-hollows' } }, { provide });
  },
  valley(provide) {
    return valley(null, provide);
  },
};
async function missingView(name, provide, reload = 'Reload the game') {
  const { root, ...mounted } = NOTICES[name](provide);
  unmount = mounted.unmount;
  await vi.waitFor(() => expect(button(root, reload)).toBeTruthy());
  return { root, tap: (text) => button(root, text).props.onClick() };
}
const VIEWS = Object.keys(NOTICES);

it.each(VIEWS)('keeps the game while the page cannot be reached (%s)', async (name) => {
  await setLocale('fr');
  const { root, tap } = await missingView(name, {}, 'Recharger le jeu');
  for (const answer of [
    () => Promise.reject(new TypeError('Failed to fetch')),
    async () => ({ ok: false, status: 503 }),
    // A hotel's sign-in or a maintenance page also answers.
    async () => ({ ok: true, text: async () => '<title>Prospect Hollow</title><div id="app">' }),
  ]) {
    page.mockImplementation(answer);
    await tap('Recharger le jeu');
    await settle();
    expect(nodeText(notice(root))).toContain('Le jeu est injoignable pour le moment.');
  }
  expect(location.reload).not.toHaveBeenCalled();
  // Back online, the reason goes and the same button reloads.
  window.dispatchEvent(new Event('online'));
  await settle();
  expect(nodeText(notice(root))).toContain('Cet écran n’a pas pu se charger');
  expect(nodeText(notice(root))).not.toContain('injoignable');
  page.mockImplementation(gamePage);
  await tap('Recharger le jeu');
  expect(page).toHaveBeenLastCalledWith('/play?play=a', expect.anything());
  expect(location.reload).toHaveBeenCalledOnce();
});

it.each(VIEWS)('asks before a reload that would lose progress (%s)', async (name) => {
  const { root, tap } = await missingView(name, { [KEEP_PROGRESS]: () => UNSAVED });
  await tap('Reload the game');
  await settle();
  expect(location.reload).not.toHaveBeenCalled();
  expect(nodeText(notice(root))).toContain('Your latest progress is not saved');
  await tap('Reload anyway');
  expect(location.reload).toHaveBeenCalledOnce();
});

it.each([
  ['en', 'This session cannot be saved', 'Reload anyway'],
  ['fr', 'Cette session ne peut pas être sauvegardée', 'Recharger quand même'],
])('says what a reload loses of a town that cannot be saved (%s)', async (locale, why, anyway) => {
  await setLocale(locale);
  const provide = { [KEEP_PROGRESS]: () => UNSAVED_SESSION };
  const { root, tap } = await missingView('valley', provide, t('Reload the game'));
  await tap(t('Reload the game'));
  await settle();
  expect(location.reload).not.toHaveBeenCalled();
  expect(nodeText(notice(root))).toContain(why);
  await tap(anyway);
  expect(location.reload).toHaveBeenCalledOnce();
});

it('never takes a tap on an unreachable page for a yes to losing progress', async () => {
  const { root, tap } = await missingView('dialog', { [KEEP_PROGRESS]: () => UNSAVED });
  await tap('Reload the game');
  await settle();
  page.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
  await tap('Reload anyway');
  await settle();
  page.mockImplementation(gamePage);
  // The button now reads "Reload the game", so this tap is not the second one.
  await tap('Reload the game');
  await settle();
  expect(location.reload).not.toHaveBeenCalled();
  expect(nodeText(notice(root))).toContain('Your latest progress is not saved');
});

it('takes no quick second tap for a yes to a warning that just appeared', async () => {
  const { tap } = await missingView('dialog', { [KEEP_PROGRESS]: () => UNSAVED });
  await tap('Reload the game');
  await settle();
  performance.now.mockReturnValue(clock + 300);
  await tap('Reload anyway');
  expect(location.reload).not.toHaveBeenCalled();
  performance.now.mockReturnValue(clock + 900);
  await tap('Reload anyway');
  expect(location.reload).toHaveBeenCalledOnce();
});

it('reloads nothing for a notice that is gone when the page answers', async () => {
  const { root, tap } = await missingView('dialog');
  let answer;
  page.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const reloading = tap('Reload the game');
  button(root, '×').props.onClick();
  await settle();
  expect(findNode(root, (node) => node.type === 'dialog')).toBeFalsy();
  expect(page.mock.lastCall[1].signal.aborted).toBe(true);
  answer(await gamePage());
  await reloading;
  expect(location.reload).not.toHaveBeenCalled();
});

it('asks for the page once, whichever notices are open', async () => {
  const first = await missingView('valley');
  const closeFirst = unmount;
  const second = await missingView('dialog');
  let answer;
  page.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const reloading = first.tap('Reload the game');
  await settle();
  expect(button(second.root, 'Reload the game').props['aria-disabled']).toBe(true);
  await second.tap('Reload the game');
  expect(page).toHaveBeenCalledOnce();
  answer(await gamePage());
  await reloading;
  expect(location.reload).toHaveBeenCalledOnce();
  closeFirst();
});

it.each([
  [
    'en',
    'Reload the game',
    'Your town is saved on this device.',
    'The game cannot be reached right now.',
  ],
  [
    'fr',
    'Recharger le jeu',
    'Votre ville est sauvegardée sur cet appareil.',
    'Le jeu est injoignable pour le moment.',
  ],
])(
  'says why a notice that still loads cannot reload yet (%s)',
  async (locale, reload, saved, unreachable) => {
    await setLocale(locale);
    vi.stubGlobal('requestAnimationFrame', () => 0);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const Status = clientComponent(GameViewStatus, 'src/components/GameViewStatus.vue');
      const { root, ...mounted } = mountComponent(Status, { cover: true });
      unmount = mounted.unmount;
      await vi.advanceTimersByTimeAsync(25000);
      expect(nodeText(root)).toContain(saved);
      page.mockImplementation(() => Promise.reject(new TypeError('Failed to fetch')));
      await button(root, reload).props.onClick();
      await settle();
      expect(nodeText(root)).toContain(unreachable);
      expect(location.reload).not.toHaveBeenCalled();
      page.mockImplementation(gamePage);
      await button(root, reload).props.onClick();
      expect(location.reload).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  },
);

it.each(['index.html', 'admin.html'])('knows %s by its mark, which never changes', (file) => {
  expect(readFileSync(file, 'utf8')).toContain('<meta name="prospect-hollow-page" />');
  expect(PAGE_MARKER).toBe('<meta name="prospect-hollow-page"');
});

it('gives up a page that does not answer within eight seconds', async () => {
  const { root, tap } = await missingView('dialog');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    page.mockImplementation(
      (_, { signal }) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
    );
    const reloading = tap('Reload the game');
    await vi.advanceTimersByTimeAsync(7900);
    expect(button(root, 'Reload the game').props['aria-disabled']).toBe(true);
    expect(nodeText(root)).not.toContain('cannot be reached');
    await vi.advanceTimersByTimeAsync(200);
    await reloading;
    expect(nodeText(root)).toContain('The game cannot be reached right now.');
    expect(button(root, 'Reload the game').props['aria-disabled']).toBe(false);
    expect(location.reload).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it('closes a dialog whose download stalls for good, then offers the reload', async () => {
  vi.useFakeTimers();
  try {
    let arrive;
    const opener = { isConnected: true, focus: vi.fn() };
    document.activeElement = opener;
    const Slow = asyncGameDialog(
      () => new Promise((resolve) => (arrive = resolve)),
      'Town Honours',
    );
    const open = ref(true);
    const mounted = mountComponent({
      render: () => (open.value ? h(Slow, { onClose: () => (open.value = false) }) : null),
    });
    unmount = mounted.unmount;
    const dialog = () => findNode(mounted.root, (node) => node.type === 'dialog');
    expect(dialog()).toBeFalsy();
    await vi.advanceTimersByTimeAsync(500);
    expect(nodeText(mounted.root)).toContain('Loading…');
    button(mounted.root, '×').props.onClick();
    await settle();
    expect(dialog()).toBeFalsy();
    expect(opener.focus).toHaveBeenCalledOnce();
    // Opened again, the same download still stalls until the reload is offered.
    open.value = true;
    await vi.advanceTimersByTimeAsync(500);
    expect(button(mounted.root, 'Reload the game')).toBeFalsy();
    await vi.advanceTimersByTimeAsync(15000);
    expect(button(mounted.root, 'Reload the game')).toBeTruthy();
    opener.focus.mockClear();
    button(mounted.root, '×').props.onClick();
    await settle();
    // What arrives after the player closed it opens nothing.
    arrive({ render: () => h('dialog') });
    await settle();
    expect(dialog()).toBeFalsy();
    expect(opener.focus).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it('never opens a dialog without its styles, which Vite reports as loaded the next time', async () => {
  // The rule holds until the page is reloaded, so this test gets a page of its own.
  vi.resetModules();
  const { asyncGameDialog } = await import('../src/services/asyncGameView');
  const { sharedLoader } = await import('../src/services/loadCode');
  const view = { render: () => h('dialog', 'unstyled') };
  const loaded = sharedLoader(async () => 'loaded before');
  await loaded();
  const load = vi
    .fn(async () => view)
    .mockRejectedValueOnce(new Error('Unable to preload CSS for /assets/HonourCollection.css'));
  // The two hosts of one dialog, and another dialog that needs the same file.
  const hosts = [load, load, async () => view].map((loader) => asyncGameDialog(loader, 'Honours'));
  for (const Host of [hosts[0], ...hosts]) {
    const mounted = mountComponent(Host);
    await vi.waitFor(() => expect(button(mounted.root, 'Reload the game')).toBeTruthy());
    expect(nodeText(mounted.root)).not.toContain('unstyled');
    mounted.unmount();
  }
  expect(await loaded()).toBe('loaded before');
});

// Where a player can go while the check of a reload runs, by the App's own functions.
const APP = 'src/App.vue';
it.each([
  ['the mine', ({ game }) => game.$patch({ sessionActive: true, sessionVersion: 5 })],
  ['home', ({ state }) => state.showHome()],
  ['the settings', () => useSettingsStore().toggleSettings(true)],
  ['a mine it has to confirm', ({ state }) => (state.pendingMineEntry.value = { id: 1 })],
])('cancels a reload when the player goes to %s before the page answers', async (_, go) => {
  vi.stubGlobal('history', { pushState() {}, replaceState() {} });
  const pinia = createPinia();
  setActivePinia(pinia);
  vi.stubGlobal(
    'location',
    Object.assign(new URL('https://hollow.test/play'), { reload: vi.fn() }),
  );
  let state, reload;
  const Shell = clientComponent(App, APP, '<Notice />', (setup) => (state = setup));
  Shell.components = {
    Notice: {
      setup() {
        reload = usePageReload();
        return () => null;
      },
    },
  };
  ({ unmount } = mountComponent(Shell, {}, { pinia }));
  const game = useGameStore();
  game.setAudioManager(null);
  let answer;
  page.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const reloading = reload.reload();
  expect(reload.checking.value).toBe(true);
  go({ game, state });
  expect(page.mock.lastCall[1].signal.aborted).toBe(true);
  expect(reload.checking.value).toBe(false);
  answer(await gamePage());
  await reloading;
  expect(location.reload).not.toHaveBeenCalled();
  expect(reload.notice.value).toBe('');
  // Asked for again where the player is now, it reloads.
  page.mockImplementation(gamePage);
  await reload.reload();
  expect(location.reload).toHaveBeenCalledOnce();
});

it('cancels the valley’s reload when another map covers it', async () => {
  const { root, state } = valley();
  await vi.waitFor(() => expect(notice(root)).toBeTruthy());
  let answer;
  page.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const reloading = button(root, 'Reload the game').props.onClick();
  state.shown.value = MOON_SETTLEMENT;
  expect(state.covered.value).toBe(true);
  answer(await gamePage());
  await reloading;
  expect(location.reload).not.toHaveBeenCalled();
});

it.each([
  ['valley', TownScene, 'src/components/town/TownScene.vue', createTown()],
  [
    'Moon',
    TownMoonView,
    'src/components/town/TownMoonView.vue',
    { ...createTown(), era: 'twin-hollows' },
  ],
])('cancels the %s’s reload when a sheet or dialog covers the map', async (_, map, path, town) => {
  const pinia = createPinia();
  setActivePinia(pinia);
  const Map = clientComponent(map, path),
    paused = ref(false);
  const render = () => h(Map, { town, now: 0, needChips: [], paused: paused.value });
  const { root, ...mounted } = mountComponent({ render }, {}, { pinia });
  unmount = mounted.unmount;
  await vi.waitFor(() => expect(button(root, 'Reload the game')).toBeTruthy());
  let answer;
  page.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
  const reloading = button(root, 'Reload the game').props.onClick();
  paused.value = true;
  await settle();
  answer(await gamePage());
  await reloading;
  expect(location.reload).not.toHaveBeenCalled();
});

it('logs code that arrived and then failed as an error, a missing file not', async () => {
  for (const message of [
    'Failed to fetch dynamically imported module: https://x.test/a.js',
    'error loading dynamically imported module: https://x.test/a.js',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/a.css',
  ])
    await expect(loadCode(() => Promise.reject(new TypeError(message)))).rejects.toThrow(message);
  expect(console.error).not.toHaveBeenCalled();
  const bug = new TypeError("Cannot read properties of undefined (reading 'x')");
  await expect(loadCode(() => Promise.reject(bug))).rejects.toBe(bug);
  expect(console.error).toHaveBeenCalledWith(expect.any(String), bug);
  expect(await loadCode(async () => 'view')).toBe('view');
});

const lint = async (filePath, code) =>
  (await new ESLint().lintText(code, { filePath }))[0].messages
    .filter(({ ruleId }) => /^no-restricted|french/.test(ruleId))
    .map(({ message }) => message);
const ASYNC =
  "import { defineAsyncComponent } from 'vue';\nexport default defineAsyncComponent(0);\n";
const ORBIT =
  "import { OrbitControls } from 'three/addons/controls/OrbitControls.js';\nexport default OrbitControls;\n";

it('keeps a lazy view without a reload out of the game', async () => {
  const panel = 'src/components/NewPanel.js';
  const load = "import('./New.vue')";
  for (const code of [
    ASYNC,
    `export const open = async () => (await ${load}).default;\n`,
    `export const open = () => ${load};\n`,
    `export default wrap(() => ${load});\n`,
    `export default recovery.load(() => ${load});\n`,
    `export default asyncGameView(() => ${load}, 'Loading…');\n`,
  ]) {
    const [message] = await lint(panel, code);
    expect(message, code).toContain('asyncGameDialog');
  }
  expect((await lint('src/main.js', `${load};\n`))[0]).toContain('sharedLoader');
  for (const file of [panel, 'src/game/engine/newRule.js'])
    for (const owner of ['', 'window.', 'globalThis.', 'document.', 'frame.contentWindow.'])
      expect((await lint(file, `${owner}location.reload();\n`))[0], owner).toContain(
        'usePageReload',
      );
  expect((await lint('src/game/engine/newRule.js', 'Math.random();\n'))[0]).toContain('gameRandom');
  for (const code of [
    "import { ref } from 'vue';\nexport default ref(0);\n",
    `export default asyncGameView(sharedLoader(() => ${load}), 'Loading…');\n`,
    "export default () => import('./data.json');\n",
  ])
    expect(await lint(panel, code), code).toEqual([]);
});

it('wants French for the title of a lazy dialog', async () => {
  const dialog = (title) => `asyncGameDialog(() => import('./New.vue'), '${title}');\n`;
  const [message] = await lint('src/components/NewPanel.js', dialog('A title nobody translated'));
  expect(message).toContain('French players would read this in English');
  expect(await lint('src/components/NewPanel.js', dialog('Town Honours'))).toEqual([]);
});

it('keeps each shared rule in the file that is excepted from the other', async () => {
  for (const file of ['src/services/asyncGameView.js', 'src/services/publicPages.js']) {
    expect(await lint(file, ASYNC)).toEqual([]);
    expect((await lint(file, ORBIT))[0]).toContain('createTownControls');
  }
  const controls = 'src/game/town/TownControls.js';
  expect(await lint(controls, ORBIT)).toEqual([]);
  expect((await lint(controls, ASYNC))[0]).toContain('asyncGameDialog');
});
