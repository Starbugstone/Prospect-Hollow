import { afterEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { clientComponent, mountComponent, settle } from './helpers/componentMount';

const { scheduled } = vi.hoisted(() => ({ scheduled: vi.fn() }));
vi.mock('../src/services/syncScheduler', () => ({
  createSyncScheduler: () => ({ schedule: scheduled, resume() {}, dispose() {} }),
}));
afterEach(() => vi.unstubAllGlobals());

// Loading the whole game shell takes seconds on a busy machine.
it('looks for a waiting cloud copy when saving recovers and when a puzzle ends', async () => {
  const saves = new Map();
  let full = false;
  vi.stubGlobal('localStorage', {
    get length() {
      return saves.size;
    },
    key: (index) => [...saves.keys()][index] ?? null,
    getItem: (key) => saves.get(key) ?? null,
    setItem: (key, value) => {
      if (full) throw new DOMException('Storage is full', 'QuotaExceededError');
      saves.set(key, value);
    },
    removeItem: (key) => saves.delete(key),
  });
  const page = new EventTarget();
  vi.stubGlobal('window', page);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, title: '' }));
  vi.stubGlobal('location', new URL('https://hollow.test/'));
  vi.stubGlobal('history', { replaceState() {} });
  vi.stubGlobal('navigator', {
    locks: { request: async (name, options, callback) => callback({ name }) },
  });
  const { default: CloudRoot } = await import('../src/components/CloudRoot.vue');
  const { useCampaignStore } = await import('../src/stores/campaignStore');
  const { useGameStore } = await import('../src/stores/gameStore');
  const { storedInFull } = await import('../src/services/syncService');
  const pinia = createPinia();
  setActivePinia(pinia);
  const Root = clientComponent(CloudRoot, 'src/components/CloudRoot.vue', '<p></p>');
  const { unmount } = mountComponent(Root, {}, { pinia });
  try {
    await settle();
    const campaign = useCampaignStore(),
      game = useGameStore();
    // Whether each look for sync work found a town that is stored in full.
    const looks = [];
    scheduled.mockImplementation(() => looks.push(storedInFull(game, campaign)));
    full = true;
    expect(campaign.save()).toBe(false);
    await settle();
    expect(looks).not.toContain(true);
    full = false;
    expect(campaign.save()).toBe(true);
    await settle();
    expect(looks.at(-1)).toBe(true);
    game.sessionActive = true;
    await settle();
    looks.length = 0;
    game.sessionActive = false;
    await settle();
    expect(looks).toEqual([true]);
  } finally {
    unmount();
  }
}, 30000);
