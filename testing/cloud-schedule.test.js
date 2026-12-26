import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inject, nextTick } from 'vue';
import { SAVE_SCHEMA_VERSION } from '../src/data/saveFormat';
import { createTown } from '../src/data/town';
import { KEEP_PROGRESS, UNSAVED, UNSAVED_SESSION } from '../src/composables/usePageReload';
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
let full, refuses, unmount, campaign, game, townStorage, shell, root, keepProgress;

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
  refuses = () => false;
  cloudTown = remote(1, 5);
  vi.stubGlobal('localStorage', {
    get length() {
      return saves.size;
    },
    key: (index) => [...saves.keys()][index] ?? null,
    getItem: (key) => saves.get(key) ?? null,
    setItem: (key, value) => {
      if (full || refuses(value)) throw new DOMException('Storage is full', 'QuotaExceededError');
      saves.set(key, value);
    },
    removeItem: (key) => saves.delete(key),
  });
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, title: '' }));
  vi.stubGlobal('location', new URL('https://hollow.test/'));
  // Vue asks which document a text field is in.
  vi.stubGlobal('Document', class {});
  vi.stubGlobal('ShadowRoot', class {});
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
              url.endsWith('/account') || url.endsWith('/auth/confirm')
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
  const Root = clientComponent(CloudRoot, path, `${panels.join('')}<AnyView />`, (state) => {
    shell = state;
    state.CommunityPanel = CommunityPanel;
    state.AccountPanel = AccountPanel;
  });
  // Any view below the shell can ask it to keep the player's progress.
  Root.components = {
    AnyView: {
      setup() {
        keepProgress = inject(KEEP_PROGRESS);
        return () => null;
      },
    },
  };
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

it('stores the open town before a page reload, or says that it cannot', async () => {
  expect(keepProgress()).toBe('');
  failSaving();
  full = true;
  expect(keepProgress()).toBe(UNSAVED);
  full = false;
  expect(keepProgress()).toBe('');
  expect(campaign.saveWarning).toBe('');
  // A town from a newer version, or one that could not be read, stores nothing here.
  campaign.readOnly = true;
  expect(keepProgress()).toBe(UNSAVED_SESSION);
});

