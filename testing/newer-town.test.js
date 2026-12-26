import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Vue from 'vue';
import { SAVE_SCHEMA_VERSION } from '../src/data/saveFormat';
import { createTown } from '../src/data/town';
import { freshProfile } from '../src/stores/campaignStore';

vi.mock('../src/services/syncIdle', () => ({ deferSync() {}, waitForSyncIdle: async () => {} }));
vi.mock('howler', () => ({
  Howl: class {
    on() {}
    play() {}
    stop() {}
    fade() {}
    volume() {}
    playing() {}
  },
  Howler: { codecs: () => true },
}));
const { backups } = vi.hoisted(() => ({ backups: [] }));
vi.mock('../src/services/recoveryStore', () => ({
  recoveryStore: {
    put: async (copy) => {
      await storing?.();
      backups.push(structuredClone(copy));
    },
    putUpload: async () => {},
    getUpload: async () => null,
    removeUpload: async () => {},
    list: async () => backups.map(({ profile, ...descriptor }) => descriptor),
    get: async (id) => backups.find((copy) => copy.id === id) ?? null,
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
let cloudTown,
  answer,
  pageAnswer,
  status,
  storing,
  reload,
  session,
  unmount,
  beforePuzzle,
  cancelPuzzle,
  puzzleEntry,
  shell,
  full,
  campaign,
  game,
  townStorage;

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
  // As in main.js: it drops every change made outside the campaign's own actions.
  const { createLocalIntegrityPlugin } = await import('../src/services/localIntegrity');
  pinia.use(createLocalIntegrityPlugin());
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
        cancelPuzzle = Vue.inject('cancelPuzzle');
        puzzleEntry = Vue.inject('puzzleEntry');
        return () => null;
      },
    },
  };
  ({ unmount } = mountComponent(Root, {}, { pinia }));
  campaign = (await import('../src/stores/campaignStore')).useCampaignStore();
  game = (await import('../src/stores/gameStore')).useGameStore();
}
// A view of the open shell beside it, with what the shell would provide.
async function mountView(component, path, props, provided, { key = () => 0, each } = {}) {
  const { clientComponent, mountComponent } = await import('./helpers/componentMount');
  let state;
  const View = clientComponent(component, path, '<b>view</b>', (setup) => {
    state = setup;
    each?.(setup);
  });
  const Shell = {
    setup() {
      for (const [name, value] of Object.entries(provided)) Vue.provide(name, value);
      return () => Vue.h(View, { ...props, key: key() });
    },
  };
  const mounted = mountComponent(Shell, {}, { pinia: (await import('pinia')).getActivePinia() });
  return { state, unmount: mounted.unmount };
}
const settled = () => vi.waitFor(() => expect(shell.ready.value && !shell.cloud.busy).toBe(true));

beforeEach(async () => {
  const saves = new Map();
  session = new Map();
  full = false;
  storing = null;
  backups.length = 0;
  const storage = (values) => ({
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      if (values === saves && (full === true || (full && value.length > 1000)))
        throw new DOMException('Full', 'QuotaExceededError');
      values.set(key, value);
    },
    removeItem: (key) => values.delete(key),
  });
  vi.stubGlobal('localStorage', storage(saves));
  vi.stubGlobal('sessionStorage', storage(session));
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false, title: '' }));
  reload = vi.fn();
  vi.stubGlobal('location', Object.assign(new URL('https://hollow.test/play'), { reload }));
  vi.stubGlobal('history', {
    replaceState: (state, title, url) => (location.href = new URL(url, location).href),
    pushState() {},
  });
  vi.stubGlobal('navigator', {
    onLine: true,
    locks: { request: async (name, options, callback) => callback({ name }) },
  });
  cloudTown = save(1);
  answer = async () => cloudTown;
  pageAnswer = async () => '<meta name="prospect-hollow-page" content="1">';
  status = 200;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      if (url.startsWith('/play')) {
        const page = await pageAnswer();
        return { ok: true, status: 200, text: async () => page };
      }
      const body = url.endsWith('/account')
        ? { account: { id: 'account-a' }, towns: [cloudTown], csrf: 'test' }
        : await answer(url);
      return { ok: status < 400, status, json: async () => structuredClone(body) };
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
const earn = () => {
  const profile = structuredClone(stored());
  profile.town.coins += 1;
  townStorage.save(profile);
};

it('reloads the page once for a town a newer version saved, and plays nothing on it', async () => {
  expect(campaign.canPlay(1)).toBe(true);
  cloudSaves({ newer: true });
  await shell.syncNow();
  expect(campaign.needsUpdate).toBe(true);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(campaign.canPlay(1)).toBe(false);
  expect(campaign.canPlay(1, 'continuous')).toBe(false);
  const kept = JSON.stringify(stored());

  // The host still serves this version: the town opens to look at, without another reload.
  unmount();
  await open();
  await settled();
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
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
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
});

