import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { createApp } from 'vue';
import TownView from '../src/components/town/TownView.vue';
import { BANDIT_EVENT, BUILDINGS, createTown } from '../src/data/town';
import { banditEncounter, normalizeTown } from '../src/game/town/TownRules';
import { townEventStage } from '../src/game/town/TownEventSettlement';
import { pendingPresentation } from '../src/data/townPresentations';
import { createLocalIntegrityPlugin } from '../src/services/localIntegrity';
import { SAVE_KEY } from '../src/services/localProfile';
import { freshProfile, useCampaignStore } from '../src/stores/campaignStore';
import { renderFragment } from './helpers/componentFragments';

// A full local store (a quota error) must never trap the player in a saved event's
// cinematic or dialog: the acknowledgement that cannot be saved closes it for this session,
// warns that progress is not saving, and leaves the receipt pending for a later session.
const VIEW = 'src/components/town/TownView.vue';
let saves, full;
beforeEach(() => {
  saves = new Map();
  full = false;
  vi.stubGlobal('localStorage', {
    getItem: (key) => saves.get(key) ?? null,
    setItem: (key, value) => {
      if (typeof full === 'function' ? full(value) : full)
        throw new DOMException('Storage is full', 'QuotaExceededError');
      saves.set(key, value);
    },
    removeItem: (key) => saves.delete(key),
  });
  vi.stubGlobal('document', {
    activeElement: null,
    hidden: false,
    body: { style: {} },
    addEventListener() {},
    removeEventListener() {},
    querySelector: () => null,
  });
  vi.stubGlobal('window', { addEventListener() {}, removeEventListener() {}, dispatchEvent() {} });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
  setActivePinia(createPinia());
});
afterEach(() => vi.unstubAllGlobals());

// The village view over a saved town, with the storage then filling up.
// The production store, with its integrity guard (mutations only through its actions).
function guardedPinia() {
  const pinia = createPinia();
  pinia.use(createLocalIntegrityPlugin());
  createApp({}).use(pinia);
  setActivePinia(pinia);
  return pinia;
}
async function village(town, extra = {}) {
  const pinia = guardedPinia();
  saves.set(
    SAVE_KEY,
    JSON.stringify({ ...freshProfile(), ...extra, town: { ...town, tourSeen: true } }),
  );
  const store = useCampaignStore();
  full = true;
  let view;
  await renderFragment({
    component: TownView,
    path: VIEW,
    template: '<b>town</b>',
    pinia,
    prepare: (state) => (view = state),
  });
  return { store, view };
}
// What the next session loads from storage.
function nextSession() {
  full = false;
  guardedPinia();
  return useCampaignStore().town;
}

it('closes the railway opening when its acknowledgement cannot be saved, keeping its receipt', async () => {
  const town = createTown();
  town.buildings.railDepot = 1;
  town.presentations = { 'railway-opening': 'pending' };
  const { store, view } = await village(town);
  expect(view.openingPresentation.value?.id).toBe('railway-opening');
  view.completePresentation();
  expect(view.openingPresentation.value).toBeFalsy();
  expect(store.saveWarning).toContain('not saving');
  expect(pendingPresentation(store.town)?.id).toBe('railway-opening');
  // Skipping again in this session changes nothing; the next session plays it again.
  view.completePresentation();
  expect(view.openingPresentation.value).toBeFalsy();
  expect(pendingPresentation(nextSession())?.id).toBe('railway-opening');
});

it('closes an era cinematic whose acknowledgement cannot be saved, keeping the era pending', async () => {
  const town = createTown();
  town.era = 'industrial';
  town.transition = {
    id: 'river-rail:industrial',
    from: 'river-rail',
    to: 'industrial',
    pending: true,
  };
  const { store, view } = await village(town);
  expect(view.eraPlaying.value).toBe(true);
  view.completeEraCinematic();
  expect(view.eraPlaying.value).toBe(false);
  expect(store.saveWarning).toContain('not saving');
  expect(store.town.transition.pending).toBe(true);
  expect(nextSession().transition.pending).toBe(true);
});

