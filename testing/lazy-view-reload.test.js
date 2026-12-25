import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { ESLint } from 'eslint';
import { createPinia, setActivePinia } from 'pinia';
import HonourCollectionHost from '../src/components/honours/HonourCollectionHost.vue';
import TownMoonView from '../src/components/town/TownMoonView.vue';
import TownScene from '../src/components/town/TownScene.vue';
import { useHonourNavigation } from '../src/composables/useHonourNavigation';
import { KEEP_PROGRESS, PAGE_MARKERS } from '../src/composables/usePageReload';
import { useGraphicsRecovery } from '../src/composables/useGraphicsRecovery';
import { createTown } from '../src/data/town';
import { loadFrench, problemFrench, setLocale, t } from '../src/i18n';
import { asyncGameDialog } from '../src/services/asyncGameView';
import { loadCode } from '../src/services/loadCode';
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
const gamePage = async () => ({ ok: true, text: async () => PAGE_MARKERS.join('') });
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
    async () => ({ ok: true, text: async () => '<title>Welcome</title><div id="app">' }),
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
  const { root, tap } = await missingView(name, { [KEEP_PROGRESS]: () => false });
  await tap('Reload the game');
  await settle();
  expect(location.reload).not.toHaveBeenCalled();
  expect(nodeText(notice(root))).toContain('Your latest progress is not saved');
  await tap('Reload anyway');
  expect(location.reload).toHaveBeenCalledOnce();
});

it('never takes a tap on an unreachable page for a yes to losing progress', async () => {
  const { root, tap } = await missingView('dialog', { [KEEP_PROGRESS]: () => false });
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
  const { tap } = await missingView('dialog', { [KEEP_PROGRESS]: () => false });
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
  expect(button(second.root, 'Reload the game').props.disabled).toBe(true);
  await second.tap('Reload the game');
  expect(page).toHaveBeenCalledOnce();
  answer(await gamePage());
  await reloading;
  expect(location.reload).toHaveBeenCalledOnce();
  closeFirst();
});

it('knows the game’s page by what every release of it has', () => {
  const html = readFileSync('index.html', 'utf8');
  for (const marker of PAGE_MARKERS) expect(html).toContain(marker);
});

it('closes a dialog whose download stalls, then offers the reload', async () => {
  vi.useFakeTimers();
  try {
    const close = vi.fn();
    const Slow = asyncGameDialog(() => new Promise(() => {}), 'Town Honours');
    const mounted = mountComponent(Slow, { onClose: close });
    unmount = mounted.unmount;
    expect(button(mounted.root, '×')).toBeFalsy();
    await vi.advanceTimersByTimeAsync(500);
    expect(nodeText(mounted.root)).toContain('Loading…');
    button(mounted.root, '×').props.onClick();
    expect(close).toHaveBeenCalledOnce();
    expect(button(mounted.root, 'Reload the game')).toBeFalsy();
    await vi.advanceTimersByTimeAsync(15000);
    expect(button(mounted.root, 'Reload the game')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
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
  ]) {
    const [message] = await lint(panel, code);
    expect(message, code).toContain('asyncGameDialog');
  }
  for (const file of [panel, 'src/game/engine/newRule.js'])
    expect((await lint(file, 'location.reload();\n'))[0]).toContain('usePageReload');
  expect((await lint('src/game/engine/newRule.js', 'Math.random();\n'))[0]).toContain('gameRandom');
  for (const code of [
    "import { ref } from 'vue';\nexport default ref(0);\n",
    `export default asyncGameView(() => ${load}, 'Loading…');\n`,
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