it('keeps the page while the new one cannot be reached, and tries again later', async () => {
  pageAnswer = async () => 'Sign in to the hotel';
  cloudSaves({ newer: true });
  await shell.syncNow();
  await new Promise((resolve) => setTimeout(resolve));
  expect(reload).not.toHaveBeenCalled();
  expect(campaign.canPlay(1)).toBe(false);
  pageAnswer = async () => '<meta name="prospect-hollow-page" content="1">';
  unmount();
  await open();
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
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
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(stored().schemaVersion).toBe(SAVE_SCHEMA_VERSION + 1);
  expect(backups.map((copy) => [copy.reason, copy.profile.records[1].score])).toEqual([
    ['desync', 5000],
  ]);
});

it('looks for a newer save before a puzzle also while the device stores nothing', async () => {
  game.startLevel(1);
  earn();
  cloudSaves({});
  await shell.syncNow();
  expect(townStorage.activeMeta().conflict).toBeTruthy();
  full = true;
  campaign.recordVictory({ id: 1, score: 5000, target: 1, combo: 1, runId: game.runId });
  game.exitLevel();
  cloudSaves({ newer: true });
  await beforePuzzle();
  expect(campaign.newerInCloud).toBe(true);
  expect(campaign.canPlay(1)).toBe(false);
  expect(campaign.records[1].score).toBe(5000);
});
it('keeps a win the device could not store at first when a newer save waits', async () => {
  game.startLevel(1);
  full = true;
  campaign.recordVictory({ id: 1, score: 5000, target: 1, combo: 1, runId: game.runId });
  expect(campaign.saveWarning).toContain('not saving');
  game.exitLevel();
  cloudSaves({ newer: true });
  // Still full: the cloud save waits, and the win stays in the game.
  await shell.syncNow();
  expect(campaign.records[1].score).toBe(5000);
  expect(stored().schemaVersion).toBe(SAVE_SCHEMA_VERSION);
  full = false;
  await shell.syncNow();
  expect(stored().schemaVersion).toBe(SAVE_SCHEMA_VERSION + 1);
  expect(backups.map((copy) => copy.profile.records[1].score)).toEqual([5000]);
});

it('reloads into the town on screen, not the one its address named before', async () => {
  location.href = 'https://hollow.test/play?play=22222222-2222-4222-8222-222222222222';
  reload.mockImplementation(() => (reload.town = new URL(location.href).searchParams.get('play')));
  cloudSaves({ newer: true });
  await shell.syncNow();
  await vi.waitFor(() => expect(reload.town).toBe(cloudTown.townId));
});

it('adds the wins of a replaced copy as the town opens, after its own changes are saved', async () => {
  const profile = structuredClone(stored());
  profile.integrity.checkpoint = 'signed';
  profile.integrity.actions = [{ sequence: 1, id: 'win', kind: 'victory', data: {} }];
  backups.push({ id: 'replaced', reason: 'desync', createdAt: 1, profile });
  earn();
  townStorage.mutate(cloudTown.townId, 'account-a', (entry) => {
    entry.meta.recovery = { id: 'replaced', reason: 'desync', createdAt: 1 };
  });
  expect(townStorage.activeMeta().dirty).toBe(true);
  const asked = [];
  answer = async (url) => {
    asked.push(url.split('/').at(-1));
    if (shell.ready.value) return cloudTown;
    return url.endsWith('/wins') ? { ...cloudSaves({}), wins: ['added'] } : cloudSaves({});
  };
  unmount();
  await open();
  await settled();
  expect(asked.slice(-2)).toContain('wins');
  expect(asked.indexOf('wins')).toBeGreaterThan(asked.indexOf(cloudTown.townId));
  const { recovery, winsChecked, winsKept } = townStorage.activeMeta();
  expect({ winsChecked, winsKept }).toEqual({ winsChecked: recovery.id, winsKept: true });
});