it('closes First Lights when its acknowledgement cannot be saved, keeping it unseen', async () => {
  const town = createTown();
  town.era = 'industrial';
  town.buildings.powerHouse = 1;
  const { store, view } = await village(town);
  expect(view.firstLightsOpen.value).toBe(true);
  store.acknowledgeFirstLights();
  expect(view.firstLightsOpen.value).toBe(false);
  expect(store.saveWarning).toContain('not saving');
  expect(nextSession().firstLightsSeen).toBe(false);
});

it('still saves the acknowledgement when storage works', async () => {
  const town = createTown();
  town.buildings.railDepot = 1;
  town.presentations = { 'railway-opening': 'pending' };
  const { store, view } = await village(town);
  full = false;
  view.completePresentation();
  expect(view.openingPresentation.value).toBeFalsy();
  expect(store.saveWarning).toBe('');
  expect(pendingPresentation(nextSession())).toBeUndefined();
});

// A town with every Frontier and River & Rail upgrade built: River & Rail is complete.
function completedRiverTown() {
  const town = createTown();
  town.era = 'river-rail';
  town.coins = 250000;
  town.completedRuns = 72;
  for (const b of BUILDINGS.filter((b) => ['frontier', 'river-rail'].includes(b.introducedEra))) {
    town.buildings[b.id] = b.upgrades.length;
    town.buildingEras[b.id] = 'river-rail';
    town.buildingEraLevels[b.id] = 3;
  }
  return normalizeTown(town);
}

it('saves a held era acknowledgement with the next save that works', async () => {
  const town = completedRiverTown();
  town.transition = {
    id: 'frontier:river-rail',
    from: 'frontier',
    to: 'river-rail',
    pending: true,
  };
  const { store, view } = await village(town);
  view.completeEraCinematic();
  expect(view.eraPlaying.value).toBe(false);
  expect(view.gate.value.next.enabled).toBe(true);
  // Storage recovers: the next save stores the acknowledgement, so the era can advance.
  full = false;
  expect(store.save()).toBe(true);
  expect(store.heldAcknowledgements).toEqual([]);
  expect(store.town.transition.pending).toBe(false);
  expect(JSON.parse(saves.get(SAVE_KEY)).town.transition.pending).toBe(false);
  expect(store.advanceEra('river-rail')).toBe(true);
  expect(nextSession().era).toBe('industrial');
});

it('keeps a held acknowledgement held while saves still fail', async () => {
  const town = createTown();
  town.buildings.railDepot = 1;
  town.presentations = { 'railway-opening': 'pending' };
  const { store, view } = await village(town);
  view.completePresentation();
  expect(store.save()).toBe(false);
  expect(store.heldAcknowledgements).toEqual(['presentation:railway-opening']);
  expect(pendingPresentation(store.town)?.id).toBe('railway-opening');
  full = false;
  expect(store.save()).toBe(true);
  expect(store.heldAcknowledgements).toEqual([]);
  expect(pendingPresentation(nextSession())).toBeUndefined();
});

it('keeps the Build tab open for a purchase after a held railway opening', async () => {
  const town = createTown();
  town.coins = 1e7;
  town.buildings.railDepot = 1;
  town.presentations = { 'railway-opening': 'pending' };
  const { store, view } = await village(town);
  view.completePresentation();
  expect(view.openingPresentation.value).toBeFalsy();
  full = false;
  view.dialogMode.value = 'build';
  const row = view.buildList.value.find((entry) => entry.offer?.cost > 0);
  expect(row).toBeDefined();
  const before = store.town.coins;
  view.selectParcel(row.id);
  expect(store.town.coins).toBeLessThan(before);
  expect(view.dialogMode.value).toBe('build');
});

it('retains a dismissed era receipt across a same-town cloud refresh before the next save', async () => {
  const town = completedRiverTown();
  town.transition = {
    id: 'frontier:river-rail',
    from: 'frontier',
    to: 'river-rail',
    pending: true,
  };
  const { store, view } = await village(town);
  view.completeEraCinematic();
  expect(store.heldAcknowledgements).toEqual(['era:frontier:river-rail']);
  full = false;
  const refreshed = JSON.parse(saves.get(SAVE_KEY));
  refreshed.town.coins += 50;
  saves.set(SAVE_KEY, JSON.stringify(refreshed));
  store.reloadLocal();
  expect(store.save()).toBe(true);
  expect(JSON.parse(saves.get(SAVE_KEY)).town.transition.pending).toBe(false);
});

