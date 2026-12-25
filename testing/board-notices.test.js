import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { h, ref } from 'vue';
import TownScene from '../src/components/town/TownScene.vue';
import { createTown } from '../src/data/town';
import { prefetchBoard } from '../src/game/phaser/loadBoard';
import { asyncGameView } from '../src/services/asyncGameView';
import { clientComponent, findNode, mountComponent, settle } from './helpers/componentMount';

const scene = vi.hoisted(() => ({ handlers: null }));
vi.mock('../src/game/phaser/loadBoard', () => ({ prefetchBoard: vi.fn() }));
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
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {}, devicePixelRatio: 1 });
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

// A puzzle can arrive from another window already won, before either download is in.
it('shows one notice over the mine while the results of a won puzzle load', async () => {
  const cleared = ref(true);
  const never = () => new Promise(() => {});
  const Board = asyncGameView(never, 'Loading your mine…', { hidden: () => cleared.value });
  const Results = asyncGameView(never, 'Loading your mine…', { cover: true });
  const mounted = mountComponent({
    render: () => [h(Board), cleared.value ? h(Results) : null],
  });
  unmount = mounted.unmount;
  const notices = () => {
    const found = [];
    findNode(mounted.root, (node) => {
      if (node.type === 'section') found.push(String(node.props.class));
      return false;
    });
    return found;
  };
  // At once, not after the usual delay.
  expect(notices()).toEqual([expect.stringContaining('is-cover')]);
  await new Promise((resolve) => setTimeout(resolve, 200));
  expect(notices()).toHaveLength(1);
  // The next puzzle speaks for itself again.
  cleared.value = false;
  await settle();
  expect(notices()).toEqual([expect.not.stringContaining('is-cover')]);
});
