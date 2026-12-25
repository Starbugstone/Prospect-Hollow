import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { h } from 'vue';
import App from '../src/App.vue';
import TownScene from '../src/components/town/TownScene.vue';
import { createTown } from '../src/data/town';
import { loadBoard, loadVictory, prefetchBoard } from '../src/game/phaser/loadBoard';
import { loadTown } from '../src/services/loadTown';
import { useCampaignStore } from '../src/stores/campaignStore';
import { useGameStore } from '../src/stores/gameStore';
import { find, sfc } from './helpers/componentFragments';
import { clientComponent, findNode, mountComponent, settle } from './helpers/componentMount';

const scene = vi.hoisted(() => ({ handlers: null }));
vi.mock('../src/game/phaser/loadBoard', () => ({
  loadBoard: vi.fn(),
  loadVictory: vi.fn(),
  prefetchBoard: vi.fn(),
}));
const importTown = vi.hoisted(() => vi.fn());
vi.mock('../src/services/loadTown', async () => {
  const { sharedLoader } = await import('../src/services/loadCode');
  return { loadTown: sharedLoader(importTown) };
});
vi.mock('../src/game/town/TownDiorama', () => ({
  TownDiorama: function (_canvas, handlers) {
    scene.handlers = handlers;
    const calls = { animals: [], vipArrivals: { reset() {} } };
    return new Proxy(calls, { get: (_, key) => (calls[key] ??= vi.fn()) });
  },
}));
vi.mock('../src/components/GameViewStatus.vue', async (importOriginal) => {
  const { clientComponent } = await import('./helpers/componentMount');
  const status = (await importOriginal()).default;
  return { default: clientComponent(status, 'src/components/GameViewStatus.vue') };
});

let unmount;
beforeEach(() => {
  scene.handlers = null;
  prefetchBoard.mockClear();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal('document', {
    activeElement: null,
    body: { nodeName: 'BODY' },
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  });
  vi.stubGlobal('window', {
    addEventListener() {},
    removeEventListener() {},
    scrollTo() {},
    devicePixelRatio: 1,
  });
  vi.stubGlobal('location', { pathname: '/play' });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  unmount?.();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  ['the owner', false, true],
  ['a visitor of a shared town', true, false],
])('loads the mine early for %s: %s', async (_who, readOnly, early) => {
  const pinia = createPinia();
  setActivePinia(pinia);
  let state;
  const Scene = clientComponent(TownScene, 'src/components/town/TownScene.vue', undefined, (s) => {
    state = s;
  });
  ({ unmount } = mountComponent(
    Scene,
    { town: createTown(), now: 0, needChips: [], readOnly },
    { pinia },
  ));
  await vi.waitFor(() => expect(scene.handlers).toBeTruthy());
  scene.handlers.onFirstFrame();
  // The early load runs between frames.
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(prefetchBoard.mock.calls.length > 0).toBe(early);
  prefetchBoard.mockClear();
  state.warmMine('well');
  expect(prefetchBoard).not.toHaveBeenCalled();
  state.warmMine('mine');
  expect(prefetchBoard.mock.calls.length > 0).toBe(early);
});

const APP = 'src/App.vue';
// The app's own mine, board and results, with its real state and handlers around them.
function mine() {
  const app = sfc(APP).template.ast;
  const source = (match) => find(app, match).loc.source;
  const template = [
    source((node) => node.props?.some(({ value }) => value?.content === 'board-canvas-target')),
    source((node) => node.tag === 'BoardHost'),
    source((node) => node.tag === 'VictoryModal'),
  ].join('');
  const pinia = createPinia();
  setActivePinia(pinia);
  const campaign = useCampaignStore();
  campaign.records = { 1: { score: 100, stars: 1 } };
  const mounted = mountComponent(clientComponent(App, APP, template), {}, { pinia });
  unmount = mounted.unmount;
  const game = useGameStore();
  game.setAudioManager(null);
  const all = (match) => {
    const found = [];
    findNode(mounted.root, (node) => void (match(node) && found.push(node)));
    return found;
  };
  return {
    game,
    notices: () => all(({ props }) => String(props.class).includes('game-view-status')),
    view: (name) => all(({ props }) => props['data-view'] === name)[0],
    views: (name) => all(({ props }) => props['data-view'] === name),
  };
}
const view = (name) => ({
  emits: ['next'],
  inheritAttrs: false,
  setup:
    (_, { emit }) =>
    () =>
      h('div', { 'data-view': name, onNext: () => emit('next') }),
});