it('retains a held era receipt through a sync pull for the active account town', async () => {
  const { townStorage } = await import('../src/services/townStorage');
  const { localProfile } = await import('../src/services/localProfile');
  const { createSyncService } = await import('../src/services/syncService');
  const account = { id: 'mayor' };
  const townId = crypto.randomUUID();
  const town = completedRiverTown();
  town.transition = {
    id: 'frontier:river-rail',
    from: 'frontier',
    to: 'river-rail',
    pending: true,
  };
  const remote = { townId, name: 'Review', revision: 1, profile: { ...freshProfile(), town } };
  townStorage.account(account);
  townStorage.remember(remote, account.id);
  townStorage.select(townId, account.id);
  guardedPinia();
  const store = useCampaignStore();
  full = true;
  expect(store.acknowledgeEra()).toBe(false);
  expect(store.heldAcknowledgements).toEqual(['era:frontier:river-rail']);
  full = false;
  const updated = structuredClone(JSON.parse(JSON.stringify(remote)));
  updated.revision++;
  updated.profile.town.coins += 50;
  const applied = vi.fn(() => {
    const resume = localProfile.suspendWrites();
    try {
      store.reloadLocal();
    } finally {
      resume();
    }
  });
  const sync = createSyncService({
    storage: townStorage,
    request: async () => updated,
    account: () => account,
    targets: () => [{ meta: townStorage.activeMeta() }],
    applied,
  });
  await sync.sync();
  expect(applied).toHaveBeenCalledOnce();
  expect(store.town.coins).toBe(updated.profile.town.coins);
  expect(store.save()).toBe(true);
  expect(townStorage.active().profile.town.transition.pending).toBe(false);
});

it('keeps Build open before a held railway receipt has been saved', async () => {
  const town = createTown();
  town.buildings.railDepot = 1;
  town.presentations = { 'railway-opening': 'pending' };
  const { store, view } = await village(town);
  view.completePresentation();
  expect(pendingPresentation(store.town)?.id).toBe('railway-opening');
  view.dialogMode.value = 'build';
  view.showConstruction(true);
  expect(view.dialogMode.value).toBe('build');
});

it('drops held acknowledgements when another town is loaded', async () => {
  const { townStorage } = await import('../src/services/townStorage');
  const account = { id: 'mayor' };
  const town = completedRiverTown();
  town.transition = {
    id: 'frontier:river-rail',
    from: 'frontier',
    to: 'river-rail',
    pending: true,
  };
  const first = {
    townId: crypto.randomUUID(),
    name: 'First',
    revision: 1,
    profile: { ...freshProfile(), town },
  };
  const second = structuredClone({ ...first, townId: crypto.randomUUID(), name: 'Second' });
  townStorage.account(account);
  townStorage.remember(first, account.id);
  townStorage.remember(second, account.id);
  townStorage.select(first.townId, account.id);
  guardedPinia();
  const store = useCampaignStore();
  full = true;
  expect(store.acknowledgeEra()).toBe(false);
  full = false;
  townStorage.select(second.townId, account.id);
  store.reloadLocal();
  expect(store.heldAcknowledgements).toEqual([]);
  expect(store.town.transition.pending).toBe(true);
});

it('keeps a device town receipt pending when sign-out in another tab precedes dismissal in the old view', async () => {
  const { townStorage, createTownStorage } = await import('../src/services/townStorage');
  const town = completedRiverTown();
  town.transition = {
    id: 'frontier:river-rail',
    from: 'frontier',
    to: 'river-rail',
    pending: true,
  };
  const profile = { ...freshProfile(), town };
  townStorage.ensure(profile);
  const deviceId = townStorage.activeMeta().id;
  const account = { id: 'mayor' };
  const townId = crypto.randomUUID();
  townStorage.account(account);
  townStorage.remember({ townId, name: 'Account town', revision: 1, profile }, account.id);
  townStorage.select(townId, account.id);
  guardedPinia();
  const store = useCampaignStore();
  expect(townStorage.activeMeta().id).toBe(townId);
  // A different tab signs out. The storage event that replaces this tab's view is queued.
  createTownStorage({
    storage: () => globalThis.localStorage,
    session: () => null,
    changed: () => {},
  }).logout();
  expect(townStorage.activeMeta().id).toBe(deviceId);
  expect(store.acknowledgeEra()).toBe(false);
  store.reloadLocal();
  expect(store.save()).toBe(true);
  expect(townStorage.active().profile.town.transition.pending).toBe(true);
});