describe('switching to a town with wins to rescue', () => {
  const other = '22222222-2222-4222-8222-222222222222';
  let asked;
  beforeEach(() => {
    asked = [];
    const [here, there] = [cloudTown.townId, other];
    // Written as another tab would have left it: this one may only change the town it opened.
    const town = JSON.parse(
      localStorage.getItem(townStorage.selectedKey()).replaceAll(here, there),
    );
    const replaced = structuredClone(townStorage.active().profile);
    replaced.integrity.checkpoint = 'signed';
    replaced.integrity.actions = [{ sequence: 1, id: 'win', kind: 'victory', data: {} }];
    backups.push({
      id: 'replaced',
      reason: 'desync',
      createdAt: 1,
      townId: other,
      profile: replaced,
    });
    town._cloud.active.recovery = { id: 'replaced', reason: 'desync', createdAt: 1 };
    // The last puzzle there ended with its chest still closed.
    town.town.coins = 777;
    town.settledRun = town.issuedRun = 1;
    town.pendingChests = [
      { id: '1-score', source: 'score', runId: 1, levelId: 1, items: [{ id: 'coins' }] },
    ];
    localStorage.setItem(townStorage.selectedKey().replace(here, there), JSON.stringify(town));
    const { profile: opened, meta } = townStorage.get(other, 'account-a');
    answer = async (url) => {
      asked.push(url.split('/towns/')[1]);
      const saved = { ...cloudTown, townId: other, revision: meta.baseRevision, profile: opened };
      if (!url.endsWith('/wins')) return saved;
      // Both devices had completed that level: only the journal is another one.
      const integrity = { ...opened.integrity, checkpoint: 'signed-again' };
      return {
        ...saved,
        revision: saved.revision + 1,
        profile: { ...opened, integrity },
        wins: ['best'],
      };
    };
  });
  const switchTown = async () => {
    townStorage.select(other, 'account-a');
    await shell.activate();
    await settled();
  };

  it('never stores the last town over it', async () => {
    const [level] = Object.keys(campaign.records);
    campaign.records = { ...campaign.records, [level]: { score: 4321, stars: 3 } };
    const before = campaign.town.coins;
    await switchTown();
    expect(asked).toContain(`${other}/wins`);
    const { profile, meta } = townStorage.get(other, 'account-a');
    expect(meta).toMatchObject({ winsChecked: 'replaced' });
    expect(profile.records[level]).toMatchObject(record);
    expect(profile.town.coins).toBeGreaterThanOrEqual(777);
    expect(profile.town.coins).not.toBe(before);
    expect(campaign.town.coins).toBe(profile.town.coins);
  });
  it('rescues them also when the last town had a save warning', async () => {
    campaign.saveWarning = 'Your progress is not saving. Keep this page open to continue.';
    expect(campaign.saveWarning).not.toBe('');
    await switchTown();
    expect(asked).toContain(`${other}/wins`);
    expect(townStorage.get(other, 'account-a').meta).toMatchObject({ winsChecked: 'replaced' });
  });
});

it('blocks trial boards on a newer town too', async () => {
  const { PROTOTYPE_BOARDS } = await import('../src/data/prototypeBoards');
  const { key } = PROTOTYPE_BOARDS[0];
  expect(game.startLevel(key, 'prototype')).not.toBe(false);
  game.exitLevel();
  campaign.newerInCloud = true;
  expect(game.startLevel(key, 'prototype')).toBe(false);
  expect(game.sessionActive).toBe(false);
});

