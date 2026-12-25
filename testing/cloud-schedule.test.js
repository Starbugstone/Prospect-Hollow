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
// Shows what it loaded for the account it was opened with, as the real one does.
const CommunityPanel = {
  setup() {
    const { id } = shell.cloud.account;
    return () => `Favourites of ${id}`;
  },
};
const settle = async () => {
  for (let i = 0; i < 8; i++) await nextTick();
};
let full, unmount, campaign, game, townStorage, shell, root;

const remote = (revision, coins) => ({
  townId: '11111111-1111-4111-8111-111111111111',
  name: 'Acre Hollow',
  revision,
  updatedAt: revision,
  profile: { ...freshProfile(), town: { ...createTown(), coins } },
});
let cloudTown, account, refused;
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
  refused = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => ({
      ok: !refused,
      status: refused ? 409 : 200,
      json: async () =>
        refused
          ? { error: 'The account changed.', code: 'account_changed' }
          : structuredClone(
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
  const { default: OfficePanel } = await import('../src/components/account/AccountPanel.vue');
  const { clientComponent, mountComponent } = await import('./helpers/componentMount');
  const AccountPanel = clientComponent(OfficePanel, 'src/components/account/AccountPanel.vue');
  const { createPinia, setActivePinia } = await import('pinia');
  const pinia = createPinia();
  setActivePinia(pinia);
  // The shell with its real panel tags; the game itself stays out.
  const path = 'src/components/CloudRoot.vue';
  const { find, sfc } = await import('./helpers/componentFragments');
  const panels = ['AccountPanel', 'CommunityPanel'].map(
    (tag) => find(sfc(path).template.ast, (node) => node.tag === tag).loc.source,
  );
  const Root = clientComponent(CloudRoot, path, panels.join(''), (state) => {
    shell = state;
    state.CommunityPanel = CommunityPanel;
    state.AccountPanel = AccountPanel;
  });
  ({ root, unmount } = mountComponent(Root, {}, { pinia }));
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

const comeBack = async () => {
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
};
const accountReads = () => fetch.mock.calls.filter(([url]) => url.endsWith('/account')).length;

it('follows the account stored for every tab on return, even when its event was missed', async () => {
  const { nodeText } = await import('./helpers/componentMount');
  const { cloud } = shell;
  shell.communityOpen.value = true;
  await settle();
  expect(nodeText(root)).toContain('Favourites of account-a');
  account = { id: 'account-b' };
  townStorage.account(account, true);
  await comeBack();
  expect(cloud.account?.id).toBe('account-b');
  // The community panel holds nothing of the first account any more.
  expect(nodeText(root)).toContain('Favourites of account-b');
  townStorage.logout();
  await comeBack();
  expect(cloud.account).toBeNull();
  expect(nodeText(root)).not.toContain('Favourites');
  // A signed-out tab has no account of its own to check.
  account = { id: 'account-a' };
  townStorage.account(account, true);
  await comeBack();
  expect(cloud.account?.id).toBe('account-a');
});

it('follows a new sign-in to the same account, whose session replaced this tab’s', async () => {
  const { cloud } = shell;
  cloud.sessionExpired = true;
  cloud.csrf = 'old-session';
  townStorage.account(account, true);
  await comeBack();
  expect(cloud.sessionExpired).toBe(false);
  await vi.waitFor(() => expect(cloud.csrf).toBe('test'));
});

// Whoever opened a sign-in link may put it away, and someone else may use this browser next.
it.each(['Not now', 'another sign-in', 'another player came and went'])(
  'never offers the next player the sign-in link of the last: %s',
  async (reason) => {
    const { findNode, nodeText } = await import('./helpers/componentMount');
    townStorage.logout();
    await comeBack();
    location.hash = '#login=link-of-the-first-player';
    window.dispatchEvent(new Event('hashchange'));
    location.hash = '';
    await vi.waitFor(() => expect(nodeText(root)).toContain('You opened a sign-in link.'));
    if (reason === 'Not now') {
      const later = findNode(
        root,
        (node) => node.type === 'button' && nodeText(node).trim() === reason,
      );
      later.props.onClick();
    } else {
      account = { id: 'account-b' };
      townStorage.account(account, true);
      // A tab that slept sees only the end of it.
      if (reason === 'another sign-in') await comeBack();
      townStorage.logout();
      await comeBack();
      expect(nodeText(root)).not.toContain('You opened a sign-in link.');
      expect(nodeText(root)).toContain('Email me a sign-in link');
    }
    shell.accountOpen.value = false;
    await settle();
    shell.accountOpen.value = true;
    await settle();
    expect(nodeText(root)).toContain('Email me a sign-in link');
  },
);

it('keeps the sign-in link of a player whose own session ended in another tab', async () => {
  const { nodeText } = await import('./helpers/componentMount');
  location.hash = '#login=link-of-the-same-player';
  window.dispatchEvent(new Event('hashchange'));
  location.hash = '';
  townStorage.expireSession();
  await comeBack();
  expect(shell.cloud.sessionExpired).toBe(true);
  await vi.waitFor(() => expect(nodeText(root)).toContain('You opened a sign-in link.'));
});

it('stays out of an account it had to leave until another sign-in is stored', async () => {
  const { cloud } = shell;
  const { refreshAccount } = await import('../src/services/cloudProfile');
  const { ACCOUNT_KEY } = await import('../src/services/townStorage');
  const stored = () =>
    window.dispatchEvent(Object.assign(new Event('storage'), { key: ACCOUNT_KEY }));
  refused = true;
  await expect(refreshAccount()).rejects.toMatchObject({ status: 409 });
  expect(cloud.account).toBeNull();
  // The sign-in form stays as it is, with the link the player is about to paste.
  const reads = accountReads();
  await comeBack();
  townStorage.account({ ...account, distinctions: {} });
  stored();
  await settle();
  expect(cloud.account).toBeNull();
  expect(accountReads()).toBe(reads);
  refused = false;
  townStorage.account(account, true);
  stored();
  await vi.waitFor(() => expect(cloud.csrf).toBe('test'));
  expect(cloud.account.id).toBe('account-a');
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

it('saves a town marked missing again when it is opened and the account has it', async () => {
  const { townKey, TOWN_CHANGED } = await import('../src/services/townStorage');
  const other = { ...cloudTown, townId: '22222222-2222-4222-8222-222222222222', name: 'Other' };
  const open = async ({ townId }) => {
    townStorage.select(townId, account.id);
    window.dispatchEvent(new Event(TOWN_CHANGED));
    await vi.waitFor(() =>
      expect(shell.ready.value && shell.loadedKey).toBe(townKey(townId, account.id)),
    );
  };
  const { townCoordinator } = await import('../src/services/townCoordinator');
  const store = (id, write) => townCoordinator.run(townKey(id, account.id), async () => write());
  await store(other.townId, () => townStorage.remember(other, account.id));
  await open(other);
  await store(cloudTown.townId, () =>
    townStorage.mutate(cloudTown.townId, account.id, (entry) => {
      entry.meta.missing = true;
    }),
  );
  await open(cloudTown);
  await vi.waitFor(() => expect(townStorage.activeMeta().missing).toBe(false));
});