it('keeps the imported town dismissal through a same-town reload', async () => {
  const { townStorage } = await import('../src/services/townStorage');
  const { createSaveFile } = await import('../src/services/saveTransfer');
  townStorage.ensure(freshProfile());
  guardedPinia();
  const store = useCampaignStore();
  const town = completedRiverTown();
  town.transition = {
    id: 'frontier:river-rail',
    from: 'frontier',
    to: 'river-rail',
    pending: true,
  };
  const imported = { id: crypto.randomUUID(), name: 'Imported' };
  store.importSave(createSaveFile({ ...freshProfile(), town }, imported));
  expect(townStorage.activeMeta().id).toBe(imported.id);
  full = true;
  expect(store.acknowledgeEra()).toBe(false);
  full = false;
  store.reloadLocal();
  expect(store.save()).toBe(true);
  expect(townStorage.active().profile.town.transition.pending).toBe(false);
});

it('keeps the device copy pending after attaching it, signing out in a second tab and dismissing in the old view', async () => {
  const { townStorage, createTownStorage } = await import('../src/services/townStorage');
  const town = completedRiverTown();
  town.transition = {
    id: 'frontier:river-rail',
    from: 'frontier',
    to: 'river-rail',
    pending: true,
  };
  const profile = { ...freshProfile(), town };
  townStorage.ensure(profile);
  const id = townStorage.activeMeta().id;
  const account = { id: 'mayor' };
  townStorage.account(account);
  townStorage.attach(
    { townId: id, name: 'Account copy', revision: 1 },
    account.id,
    townStorage.activeMeta().sequence,
  );
  guardedPinia();
  const store = useCampaignStore();
  expect(townStorage.activeMeta().owner).toBe(account.id);
  const currentKey = townStorage.selectedKey();
  townStorage.setWriteGuard((key) => key === currentKey);
  try {
    createTownStorage({
      storage: () => globalThis.localStorage,
      session: () => null,
      changed: () => {},
    }).logout();
    expect(townStorage.activeMeta().owner).toBeNull();
    expect(store.acknowledgeEra()).toBe(false);
    townStorage.setWriteGuard(() => true);
    store.reloadLocal();
    expect(store.save()).toBe(true);
    expect(townStorage.active().profile.town.transition.pending).toBe(true);
  } finally {
    townStorage.setWriteGuard(() => true);
  }
});

// A village the sheriff fully protects: its raid pays a bounty and counts for Town Guardian.
function raidedTown() {
  const town = createTown();
  town.coins = 600;
  Object.assign(town.buildings, { home: 1, well: 1, farm: 1, sheriff: 3, bank: 3 });
  town.nextRaidRun = 0;
  return banditEncounter(normalizeTown(town));
}

it('closes a raid that cannot be saved, then pays it once when saving works', async () => {
  const town = raidedTown();
  const { id, outcome } = town.events[BANDIT_EVENT];
  expect(outcome).toBe('protected');
  const { store, view } = await village(town);
  store.reloadLocal();
  view.enterVillage();
  expect(view.playingRaid.value?.id).toBe(id);
  view.finishRaid();
  expect(view.playingRaid.value).toBeNull();
  expect(store.saveWarning).toContain('not saving');
  expect(store.town.events[BANDIT_EVENT].seen).toBe(false);
  expect(store.town.coins).toBe(town.coins);
  // Coming back in this session does not play it again.
  view.enterVillage();
  expect(view.playingRaid.value).toBeNull();
  // The next save that works pays the bounty and the Town Guardian credit, once.
  full = false;
  expect(store.save()).toBe(true);
  expect(store.save()).toBe(true);
  const { bounty, seen } = store.town.events[BANDIT_EVENT];
  expect(seen).toBe(true);
  expect(bounty).toBeGreaterThan(0);
  expect(store.town.coins).toBe(town.coins + bounty);
  expect(store.honours.counts.guardian).toBe(1);
  expect(store.integrity.actions.filter((action) => action.kind === 'raid-seen')).toHaveLength(1);
  expect(nextSession().coins).toBe(town.coins + bounty);
});

