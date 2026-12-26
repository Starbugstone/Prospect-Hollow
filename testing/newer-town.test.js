import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Vue from 'vue';
import { renderToString } from 'vue/server-renderer';
import { SAVE_SCHEMA_VERSION } from '../src/data/saveFormat';
import { createTown } from '../src/data/town';
import { freshProfile } from '../src/stores/campaignStore';

vi.mock('../src/services/syncIdle', () => ({ deferSync() {}, waitForSyncIdle: async () => {} }));
const { backups } = vi.hoisted(() => ({ backups: [] }));
vi.mock('../src/services/recoveryStore', () => ({
  recoveryStore: {
    put: async (copy) => void backups.push(structuredClone(copy)),
    putUpload: async () => {},
    getUpload: async () => null,
    removeUpload: async () => {},
    list: async () => [],
  },
}));

// A game left open meets a town that a newer version saved (docs/backend/production.md).
const record = { score: 900, stars: 3 };
const save = (revision, { newer = false, records = { 1: record } } = {}) => ({
  townId: '11111111-1111-4111-8111-111111111111',
  name: 'Acre Hollow',
  revision,
  updatedAt: revision,
  profile: {
    ...freshProfile(),
    schemaVersion: SAVE_SCHEMA_VERSION + (newer ? 1 : 0),
    records,
    town: { ...createTown(), buildings: { ...createTown().buildings, museum: 1 } },
  },
});
let cloudTown, answer, reload, session, unmount, beforePuzzle, shell, campaign, game, townStorage;

async function open() {
  vi.resetModules();
  ({ townStorage } = await import('../src/services/townStorage'));
  if (!townStorage.auth().account) {
    townStorage.account({ id: 'account-a' }, true);
    townStorage.remember(cloudTown, 'account-a');
    townStorage.select(cloudTown.townId, 'account-a');
  }
  const { default: CloudRoot } = await import('../src/components/CloudRoot.vue');
  const { clientComponent, mountComponent } = await import('./helpers/componentMount');
  const { createPinia, setActivePinia } = await import('pinia');
  const pinia = createPinia();
  setActivePinia(pinia);
  const Root = clientComponent(
    CloudRoot,
    'src/components/CloudRoot.vue',
    '<AnyView />',
    (state) => {
      shell = state;
    },
  );
  Root.components = {
    AnyView: {
      setup() {
        beforePuzzle = Vue.inject('beforePuzzle');
        return () => null;
      },
    },
  };
  ({ unmount } = mountComponent(Root, {}, { pinia }));
  campaign = (await import('../src/stores/campaignStore')).useCampaignStore();
  game = (await import('../src/stores/gameStore')).useGameStore();
}
const settled = () => vi.waitFor(() => expect(shell.ready.value && !shell.cloud.busy).toBe(true));

beforeEach(async () => {
  const saves = new Map();
  session = new Map();
  backups.length = 0;
  const storage = (values) => ({
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  });
  vi.stubGlobal('localStorage', storage(saves));
  vi.stubGlobal('sessionStorage', storage(session));
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, title: '' }));
  reload = vi.fn();
  vi.stubGlobal('location', Object.assign(new URL('https://hollow.test/play'), { reload }));
  vi.stubGlobal('history', { replaceState() {}, pushState() {} });
  vi.stubGlobal('navigator', {
    onLine: true,
    locks: { request: async (name, options, callback) => callback({ name }) },
  });
  cloudTown = save(1);
  answer = async () => cloudTown;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      const body = url.endsWith('/account')
        ? { account: { id: 'account-a' }, towns: [cloudTown], csrf: 'test' }
        : await answer(url);
      return { ok: true, status: 200, json: async () => structuredClone(body) };
    }),
  );
  await open();
  await settled();
}, 30000);
afterEach(() => {
  unmount?.();
  vi.unstubAllGlobals();
});
const cloudSaves = (newer) => (cloudTown = save(cloudTown.revision + 1, newer));
const stored = () => townStorage.active().profile;

it('reloads the page once for a town a newer version saved, and plays nothing on it', async () => {
  expect(campaign.canPlay(1)).toBe(true);
  cloudSaves({ newer: true });
  await shell.syncNow();
  expect(campaign.needsUpdate).toBe(true);
  expect(reload).toHaveBeenCalledOnce();
  expect(campaign.canPlay(1)).toBe(false);
  expect(campaign.canPlay(1, 'continuous')).toBe(false);
  const kept = JSON.stringify(stored());

  // The host still serves this version: the town opens to look at, without another reload.
  unmount();
  await open();
  await settled();
  expect(reload).toHaveBeenCalledOnce();
  expect(campaign.saveWarning).toContain('needs a newer version');
  expect(campaign.canPlay(1)).toBe(false);
  expect(campaign.save()).toBe(false);
  expect(JSON.stringify(stored())).toBe(kept);
});