it('keeps an unfinished puzzle before a page reload, or says that it cannot', async () => {
  game.setAudioManager(null);
  game.bootstrap();
  game.startLevel(1);
  // The town fits on the device, but not with the board beside it.
  refuses = (value) => value.includes('"handoff":{');
  expect(keepProgress()).toBe(UNSAVED);
  expect(campaign.saveWarning).toBe('');
  expect(townStorage.handoff()).toBeNull();
  refuses = () => false;
  expect(keepProgress()).toBe('');
  expect(townStorage.handoff()).toMatchObject({ kept: true, state: { runId: game.runId } });
  // A won puzzle is already paid: only its town is stored.
  game.levelCleared = true;
  refuses = (value) => value.includes('"handoff":{');
  expect(keepProgress()).toBe('');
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

// A sign-in link belongs to whoever was here when it was opened or pasted.
const FORM = 'Email me a sign-in link',
  OPENED = 'You opened a sign-in link.';
const signInElsewhere = () => {
  account = { id: 'account-b' };
  townStorage.account(account, true);
};
const CHANGES = {
  'puts it away': async ({ press }) => press('Not now'),
  'follows a sign-in and a sign-out elsewhere': async ({ signedIn }) => {
    signInElsewhere();
    await comeBack();
    signedIn();
    townStorage.logout();
    await comeBack();
  },
  'slept through both': async () => {
    signInElsewhere();
    townStorage.logout();
    await comeBack();
  },
  'slept while another session came and expired': async () => {
    signInElsewhere();
    townStorage.expireSession();
    await comeBack();
  },
  'slept while its player signed in again and that session expired': async () => {
    townStorage.account({ id: 'account-a' }, true);
    townStorage.expireSession();
    await comeBack();
  },
  'slept while a full device could not keep another sign-in': async () => {
    townStorage.renewSession();
    await comeBack();
  },
  'signs in and out here': async ({ service, signedIn }) => {
    account = { id: 'account-b' };
    await service.confirmLogin('another-link');
    await settle();
    signedIn();
    service.disconnect();
  },
  'signs out here': async ({ service }) => service.disconnect(),
  'is told by the server that another player is signed in': async ({ service }) => {
    refused = true;
    await expect(service.refreshAccount()).rejects.toMatchObject({ status: 409 });
  },
};
const signedOut = [
  'follows a sign-in and a sign-out elsewhere',
  'slept through both',
  'slept while another session came and expired',
  'slept while a full device could not keep another sign-in',
  'signs in and out here',
];
const AGAIN = 'slept while its player signed in again and that session expired';
// Those end with somebody signed in, or need nobody to be.
const signedIn = Object.keys(CHANGES).filter(
  (change) =>
    ![
      'puts it away',
      'signs in and out here',
      'slept while a full device could not keep another sign-in',
    ].includes(change),
);
// Only the form takes a pasted link, so somebody signed in has none; "Not now" is about an
// opened one.
it.each([
  ...['puts it away', ...signedOut].map((change) => ['opened', 'signed out', change]),
  ...signedOut.map((change) => ['pasted', 'signed out', change]),
  ['opened', 'signed in and expired', AGAIN],
  ['pasted', 'signed in and expired', AGAIN],
  ...signedIn.map((change) => ['opened', 'signed in', change]),
])('forgets a link that was %s while %s once the tab %s', async (how, before, change) => {
  const { findNode, nodeText } = await import('./helpers/componentMount');
  const service = await import('../src/services/cloudProfile');
  const text = () => nodeText(root);
  const field = (type) => findNode(root, (node) => node.type === type);
  const press = (label) =>
    findNode(
      root,
      (node) => node.type === 'button' && nodeText(node).trim() === label,
    ).props.onClick();
  const expectSignedIn = () => {
    expect(shell.cloud.account?.id).toBe('account-b');
    expect(text()).not.toContain(FORM);
    expect(text()).not.toContain(OPENED);
  };
  if (before !== 'signed in') {
    if (before === 'signed out') townStorage.logout();
    else townStorage.expireSession();
    await comeBack();
  }
  if (how === 'opened') {
    location.hash = '#login=link-of-the-first-player';
    window.dispatchEvent(new Event('hashchange'));
    location.hash = '';
    if (before !== 'signed in') await vi.waitFor(() => expect(text()).toContain(OPENED));
  } else {
    shell.accountOpen.value = true;
    await vi.waitFor(() => expect(text()).toContain(FORM));
    field('input').props['onUpdate:modelValue']('ada@example.test');
    field('form').props.onSubmit({ preventDefault() {} });
    await vi.waitFor(() => expect(text()).toContain('Check your inbox'));
    field('input').props['onUpdate:modelValue']('#login=link-of-the-first-player');
  }
  await settle();
  await CHANGES[change]({ press, service, signedIn: expectSignedIn });
  await settle();
  const offered = () => {
    expect(text()).not.toContain(OPENED);
    expect(text()).toContain(FORM);
  };
  offered();
  // Nor when the panel opens again.
  shell.accountOpen.value = false;
  await settle();
  shell.accountOpen.value = true;
  await settle();
  offered();
});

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

// Loads the open town again, as a reload at this address does.
async function reopen(path) {
  shell.ready.value = false;
  game.exitLevel();
  location.pathname = path;
  await shell.activate();
}
function keepPuzzle(kept = true) {
  game.bootstrap();
  expect(game.startLevel(1)).not.toBe(false);
  game.moves = 7;
  campaign.save();
  const puzzle = game.captureHandoff();
  shell.ready.value = false;
  game.exitLevel();
  townStorage.handoff({ ...puzzle, ...(kept ? { kept } : {}) });
}

it('resumes a kept puzzle in the game, and only once the player enters from the home page', async () => {
  history.pushState = (state, title, url) => (location.href = new URL(url, location.href).href);
  keepPuzzle();
  await reopen('/');
  expect(game.sessionActive).toBe(false);
  // Hiding and showing the home page leaves the puzzle waiting.
  document.hidden = true;
  await comeBack();
  document.hidden = false;
  await comeBack();
  expect(townStorage.handoff()?.kept).toBe(true);
  expect(location.pathname).toBe('/');
  expect(shell.resumePuzzle()).toBe(true);
  expect(game).toMatchObject({ sessionActive: true, moves: 7 });
  expect(townStorage.handoff()).toBeNull();
  expect(shell.resumePuzzle()).toBe(false);

  keepPuzzle();
  await reopen('/play');
  expect(game).toMatchObject({ sessionActive: true, moves: 7 });

  // The player asked for a puzzle handed over by another window: the address follows it.
  keepPuzzle(false);
  await reopen('/');
  expect(game).toMatchObject({ sessionActive: true, moves: 7 });
  expect(location.pathname).toBe('/play');
});

// The first save after an update rewrites the town in the new format. That is not progress, so
// it must not cost the player the puzzle that waits on the home page.
it.each([SAVE_SCHEMA_VERSION - 2, SAVE_SCHEMA_VERSION - 1])(
  'keeps a waiting puzzle when a format %i town is upgraded and moves to another window',
  async (format) => {
    keepPuzzle();
    const puzzle = townStorage.handoff(),
      key = townStorage.selectedKey(),
      saved = JSON.parse(localStorage.getItem(key));
    // An update can also bring new honours to catch up on.
    delete saved.honours;
    localStorage.setItem(key, JSON.stringify({ ...saved, schemaVersion: format }));
    const upgraded = localStorage.getItem(key);
    // The update alone writes nothing, so it uploads nothing either and needs no free space.
    full = true;
    await reopen('/');
    expect(campaign.save()).toBe(false);
    full = false;
    expect(localStorage.getItem(key)).toBe(upgraded);
    await giveUp();
    expect(townStorage.handoff()).toEqual(puzzle);
    expect(JSON.parse(localStorage.getItem(key)).schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    await reopen('/play');
    expect(game).toMatchObject({ sessionActive: true, moves: 7 });
  },
);

it('still drops a waiting puzzle once the town spends or earns without it', async () => {
  keepPuzzle();
  const key = townStorage.selectedKey(),
    saved = JSON.parse(localStorage.getItem(key));
  localStorage.setItem(key, JSON.stringify({ ...saved, schemaVersion: SAVE_SCHEMA_VERSION - 1 }));
  await reopen('/');
  campaign.town.coins += 50;
  expect(campaign.save()).toBe(true);
  expect(townStorage.handoff()).toBeNull();
});

// "Play here instead": this window gives the town up, and the other one opens it.
const giveUp = () => shell.prepareHandoff(townStorage.selectedKey(), () => {});
const earnIncome = () => {
  Object.assign(campaign.town.buildings, { well: 1, farm: 1, home: 1, saloon: 1 });
  campaign.town.income = { ...campaign.town.income, stored: 0, at: Date.now() - 6 * 3600000 };
};
it.each([
  ['resumes it', '/play'],
  ['lets it wait', '/'],
])('hands a waiting puzzle to another window, which %s at %s', async (_, path) => {
  earnIncome();
  keepPuzzle();
  const puzzle = townStorage.handoff();
  expect(puzzle.rules).toBeTruthy();
  await reopen('/');
  await giveUp();
  // The saloon's income is saved on the way out, which does not cost the player the board.
  expect(townStorage.active().profile.town.income.stored).toBeGreaterThan(0);
  expect(shell.ready.value).toBe(false);
  expect(townStorage.handoff()).toEqual(puzzle);
  // Nothing of it waits here any more.
  expect(shell.resumePuzzle()).toBe(false);
  await reopen(path);
  if (path === '/') {
    expect(game.sessionActive).toBe(false);
    expect(townStorage.handoff()).toEqual(puzzle);
    expect(shell.resumePuzzle()).toBe(true);
  }
  expect(game).toMatchObject({ sessionActive: true, moves: 7, boardRules: puzzle.rules });
  expect(townStorage.handoff()).toBeNull();
});

it('gives up a town that a cloud refresh replaced with a newer version’s save', async () => {
  const { syncNow } = await import('../src/services/cloudProfile');
  const newer = remote(2, 20);
  cloudTown = { ...newer, profile: { ...newer.profile, schemaVersion: SAVE_SCHEMA_VERSION + 1 } };
  await syncNow();
  await settle();
  expect(campaign.readOnly).toBe(true);
  expect(campaign.town.coins).toBe(20);
  await giveUp();
  expect(shell.moved.value).toBe(true);
});

describe.each(['a newer version saved', 'that could not be read'])('a town %s', (cause) => {
  let key, kept;
  beforeEach(async () => {
    key = townStorage.selectedKey();
    kept =
      cause === 'that could not be read'
        ? '{"schemaVersion":'
        : JSON.stringify({
            ...JSON.parse(localStorage.getItem(key)),
            schemaVersion: SAVE_SCHEMA_VERSION + 1,
          });
    shell.ready.value = false;
    localStorage.setItem(key, kept);
    await shell.activate();
    expect(campaign.readOnly).toBe(true);
  });

  it('is given up untouched while nothing was played here', async () => {
    // Income that grew by itself is not something the player did here.
    campaign.town.income.stored = 40;
    await giveUp();
    expect(shell.ready.value).toBe(false);
    expect(shell.moved.value).toBe(true);
    expect(localStorage.getItem(key)).toBe(kept);
  });

  it.each([
    [
      'an unfinished puzzle',
      () => {
        expect(game.startLevel(campaign.nextLevel)).not.toBe(false);
        Object.assign(game, { moves: 7, animationInProgress: false });
      },
    ],
    [
      'a finished puzzle',
      () => {
        const id = campaign.nextLevel;
        campaign.recordVictory({ id, score: 9, target: 1, combo: 1, jewels: 40 });
        expect(campaign.records[id]).toBeTruthy();
      },
    ],
  ])('stays here with %s, which only this window has', async (what, play) => {
    game.bootstrap();
    if (cause === 'a newer version saved' && what === 'an unfinished puzzle') {
      // No puzzle starts in such a town, so none can be lost.
      expect(game.startLevel(campaign.nextLevel)).toBe(false);
      return;
    }
    play();
    const [moves, coins] = [game.moves, campaign.town.coins];
    await expect(giveUp()).rejects.toThrow('progress that cannot be saved');
    expect(shell).toMatchObject({ ready: { value: true }, handingOver: { value: false } });
    expect([game.moves, campaign.town.coins]).toEqual([moves, coins]);
    expect(localStorage.getItem(key)).toBe(kept);
  });
});

it.each(['the player resumes it here', 'a second attempt hands it over'])(
  'keeps a waiting puzzle when the town cannot be saved for another window: %s',
  async (then) => {
    earnIncome();
    keepPuzzle();
    const puzzle = townStorage.handoff();
    await reopen('/');
    full = true;
    const refusal = await giveUp().catch((error) => error);
    full = false;
    expect(townStorage.handoff()).toEqual(puzzle);
    expect(shell).toMatchObject({ ready: { value: true }, handingOver: { value: false } });
    expect(refusal?.message).toContain('Your progress could not be saved.');
    if (then === 'the player resumes it here') expect(shell.resumePuzzle()).toBe(true);
    else {
      await giveUp();
      expect(shell.ready.value).toBe(false);
      expect(townStorage.handoff()).toEqual(puzzle);
      await reopen('/play');
    }
    expect(game).toMatchObject({ sessionActive: true, moves: 7, boardRules: puzzle.rules });
    expect(townStorage.handoff()).toBeNull();
  },
);

it('clears an old transfer when no puzzle waits, also after a town that had one', async () => {
  keepPuzzle();
  const old = townStorage.handoff();
  townStorage.handoff(null);
  await reopen('/');
  townStorage.handoff(old);
  await giveUp();
  expect(townStorage.handoff()).toBeNull();

  // A puzzle waits; then the town open here is one this version can only read.
  keepPuzzle();
  await reopen('/');
  expect(townStorage.handoff()?.state.moves).toBe(7);
  const reload = campaign.reloadLocal;
  campaign.reloadLocal = () => {
    reload.call(campaign);
    campaign.readOnly = true;
  };
  await reopen('/');
  campaign.reloadLocal = reload;
  expect(campaign.readOnly).toBe(true);
  expect(shell.resumePuzzle()).toBe(false);
  expect(game.sessionActive).toBe(false);
});