it('replays an unsaved raid in the next session, unpaid until then', async () => {
  const town = raidedTown();
  const { view } = await village(town);
  view.enterVillage();
  view.finishRaid();
  const saved = nextSession();
  expect(saved.events[BANDIT_EVENT].seen).toBe(false);
  expect(saved.coins).toBe(town.coins);
});

// A raid that took coins, with the bank's next level ready to finish.
function stolenTown() {
  const town = createTown();
  town.coins = 600;
  Object.assign(town.buildings, { home: 1, well: 1, farm: 1, square: 4, sheriff: 2 });
  town.nextRaidRun = 0;
  const raided = banditEncounter(normalizeTown(town));
  raided.projects.bank = { id: 'bank', stage: 1, wins: 1, required: 1 };
  expect(raided.events[BANDIT_EVENT].outcome).toBe('stolen');
  return raided;
}
const closedRaid = async (town) => {
  const opened = await village(town, { builderHammers: 2 });
  opened.view.enterVillage();
  opened.view.finishRaid();
  expect(opened.view.playingRaid.value).toBeNull();
  expect(opened.view.gate.value.pendingRaid).toBe(false);
  return opened;
};
const kinds = (store) => store.integrity.actions.map((action) => action.kind);

it.each([
  ['a finished defence', stolenTown, (store) => store.finishConstruction('bank', 1)],
  [
    'a builder hammer',
    () => ({ ...stolenTown(), projects: {} }),
    (store) => store.useBuilderHammer('sheriff', 2),
  ],
  [
    'a new era',
    () => banditEncounter({ ...completedRiverTown(), nextRaidRun: 0 }),
    (store) => store.advanceEra('river-rail'),
  ],
])('keeps a closed raid as the player closed it before %s', async (_name, town, act) => {
  const raided = town();
  const { loss, outcome } = raided.events[BANDIT_EVENT];
  const { store } = await closedRaid(raided);
  // The raid still cannot be stored, though the change after it could be.
  full = (value) => value.includes('raid-seen');
  expect(act(store)).toBe(false);
  expect(store.town.events[BANDIT_EVENT]).toEqual(raided.events[BANDIT_EVENT]);
  full = false;
  expect(act(store)).toBe(true);
  expect(store.town.events[BANDIT_EVENT]).toMatchObject({ loss, outcome, seen: true });
  expect(kinds(store).filter((kind) => kind === 'raid-seen')).toHaveLength(1);
  expect(kinds(store).at(-1)).not.toBe('raid-seen');
});

it('never rings the bell for a raid the player closed', async () => {
  const town = stolenTown();
  const { store } = await closedRaid(town);
  const { id, loss } = town.events[BANDIT_EVENT];
  for (const failing of [(value) => value.includes('raid-seen'), false]) {
    full = failing;
    expect(store.ringTownBell(id)).toBe(false);
    expect(store.town.coins).toBe(town.coins);
    expect(store.town.events[BANDIT_EVENT]).toMatchObject({ loss, seen: !failing });
  }
});

it('plays the next due raid as soon as saving works again', async () => {
  const town = { ...stolenTown(), nextRaidRun: 0 };
  const { view } = await closedRaid(town);
  full = false;
  view.enterVillage();
  expect(view.playingRaid.value?.id).toBe(town.events[BANDIT_EVENT].id + 1);
});

it('shows a different raid that another device saved under the same number', async () => {
  const town = stolenTown();
  const { store } = await closedRaid(town);
  full = false;
  const cloud = JSON.parse(saves.get(SAVE_KEY));
  cloud.town.completedRuns = 3;
  cloud.town.events[BANDIT_EVENT].atRun = 3;
  saves.set(SAVE_KEY, JSON.stringify(cloud));
  store.reloadLocal();
  expect(store.heldAcknowledgements).toHaveLength(1);
  store.save();
  expect(store.town.events[BANDIT_EVENT]).toMatchObject({ atRun: 3, seen: false });
});

// Every event the stage can play over the village has a failed-save case above, so a new
// kind cannot trap the player the way the railway opening, eras and raids each did.
it('covers every event that can cover the village', () => {
  const covered = ['era', 'raid', 'presentation'];
  const waiting = ['waiting'];
  expect(Object.keys(townEventStage({ town: createTown() })).sort()).toEqual(
    [...covered, ...waiting].sort(),
  );
});