describe('a newer cloud save that cannot load yet', () => {
  // It is known, so another win here could only be lost to it.
  const refused = async () => {
    navigator.onLine = false;
    expect(campaign.canPlay(1)).toBe(false);
    expect(game.startLevel(1)).toBe(false);
    expect(stored().schemaVersion).toBe(SAVE_SCHEMA_VERSION);
    // Once it can, it loads and the page takes the new version.
    navigator.onLine = true;
    storing = null;
    await shell.syncNow();
    expect(stored().schemaVersion).toBe(SAVE_SCHEMA_VERSION + 1);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  };
  it('was found during a continuous puzzle, which keeps all it earns', async () => {
    const run = campaign.beginRun('continuous', 1);
    const play = (jewels, score) => campaign.recordContinuous({ id: 1, runId: run, jewels, score });
    game.sessionActive = true;
    expect(play(100, 100)).toBe(true);
    const before = stored().town.coins;
    cloudSaves({ newer: true });
    await shell.syncNow();
    expect(campaign.newerInCloud).toBe(true);
    expect(play(900, 9000)).toBe(true);
    expect(stored().continuousRecords[1].score).toBe(9000);
    expect(stored().town.coins).toBeGreaterThan(before);
    // Only another one may not start.
    expect(campaign.beginRun('continuous', 1)).toBe(false);
    game.sessionActive = false;
    await vi.waitFor(() => expect(campaign.needsUpdate).toBe(true));
    expect(backups.at(-1).profile.continuousRecords[1].score).toBe(9000);
  });
  it('was found during a puzzle, before the connection went', async () => {
    game.startLevel(1);
    cloudSaves({ newer: true });
    await shell.syncNow();
    campaign.recordVictory({ id: 1, score: 5000, target: 1, combo: 1, runId: game.runId });
    game.exitLevel();
    await refused();
    expect(backups.at(-1).profile.records[1].score).toBe(5000);
  });
  it('was found while the town changed during its backup', async () => {
    earn();
    cloudSaves({ newer: true });
    storing = async () => {
      storing = null;
      earn();
    };
    await shell.syncNow();
    await refused();
  });
  it('was found while the device had no room for the backup', async () => {
    earn();
    cloudSaves({ newer: true });
    storing = async () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
    await shell.syncNow();
    await refused();
  });
  it('was found by a town without changes of its own, and loads when the puzzle ends', async () => {
    game.startLevel(1);
    campaign.recordVictory({ id: 1, score: 5000, target: 1, combo: 1, runId: game.runId });
    // The win is uploaded; then another device saves with the newer version.
    townStorage.mutate(cloudTown.townId, 'account-a', (r) => {
      r.meta.dirty = false;
    });
    cloudSaves({ newer: true });
    await shell.syncNow();
    expect(townStorage.activeMeta().conflict).toBeNull();
    expect(campaign.newerInCloud).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    game.exitLevel();
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });
  it('stays known when another town opens in between', async () => {
    game.startLevel(1);
    cloudSaves({ newer: true });
    await shell.syncNow();
    navigator.onLine = false;
    answer = async () => {
      throw new TypeError('Failed to fetch');
    };
    game.exitLevel();
    const other = '22222222-2222-4222-8222-222222222222';
    localStorage.setItem(
      townStorage.selectedKey().replace(cloudTown.townId, other),
      localStorage.getItem(townStorage.selectedKey()).replaceAll(cloudTown.townId, other),
    );
    townStorage.select(other, 'account-a');
    await shell.activate();
    await settled();
    expect(campaign.canPlay(1)).toBe(true);
    townStorage.select(cloudTown.townId, 'account-a');
    await shell.activate();
    await settled();
    expect(campaign.newerInCloud).toBe(true);
    expect(campaign.canPlay(1)).toBe(false);
  });
  it('stays known when a backup of the same town is loaded, or it starts again', async () => {
    const backup = campaign.exportSave();
    game.startLevel(1);
    cloudSaves({ newer: true });
    await shell.syncNow();
    navigator.onLine = false;
    game.exitLevel();
    campaign.importSave(typeof backup === 'string' ? backup : JSON.stringify(backup));
    expect(campaign.newerInCloud).toBe(true);
    campaign.resetProgress();
    await refused();
  });
  it('was in the answer to a change of the town settings', async () => {
    const { request } = await import('../src/services/cloudProfile');
    cloudSaves({ newer: true });
    status = 409;
    answer = async () => ({ error: 'Changed elsewhere.', code: 'save_conflict', cloud: cloudTown });
    const path = `towns/${cloudTown.townId}/settings`;
    await expect(request(path, { name: 'New name' }, 'PATCH')).rejects.toThrow('Changed');
    status = 200;
    answer = async () => cloudTown;
    await refused();
  });
  it('no longer counts once this device deleted the cloud town from another one', async () => {
    const { deleteAccountTown } = await import('../src/services/cloudProfile');
    storing = async () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
    earn();
    cloudSaves({ newer: true });
    await shell.syncNow();
    expect(campaign.newerInCloud).toBe(true);
    const deleted = cloudTown;
    const other = '22222222-2222-4222-8222-222222222222';
    localStorage.setItem(
      townStorage.selectedKey().replace(deleted.townId, other),
      localStorage.getItem(townStorage.selectedKey()).replaceAll(deleted.townId, other),
    );
    navigator.onLine = false;
    townStorage.select(other, 'account-a');
    await shell.activate();
    await settled();
    answer = async () => ({ ok: true });
    await deleteAccountTown(deleted, deleted.name);
    status = 404;
    answer = async () => ({ error: 'Gone' });
    townStorage.select(deleted.townId, 'account-a');
    await shell.activate();
    await settled();
    expect(townStorage.activeMeta().missing).toBe(true);
    expect(campaign.canPlay(1)).toBe(true);
  });
  it('no longer counts once another tab deleted the cloud town', async () => {
    storing = async () => {
      throw new DOMException('Full', 'QuotaExceededError');
    };
    earn();
    cloudSaves({ newer: true });
    await shell.syncNow();
    expect(campaign.canPlay(1)).toBe(false);
    townStorage.mutate(cloudTown.townId, 'account-a', (entry) => {
      entry.meta.missing = true;
    });
    window.dispatchEvent(Object.assign(new Event('storage'), { key: townStorage.selectedKey() }));
    expect(campaign.canPlay(1)).toBe(true);
  });
  it('stays known when its answer arrives while a deleted town opens', async () => {
    const { request } = await import('../src/services/cloudProfile');
    const other = '22222222-2222-4222-8222-222222222222';
    const playing = townStorage.selectedKey();
    const deleted = JSON.parse(localStorage.getItem(playing).replaceAll(cloudTown.townId, other));
    deleted._cloud.active.missing = true;
    localStorage.setItem(playing.replace(cloudTown.townId, other), JSON.stringify(deleted));
    const newer = cloudSaves({ newer: true });
    let reply;
    answer = () => new Promise((resolve) => (reply = () => resolve(newer)));
    const asked = request(`towns/${newer.townId}`);
    await vi.waitFor(() => expect(reply).toBeTruthy());
    townStorage.select(other, 'account-a');
    expect(townStorage.activeMeta().missing).toBe(true);
    reply();
    await asked;
    navigator.onLine = false;
    answer = async () => {
      throw new TypeError('Failed to fetch');
    };
    await shell.activate();
    await settled();
    expect(campaign.canPlay(1)).toBe(true);
    townStorage.select(newer.townId, 'account-a');
    await shell.activate();
    await settled();
    expect(campaign.newerInCloud).toBe(true);
    expect(campaign.canPlay(1)).toBe(false);
  });
  it('stays known when an older answer arrives late', async () => {
    const { request } = await import('../src/services/cloudProfile');
    const older = cloudTown;
    let reply;
    answer = () => new Promise((resolve) => (reply = () => resolve(older)));
    const asked = request(`towns/${older.townId}`);
    await vi.waitFor(() => expect(reply).toBeTruthy());
    game.startLevel(1);
    cloudSaves({ newer: true });
    answer = async () => cloudTown;
    await shell.syncNow();
    expect(campaign.newerInCloud).toBe(true);
    reply();
    await asked;
    expect(campaign.newerInCloud).toBe(true);
  });
  it('no longer counts once a restore finds the cloud town deleted', async () => {
    const { request } = await import('../src/services/cloudProfile');
    game.startLevel(1);
    cloudSaves({ newer: true });
    await shell.syncNow();
    game.exitLevel();
    expect(campaign.newerInCloud).toBe(true);
    status = 404;
    answer = async () => ({ error: 'Gone' });
    await expect(request(`towns/${cloudTown.townId}/resolve`, {}, 'PUT')).rejects.toThrow('Gone');
    expect(campaign.newerInCloud).toBe(false);
  });
  it('no longer counts once the cloud town is deleted', async () => {
    game.startLevel(1);
    cloudSaves({ newer: true });
    await shell.syncNow();
    expect(campaign.newerInCloud).toBe(true);
    game.exitLevel();
    const { fetch: online } = globalThis;
    vi.stubGlobal('fetch', async () => ({
      ok: false,
      status: 404,
      json: async () => ({ error: 'Gone' }),
    }));
    await shell.syncNow();
    vi.stubGlobal('fetch', online);
    expect(townStorage.activeMeta()).toMatchObject({ missing: true, conflict: null });
    expect(campaign.canPlay(1)).toBe(true);
  });
  it('no longer counts once the cloud holds this format again', async () => {
    game.startLevel(1);
    cloudSaves({ newer: true });
    await shell.syncNow();
    expect(campaign.newerInCloud).toBe(true);
    cloudSaves({});
    game.exitLevel();
    await shell.syncNow();
    expect(campaign.newerInCloud).toBe(false);
    expect(campaign.canPlay(1)).toBe(true);
  });
});

