import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import { createTown } from '../src/data/town';
import { freshProfile } from '../src/stores/campaignStore';

const { scheduled } = vi.hoisted(() => ({ scheduled: vi.fn() }));
vi.mock('../src/services/syncScheduler', () => ({
  createSyncScheduler: () => ({ schedule: scheduled, resume() {}, dispose() {} }),
}));
vi.mock('../src/services/syncIdle', () => ({ deferSync() {}, waitForSyncIdle: async () => {} }));
vi.mock('../src/services/recoveryStore', () => ({
  recoveryStore: { put: async () => {}, removeUpload: async () => {}, list: async () => [] },
}));
const settle = async () => {
  for (let i = 0; i < 8; i++) await nextTick();
};
let full, unmount, campaign, game, townStorage;

const remote = (revision, coins) => ({
  townId: '11111111-1111-4111-8111-111111111111',
  name: 'Acre Hollow',
  revision,
  updatedAt: revision,
  profile: { ...freshProfile(), town: { ...createTown(), coins } },
});
let cloudTown, account;
// The real game shell with an account town open. Loading it takes seconds on a busy machine.
beforeEach(async ({ task }) => {
  const guest = task.name.includes('attached');
  vi.resetModules();
  const saves = new Map();
  full = false;
  cloudTown = remote(1, 5);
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
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, title: '' }));
  vi.stubGlobal('location', new URL('https://hollow.test/'));
  vi.stubGlobal('history', { replaceState() {} });
  vi.stubGlobal('navigator', {
    locks: { request: async (name, options, callback) => callback({ name }) },
  });
  account = { id: 'account-a' };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => ({
      ok: true,
      json: async () =>
        structuredClone(
          url.endsWith('/account')
            ? { account, towns: guest ? [] : [cloudTown], csrf: 'test' }
            : cloudTown,
        ),
    })),
  );
  ({ townStorage } = await import('../src/services/townStorage'));
  townStorage.account(account, true);
  if (guest) townStorage.ensure(cloudTown.profile);
  else {
    townStorage.remember(cloudTown, account.id);
    townStorage.select(cloudTown.townId, account.id);
  }
  const { default: CloudRoot } = await import('../src/components/CloudRoot.vue');
  const { clientComponent, mountComponent } = await import('./helpers/componentMount');
  const { createPinia, setActivePinia } = await import('pinia');
  const pinia = createPinia();
  setActivePinia(pinia);
  let shell;
  const Root = clientComponent(CloudRoot, 'src/components/CloudRoot.vue', '<p></p>', (state) => {
    shell = state;
  });
  ({ unmount } = mountComponent(Root, {}, { pinia }));
  campaign = (await import('../src/stores/campaignStore')).useCampaignStore();
  game = (await import('../src/stores/gameStore')).useGameStore();
  await vi.waitFor(() => expect(shell.ready.value && !shell.cloud.busy).toBe(true));
}, 30000);
afterEach(() => {
  unmount?.();
  vi.unstubAllGlobals();
});
// An action whose save fails is undone; only the warning stays.
function failSaving() {
  full = true;
  expect(campaign.commit({ townProjectFocus: null })).toBe(false);
  expect(campaign.saveWarning).toContain('not saving');
  full = false;
}

it('looks for a waiting cloud copy when saving recovers and when a puzzle ends', async () => {
  const { storedInFull } = await import('../src/services/syncService');
  // Whether each look for sync work found a town that is stored in full.
  const looks = [];
  scheduled.mockImplementation(() => looks.push(storedInFull(game, campaign)));
  failSaving();
  await settle();
  expect(looks).not.toContain(true);
  // Nothing changed since the last stored save, so the storage itself reports no change.
  expect(campaign.save()).toBe(true);
  await settle();
  expect(looks.at(-1)).toBe(true);
  game.sessionActive = true;
  failSaving();
  await settle();
  looks.length = 0;
  game.sessionActive = false;
  await settle();
  expect(campaign.saveWarning).toBe('');
  expect(looks.at(-1)).toBe(true);
});

it('saves again before a sync, so a newer cloud save can load after a failed save', async () => {
  const { syncNow } = await import('../src/services/cloudProfile');
  expect(campaign.town.coins).toBe(5);
  failSaving();
  cloudTown = remote(2, 20);
  expect(await syncNow({ retryRejected: true })).toBe(true);
  expect(campaign.saveWarning).toBe('');
  expect(townStorage.active().meta.conflict).toBeNull();
  expect(campaign.town.coins).toBe(20);
});

it('follows the account stored for every tab on return, even when its event was missed', async () => {
  const { cloud } = await import('../src/services/cloudProfile');
  const comeBack = async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
  };
  account = { id: 'account-b' };
  townStorage.account(account, true);
  await comeBack();
  expect(cloud.account?.id).toBe('account-b');
  townStorage.logout();
  await comeBack();
  expect(cloud.account).toBeNull();
  // A signed-out tab has no account of its own to check.
  account = { id: 'account-a' };
  townStorage.account(account, true);
  await comeBack();
  expect(cloud.account?.id).toBe('account-a');
});

it('keeps progress made while a town is attached, though the device was full then', async () => {
  const { attachLocal } = await import('../src/services/cloudProfile');
  campaign.town.coins = 250;
  expect(campaign.save()).toBe(true);
  fetch.mockImplementationOnce(async (_url, options) => {
    cloudTown = { ...cloudTown, ...JSON.parse(options.body), revision: 1 };
    full = true;
    expect(campaign.upgradeBuilding('well', 0)).toBe(true);
    expect(campaign.saveWarning).toContain('not saving');
    full = false;
    return { ok: true, json: async () => structuredClone(cloudTown) };
  });
  await attachLocal('Green Acres');
  expect(townStorage.active().meta.owner).toBe('account-a');
  expect(townStorage.active().profile.town.buildings.well).toBe(1);
  await vi.waitFor(() => expect(campaign.town.buildings.well).toBe(1));
});
