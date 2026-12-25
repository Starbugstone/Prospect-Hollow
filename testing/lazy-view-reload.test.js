import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { ESLint } from 'eslint';
import { createPinia, setActivePinia } from 'pinia';
import HonourCollectionHost from '../src/components/honours/HonourCollectionHost.vue';
import TownMoonView from '../src/components/town/TownMoonView.vue';
import TownScene from '../src/components/town/TownScene.vue';
import { useHonourNavigation } from '../src/composables/useHonourNavigation';
import { useGraphicsRecovery } from '../src/composables/useGraphicsRecovery';
import { createTown } from '../src/data/town';
import { loadFrench, setLocale, t } from '../src/i18n';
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
vi.mock('../src/components/LazyDialogError.vue', async (importOriginal) => {
  const { clientComponent } = await import('./helpers/componentMount');
  const dialog = (await importOriginal()).default;
  return { default: clientComponent(dialog, 'src/components/LazyDialogError.vue') };
});

let unmount;
beforeAll(loadFrench);
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('location', { reload: vi.fn() });
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('document', {
    activeElement: null,
    documentElement: {},
    body: { nodeName: 'BODY' },
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  });
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 });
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
    button(mounted.root, reload).props.onClick();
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
  button(mounted.root, reload).props.onClick();
  expect(location.reload).toHaveBeenCalledOnce();
});

function valley(prepare) {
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
  const mounted = mountComponent(Scene, { town: createTown(), now: 0, needChips: [] }, { pinia });
  unmount = mounted.unmount;
  return { root: mounted.root, state };
}
const notice = (root) => findNode(root, (node) => node.props.role === 'alert');

it.each(LANGUAGES)('offers a reload for a valley that cannot load (%s)', async (locale, reload) => {
  await setLocale(locale);
  const { root } = valley();
  await vi.waitFor(() => expect(notice(root)).toBeTruthy());
  expect(button(root, t('Try again'))).toBeFalsy();
  expect(nodeText(notice(root))).toContain(t('This view could not load'));
  button(root, reload).props.onClick();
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

it('keeps a lazy view without a reload out of the game', async () => {
  const lint = async (code) =>
    (await new ESLint().lintText(code, { filePath: 'src/components/NewPanel.js' }))[0].messages
      .filter(({ ruleId }) => ruleId === 'no-restricted-imports')
      .map(({ message }) => message);
  const [message] = await lint(
    "import { defineAsyncComponent } from 'vue';\nexport default defineAsyncComponent(() => 0);\n",
  );
  expect(message).toContain('asyncGameDialog');
  expect(await lint("import { ref } from 'vue';\nexport default ref(0);\n")).toEqual([]);
});