it('shows one modal notice for a puzzle that arrives won, and gives the next one its board', async () => {
  const frames = [];
  vi.stubGlobal('requestAnimationFrame', (run) => frames.push(run));
  let arrive;
  loadVictory.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
  loadBoard.mockResolvedValue(view('board'));
  const { game, notices, view: shown } = mine();
  game.$patch({ sessionActive: true, levelCleared: true, currentLevelId: 1 });
  await settle();
  const [notice, ...others] = notices();
  expect(others).toEqual([]);
  expect(notice.type).toBe('dialog');
  notice.showModal = vi.fn();
  notice.focus = vi.fn();
  frames.forEach((run) => run());
  expect(notice.showModal).toHaveBeenCalledOnce();
  expect(notice.props.tabindex).toBe(-1);
  expect(notice.focus).toHaveBeenCalledOnce();
  // Longer than the delay after which an ordinary notice shows.
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(notices()).toHaveLength(1);
  arrive(view('results'));
  await settle();
  expect(notices()).toEqual([]);
  expect(loadBoard).not.toHaveBeenCalled();

  shown('results').props.onNext();
  await settle();
  expect(game).toMatchObject({ currentLevelId: 2, levelCleared: false });
  const board = shown('board');
  expect(board).toBeTruthy();
  // Winning keeps the board under the results; leaving the mine removes it.
  game.levelCleared = true;
  await settle();
  expect(shown('board')).toBe(board);
  game.exitLevel();
  await settle();
  expect(shown('board')).toBeFalsy();
});

// A tap on the mine, and a puzzle that arrives won: what each waits for, and its notices.
const WAITS = [
  ['board', loadBoard, false, ['status', 'alert']],
  ['results', loadVictory, true, ['dialog', 'alertdialog']],
];
function waiting(levelCleared) {
  const frames = [];
  vi.stubGlobal('requestAnimationFrame', (run) => frames.push(run));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  // Vue reports the failed download, which these tests expect.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const shown = mine();
  shown.game.$patch({ sessionActive: true, levelCleared, currentLevelId: 1 });
  return {
    ...shown,
    roles: () => shown.notices().map(({ props }) => props.role),
    // Draws the next frame; the notices record which of them take the focus.
    draw() {
      for (const notice of shown.notices())
        Object.assign(notice, { showModal: vi.fn(), focus: vi.fn() });
      frames.splice(0).forEach((run) => run());
    },
  };
}
const reloadButton = (notice) => findNode(notice, ({ type }) => type === 'button');

// The modal notice of the results leaves nothing else to tap, so it offers the reload early.
it.each(WAITS)('waits for a slow %s download', async (name, loader, won, [loading]) => {
  loader.mockClear();
  let arrive;
  loader.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
  const { roles, notices, views: shown } = waiting(won);
  // Just before 25 seconds, at 25 seconds and at 119.
  for (const [wait, reload] of [
    [24999, false],
    [1, won],
    [94000, won],
  ]) {
    await vi.advanceTimersByTimeAsync(wait);
    expect(roles()).toEqual([loading]);
    expect(!!reloadButton(notices()[0])).toBe(reload);
  }
  arrive(view(name));
  await settle();
  expect(roles()).toEqual([]);
  expect(shown(name)).toHaveLength(1);
  expect(loader).toHaveBeenCalledOnce();
});

it.each(WAITS)(
  'offers the reload when the %s connection hangs',
  async (name, loader, won, roles) => {
    loader.mockClear();
    let arrive;
    loader.mockReturnValue(new Promise((resolve) => (arrive = resolve)));
    const mounted = waiting(won);
    await vi.advanceTimersByTimeAsync(119900);
    expect(mounted.roles()).toEqual([roles[0]]);
    await vi.advanceTimersByTimeAsync(200);
    expect(mounted.roles()).toEqual([roles[1]]);
    expect(reloadButton(mounted.notices()[0])).toBeTruthy();
    // The download was only slow after all: its view replaces the notice, once.
    arrive(view(name));
    await settle();
    expect(mounted.roles()).toEqual([]);
    expect(mounted.views(name)).toHaveLength(1);
    expect(loader).toHaveBeenCalledOnce();
  },
);

it.each(WAITS)('offers the reload at once when the %s download fails', async (...wait) => {
  const [, loader, won, [, failed]] = wait;
  let fail;
  loader.mockReturnValue(new Promise((_, reject) => (fail = reject)));
  const { roles, notices, draw } = waiting(won);
  await vi.advanceTimersByTimeAsync(1000);
  draw();
  fail(new Error('Failed to fetch dynamically imported module'));
  await settle();
  expect(roles()).toEqual([failed]);
  const [notice] = notices();
  expect(reloadButton(notice)).toBeTruthy();
  draw();
  // A modal dialog focuses its first button when it opens, unless the notice takes the focus.
  expect(notice.showModal).toHaveBeenCalledTimes(won ? 1 : 0);
  expect(notice.focus).not.toHaveBeenCalled();
});

// Last here: a failed stylesheet holds back the village until the page is reloaded.
it('offers the reload for a village whose stylesheet failed while it warmed up', async () => {
  importTown
    .mockRejectedValueOnce(new Error('Unable to preload CSS for /assets/TownView.css'))
    .mockResolvedValue(view('unstyled village'));
  // As main.js does during the start.
  await loadTown().catch(() => {});
  const pinia = createPinia();
  setActivePinia(pinia);
  const Shell = clientComponent(App, APP, '<TownView />');
  const mounted = mountComponent(Shell, {}, { pinia });
  unmount = mounted.unmount;
  useGameStore().setAudioManager(null);
  const found = (match) => findNode(mounted.root, match);
  await vi.waitFor(() => expect(found(({ props }) => props.role === 'alert')).toBeTruthy());
  expect(found(({ type }) => type === 'button')).toBeTruthy();
  expect(found(({ props }) => props['data-view'])).toBeFalsy();
});