it('calls the puzzle off when a village tab or panel opens meanwhile', async () => {
  const { default: TownView } = await import('../src/components/town/TownView.vue');
  const cancel = vi.fn();
  Object.assign(document, { querySelector: () => null, body: { style: {} } });
  const { state: view, unmount: leave } = await mountView(
    TownView,
    'src/components/town/TownView.vue',
    { active: true },
    { cancelPuzzle: cancel },
  );
  for (const go of [
    () => view.openTab('build'),
    () => view.openTab('village'),
    () => view.openTab('village'),
    () => (view.tourOpen.value = true),
  ]) {
    cancel.mockClear();
    go();
    expect(cancel).toHaveBeenCalled();
  }
  cancel.mockClear();
  view.openTab('mine');
  view.openTab('mine');
  expect(cancel).not.toHaveBeenCalled();
  leave();
}, 30000);

describe('before a puzzle', () => {
  it('waits for a whole sync when another one takes the turn', async () => {
    const replies = [];
    answer = () =>
      new Promise((resolve) => {
        const copy = structuredClone(cloudTown);
        replies.push(() => resolve(copy));
      });
    const first = shell.syncNow();
    await vi.waitFor(() => expect(replies).toHaveLength(1));
    // Asked first, so its own sync starts as soon as the first one ends.
    const stop = Vue.watch(
      () => shell.cloud.busy,
      (busy) => {
        if (busy) return;
        stop();
        void shell.syncNow();
      },
      { flush: 'sync' },
    );
    let checked = false;
    const check = beforePuzzle().then(() => (checked = true));
    replies[0]();
    await first;
    await vi.waitFor(() => expect(replies).toHaveLength(2));
    cloudSaves({ newer: true });
    replies[1]();
    await vi.waitFor(() => expect(replies).toHaveLength(3));
    expect(checked).toBe(false);
    replies[2]();
    await check;
    expect(campaign.canPlay(1)).toBe(false);
  });
  it('starts once, and not after the player went elsewhere', async () => {
    let reply;
    answer = () => new Promise((resolve) => (reply = () => resolve(cloudTown)));
    const asked = beforePuzzle();
    expect(await beforePuzzle()).toBe(false);
    await vi.waitFor(() => expect(reply).toBeTypeOf('function'));
    cancelPuzzle();
    reply();
    expect(await asked).toBe(false);
    answer = async () => cloudTown;
    expect(await beforePuzzle()).toBe(true);
  });
  it('starts nothing over another town or an open dialog', async () => {
    const selected = vi.spyOn(townStorage, 'selectedKey');
    answer = async () => {
      selected.mockReturnValue('another-town');
      return cloudTown;
    };
    expect(await beforePuzzle()).toBe(false);
    selected.mockRestore();
    answer = async () => {
      shell.accountOpen.value = true;
      return cloudTown;
    };
    expect(await beforePuzzle()).toBe(false);
  });
  it('finds a save the open tab has not seen', async () => {
    cloudSaves({ newer: true });
    await beforePuzzle();
    expect(campaign.canPlay(1)).toBe(false);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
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

it('calls the puzzle off when the save menu opens meanwhile', async () => {
  const { default: SaveStatusPill } = await import('../src/components/SaveStatusPill.vue');
  const cancel = vi.fn();
  const { state, unmount: close } = await mountView(
    SaveStatusPill,
    'src/components/SaveStatusPill.vue',
    {},
    { cloudAccount: { saveState: Vue.ref({ tone: 'saved' }) }, cancelPuzzle: cancel },
  );
  void state.toggle();
  expect(cancel).toHaveBeenCalledOnce();
  close();
});

it('keeps the village closed between two puzzles when the check loads another save', async () => {
  const { default: App } = await import('../src/App.vue');
  window.scrollTo = () => {};
  const provided = { beforePuzzle, cancelPuzzle, puzzleEntry };
  // As in the page: a town that another save replaced gets a new App.
  const mounts = [];
  const opened = vi.fn();
  const view = await mountView(App, 'src/App.vue', {}, provided, {
    key: () => shell.viewVersion.value,
    each: (state) => mounts.push(state) > 1 && follow(state),
  });
  const [first] = mounts;
  game.startLevel(1);
  Object.assign(game, { playMode: 'continuous', animationInProgress: false });
  cloudTown = save(2, { records: { 1: record, 2: record } });
  const follow = (state) =>
    Vue.watch(state.townActive, (active) => active && opened(), { flush: 'sync', immediate: true });
  first.startNextContinuousLevel();
  follow(first);
  expect(puzzleEntry).toEqual({ asked: true, between: true });
  // Mine again, with a building to finish: no question may stay over the puzzle.
  first.startLevel(1);
  expect(first.pendingMineEntry.value).toBeNull();
  await vi.waitFor(() => expect(puzzleEntry.asked).toBe(false));
  await vi.waitFor(() => expect(game.sessionActive).toBe(true));
  expect(campaign.records[2]).toBeTruthy();
  expect(mounts).toHaveLength(2);
  expect(opened).not.toHaveBeenCalled();
  expect(puzzleEntry).toEqual({ asked: false, between: false });
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(game.sessionActive).toBe(true);
  view.unmount();
});

it('tries again from the mine after the newer save failed to load', async () => {
  const { default: App } = await import('../src/App.vue');
  window.scrollTo = () => {};
  const provided = { beforePuzzle, cancelPuzzle, puzzleEntry };
  const { state, unmount: close } = await mountView(App, 'src/App.vue', {}, provided);
  game.startLevel(1);
  cloudSaves({ newer: true });
  await shell.syncNow();
  answer = async () => {
    throw new TypeError('Failed to fetch');
  };
  game.exitLevel();
  await settled();
  state.startLevel(1);
  await vi.waitFor(() => expect(puzzleEntry.asked).toBe(false));
  expect([game.sessionActive, reload.mock.calls.length]).toEqual([false, 0]);
  answer = async () => cloudTown;
  state.startLevel(1);
  await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  expect(game.sessionActive).toBe(false);
  close();
});

it('starts the level that is next once the check loaded a save with that level done', async () => {
  const { default: App } = await import('../src/App.vue');
  window.scrollTo = () => {};
  const provided = { beforePuzzle, cancelPuzzle, puzzleEntry };
  const { state, unmount: close } = await mountView(App, 'src/App.vue', {}, provided, {
    key: () => shell.viewVersion.value,
  });
  expect(campaign.nextLevel).toBe(2);
  cloudSaves({ records: { 1: record, 2: record } });
  state.goToMine();
  await vi.waitFor(() => expect(game.currentLevelId).toBe(3));
  game.exitLevel();
  // A replay the player chose stays that replay.
  cloudSaves({ records: { 1: record, 2: record, 3: record } });
  state.startLevel(2);
  await vi.waitFor(() => expect(game.currentLevelId).toBe(2));
  close();
});

it('continues with the replay that still misses a star in the loaded save', async () => {
  const { default: App } = await import('../src/App.vue');
  const { LEVEL_COUNT } = await import('../src/data/campaign.js');
  window.scrollTo = () => {};
  const provided = { beforePuzzle, cancelPuzzle, puzzleEntry };
  const { state, unmount: close } = await mountView(App, 'src/App.vue', {}, provided, {
    key: () => shell.viewVersion.value,
  });
  const stars = (...short) =>
    Object.fromEntries(
      Array.from({ length: LEVEL_COUNT }, (_, index) => index + 1).map((id) => [
        id,
        { score: 900, stars: short.includes(id) ? 2 : 3 },
      ]),
    );
  cloudSaves({ records: stars(2, 5) });
  await shell.syncNow();
  expect(campaign.nextMiningLevel).toBe(2);
  cloudSaves({ records: stars(5) });
  state.startLevel(() => campaign.nextMiningLevel);
  await vi.waitFor(() => expect(game.currentLevelId).toBe(5));
  close();
});

it('starts the next museum level that the loaded save has left unfinished', async () => {
  const { default: App } = await import('../src/App.vue');
  const { CONTINUOUS_COIN_CAP } = await import('../src/data/rewards');
  window.scrollTo = () => {};
  const provided = { beforePuzzle, cancelPuzzle, puzzleEntry };
  const { state, unmount: close } = await mountView(App, 'src/App.vue', {}, provided, {
    key: () => shell.viewVersion.value,
  });
  const finished = (...ids) =>
    Object.fromEntries(ids.map((id) => [id, { coins: CONTINUOUS_COIN_CAP, score: 1 }]));
  expect(campaign.nextContinuousLevel()).toBe(1);
  cloudSaves();
  cloudTown.profile.continuousRecords = finished(1);
  state.startContinuousLevel(null);
  await vi.waitFor(() => expect(game.currentLevelId).toBe(2));
  game.exitLevel();
  // None is left by then: no puzzle starts.
  cloudSaves();
  cloudTown.profile.continuousRecords = finished(1, 2);
  state.startContinuousLevel(null);
  await vi.waitFor(() => expect(campaign.nextContinuousLevel()).toBeNull());
  await vi.waitFor(() => expect(puzzleEntry.asked).toBe(false));
  await Vue.nextTick();
  expect(game.sessionActive).toBe(false);
  // The one the player chose opens, finished or not.
  state.startContinuousLevel(1);
  await vi.waitFor(() => expect(game.currentLevelId).toBe(1));
  game.exitLevel();
  // A newer save that waits leaves the museum's list as it was.
  cloudSaves();
  await shell.syncNow();
  expect(campaign.nextContinuousLevel()).toBe(1);
  campaign.newerInCloud = true;
  expect(campaign.nextContinuousLevel()).toBe(1);
  expect(campaign.canPlay(1, 'continuous')).toBe(false);
  close();
});

it('signs out only once a win the device could not store is stored', async () => {
  const { signOut } = await import('../src/components/account/accountContext');
  const playing = townStorage.selectedKey();
  game.startLevel(1);
  full = true;
  campaign.recordVictory({ id: 1, score: 5000, target: 1, combo: 1, runId: game.runId });
  game.exitLevel();
  answer = async () => ({ ok: true });
  await expect(signOut('account-a')).rejects.toThrow('not saving');
  expect(townStorage.selectedKey()).toBe(playing);
  expect(campaign.records[1].score).toBe(5000);
  full = false;
  await signOut('account-a');
  expect(townStorage.auth().account).toBeFalsy();
  expect(JSON.parse(localStorage.getItem(playing)).records[1].score).toBe(5000);
});

it('keeps a win that could not be stored while the server was signing out', async () => {
  const { signOut } = await import('../src/components/account/accountContext');
  const playing = townStorage.selectedKey();
  game.startLevel(1);
  answer = async () => {
    full = true;
    campaign.recordVictory({ id: 1, score: 5000, target: 1, combo: 1, runId: game.runId });
    game.exitLevel();
    // Room for the account's own small record, not for the town.
    full = 'towns';
    return { ok: true };
  };
  await expect(signOut('account-a')).rejects.toThrow('not saving');
  expect(townStorage.selectedKey()).toBe(playing);
  expect(campaign.records[1].score).toBe(5000);
  // The server ended the session all the same.
  expect(shell.cloud.sessionExpired).toBe(true);
  expect(townStorage.auth()).toMatchObject({ expired: true, account: { id: 'account-a' } });
  full = false;
  expect(campaign.save()).toBe(true);
  expect(JSON.parse(localStorage.getItem(playing)).records[1].score).toBe(5000);
});

it('opens no other town over a win the device could not store', async () => {
  const { selectAccountTown } = await import('../src/components/account/accountContext');
  const other = '22222222-2222-4222-8222-222222222222';
  const playing = townStorage.selectedKey();
  localStorage.setItem(
    playing.replace(cloudTown.townId, other),
    localStorage.getItem(playing).replaceAll(cloudTown.townId, other),
  );
  game.startLevel(1);
  full = true;
  campaign.recordVictory({ id: 1, score: 5000, target: 1, combo: 1, runId: game.runId });
  game.exitLevel();
  expect(() => selectAccountTown(other)).toThrow('not saving');
  expect(townStorage.selectedKey()).toBe(playing);
  expect(campaign.records[1].score).toBe(5000);
  full = false;
  selectAccountTown(other);
  expect(townStorage.selectedKey()).toBe(playing.replace(cloudTown.townId, other));
  expect(townStorage.get(cloudTown.townId, 'account-a').profile.records[1].score).toBe(5000);
});

it('checks the cloud before the mine opens, and opens it once', async () => {
  const { default: App } = await import('../src/App.vue');
  let checked;
  const entry = Vue.reactive({ asked: false, between: false });
  const check = vi.fn(async () => {
    entry.asked = true;
    const start = await new Promise((resolve) => (checked = resolve));
    entry.asked = false;
    return start;
  });
  const cancel = vi.fn();
  window.scrollTo = () => {};
  const { state, unmount: close } = await mountView(
    App,
    'src/App.vue',
    {},
    { beforePuzzle: check, cancelPuzzle: cancel, puzzleEntry: entry },
  );
  const starts = vi.spyOn(game, 'startLevel');
  state.startLevel(1);
  expect(starts).not.toHaveBeenCalled();
  for (const leave of ['showHome', 'showTown', 'showMuseum', 'showVillage']) {
    cancel.mockClear();
    state[leave]();
    expect(cancel).toHaveBeenCalled();
  }
  const { useSettingsStore } = await import('../src/stores/settingsStore');
  cancel.mockClear();
  useSettingsStore().toggleSettings(true);
  expect(cancel).toHaveBeenCalled();
  useSettingsStore().toggleSettings(false);
  checked(false);
  await new Promise((resolve) => setTimeout(resolve));
  expect(starts).not.toHaveBeenCalled();
  state.startLevel(1);
  checked(true);
  await vi.waitFor(() => expect(starts).toHaveBeenCalledOnce());
  // From one puzzle to the next the village stays closed: its raids and letters wait.
  expect(state.townActive.value).toBe(false);
  game.levelCleared = true;
  const opened = vi.fn();
  Vue.watch(state.townActive, (active) => active && opened(), { flush: 'sync' });
  state.enterMine(1, 'normal');
  // A second tap changes nothing.
  state.goToMine();
  expect(game.sessionActive).toBe(false);
  checked(true);
  await vi.waitFor(() => expect(starts).toHaveBeenCalledTimes(2));
  await Vue.nextTick();
  expect(opened).not.toHaveBeenCalled();
  // The same from one museum puzzle to the next, also before this one is won.
  Object.assign(game, { playMode: 'continuous', animationInProgress: false });
  state.startNextContinuousLevel();
  expect(game.sessionActive).toBe(false);
  checked(true);
  await vi.waitFor(() => expect(starts).toHaveBeenLastCalledWith(2, 'continuous'));
  await Vue.nextTick();
  expect(opened).not.toHaveBeenCalled();
  starts.mockClear();
  game.exitLevel();
  expect(opened).toHaveBeenCalledOnce();
  // The check loaded a newer town: no puzzle opens on it.
  state.startLevel(1);
  campaign.newerInCloud = true;
  checked(true);
  await new Promise((resolve) => setTimeout(resolve));
  expect(starts).not.toHaveBeenCalled();
  close();
});