it('opens a newer town it finds on this device by reloading once', async () => {
  unmount();
  const key = townStorage.selectedKey();
  const root = JSON.parse(localStorage.getItem(key));
  localStorage.setItem(key, JSON.stringify({ ...root, schemaVersion: SAVE_SCHEMA_VERSION + 1 }));
  await open();
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
});

it('may reload again once this version could open the town in between', async () => {
  session.set('prospect-update-tried', '1');
  unmount();
  await open();
  await settled();
  expect(session.has('prospect-update-tried')).toBe(false);
  cloudSaves({ newer: true });
  await shell.syncNow();
  expect(reload).toHaveBeenCalledOnce();
});

it('never reloads without session storage, where it could repeat for ever', async () => {
  vi.stubGlobal('sessionStorage', {
    getItem: () => null,
    setItem() {
      throw new DOMException('Denied', 'SecurityError');
    },
    removeItem() {},
  });
  cloudSaves({ newer: true });
  await shell.syncNow();
  expect(reload).not.toHaveBeenCalled();
  expect(campaign.canPlay(1)).toBe(false);
});

it('leaves a running puzzle alone, keeps its win as a backup, then reloads', async () => {
  game.startLevel(1);
  cloudSaves({ newer: true });
  await shell.syncNow();
  expect(reload).not.toHaveBeenCalled();
  campaign.recordVictory({ id: 1, score: 5000, target: 1, combo: 1, runId: game.runId });
  expect(stored().records[1].score).toBe(5000);
  game.exitLevel();
  await shell.syncNow();
  expect(reload).toHaveBeenCalledOnce();
  expect(stored().schemaVersion).toBe(SAVE_SCHEMA_VERSION + 1);
  expect(backups.map((copy) => [copy.reason, copy.profile.records[1].score])).toEqual([
    ['desync', 5000],
  ]);
});

describe('before a puzzle', () => {
  it('finds a save the open tab has not seen', async () => {
    cloudSaves({ newer: true });
    await beforePuzzle();
    expect(campaign.canPlay(1)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
  });
  it('asks again when a sync that is running may have read the cloud too early', async () => {
    let reply;
    const early = structuredClone(cloudTown);
    answer = () => new Promise((resolve) => (reply = () => resolve(early)));
    const running = shell.syncNow();
    await vi.waitFor(() => expect(reply).toBeTypeOf('function'));
    cloudSaves({ newer: true });
    const checked = beforePuzzle();
    answer = async () => cloudTown;
    reply();
    await Promise.all([running, checked]);
    expect(campaign.canPlay(1)).toBe(false);
  });
  it('lets the puzzle start offline, on a failure and on a slow connection', async () => {
    const asked = fetch.mock.calls.length;
    navigator.onLine = false;
    await beforePuzzle();
    expect(fetch.mock.calls).toHaveLength(asked);
    navigator.onLine = true;
    answer = async () => {
      throw new TypeError('Failed to fetch');
    };
    await beforePuzzle();
    answer = () => new Promise(() => {});
    vi.useFakeTimers();
    try {
      const waited = beforePuzzle();
      await vi.advanceTimersByTimeAsync(3000);
      await waited;
    } finally {
      vi.useRealTimers();
    }
    expect(campaign.canPlay(1)).toBe(true);
  });
});

it('checks the cloud before the mine opens, and opens it once', async () => {
  const { default: App } = await import('../src/App.vue');
  let state, checked;
  const check = vi.fn(() => new Promise((resolve) => (checked = resolve)));
  const app = Vue.createSSRApp({
    ...App,
    ssrRender: () => {},
    setup: (props, context) => (state = App.setup(props, context)),
  });
  app.provide('beforePuzzle', check);
  app.use((await import('pinia')).getActivePinia());
  window.scrollTo = () => {};
  await renderToString(app);
  const starts = vi.spyOn(game, 'startLevel');
  state.startLevel(1);
  state.startLevel(1);
  expect(check).toHaveBeenCalledOnce();
  expect(starts).not.toHaveBeenCalled();
  checked();
  await vi.waitFor(() => expect(starts).toHaveBeenCalledOnce());
  game.exitLevel();
  // The check loaded a newer town: no puzzle opens on it.
  state.startLevel(1);
  campaign.needsUpdate = true;
  checked();
  await new Promise((resolve) => setTimeout(resolve));
  expect(starts).toHaveBeenCalledOnce();
});
