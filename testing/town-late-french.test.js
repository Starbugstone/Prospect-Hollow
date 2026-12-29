import { expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import fr from '../src/i18n/fr.json';

// French text that arrives after a failed download must also rename the buildings the 3D
// valley already painted, though the language itself never changed.
it('renames the painted valley when French text arrives late', async () => {
  const online = [];
  vi.resetModules();
  vi.doMock('../src/i18n/fr.json', () => {
    throw new Error('Failed to fetch dynamically imported module');
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal('addEventListener', (type, listener) => type === 'online' && online.push(listener));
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
  let unmount;
  try {
    const i18n = await import('../src/i18n');
    i18n.setLocale('fr');
    await i18n.problemFrench();
    const { default: TownScene } = await import('../src/components/town/TownScene.vue');
    const { createTown } = await import('../src/data/town');
    const { clientComponent, mountComponent } = await import('./helpers/componentMount');
    const calls = { animals: [], vipArrivals: { reset() {} }, changeTown: vi.fn() };
    const scene = new Proxy(calls, { get: (_, key) => (calls[key] ??= vi.fn()) });
    let state;
    const Scene = clientComponent(
      TownScene,
      'src/components/town/TownScene.vue',
      undefined,
      (setup) => {
        setup.scene = scene;
        state = setup;
      },
    );
    const pinia = createPinia();
    setActivePinia(pinia);
    ({ unmount } = mountComponent(Scene, { town: createTown(), now: 0, needChips: [] }, { pinia }));
    await state.update();
    expect(calls.changeTown.mock.lastCall[1].farm).toBe('Farm');
    scene.setLiveVisitors.mockClear();
    await online[0]();
    await vi.waitFor(() => expect(calls.changeTown.mock.lastCall[1].farm).toBe(fr.Farm));
    // The visitors' labels are drawn again too.
    expect(scene.setLiveVisitors).toHaveBeenCalled();
  } finally {
    unmount?.();
    vi.doUnmock('../src/i18n/fr.json');
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.resetModules();
  }
});
