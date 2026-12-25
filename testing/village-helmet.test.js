import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia } from 'pinia';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import VillageVisit from '../src/components/community/VillageVisit.vue';
import TownResourceCollection from '../src/components/town/TownResourceCollection.vue';
import TownVisitorNotice from '../src/components/town/TownVisitorNotice.vue';
import { cloud, tapHiddenFind } from '../src/services/cloudProfile';
import { loadVisitorProfile } from '../src/services/visitorApi';
import { townStorage } from '../src/services/townStorage';
import { createTown } from '../src/data/town';
import { SPACE_HELMET } from '../src/data/townAnimals';
import { spaceHelmetReward } from '../src/game/town/TownRules';

vi.mock('../src/composables/useVillageVisitors', async () => {
  const { ref } = await import('vue');
  return { useVillageVisitors: () => ({ snapshot: ref(null), error: ref('') }) };
});

const home = { townId: 'home-town', name: 'Silver Creek' };
const origin = { x: 35, y: 60 };
let visitor, state;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  const values = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  });
  cloud.account = null;
  cloud.sessionExpired = false;
  cloud.csrf = '';
  visitor = { profile: { displayName: 'Alice' }, towns: [home], csrf: 'visit-csrf' };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => ({
      ok: true,
      status: 200,
      json: async () => (url.endsWith('/profile') ? visitor : { readyAt: 44_200 }),
    })),
  );
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function visit(extra = {}) {
  const town = { ...createTown(), era: SPACE_HELMET.debut };
  const village = { villageId: 'shared-town', name: 'Red Rock', appearance: town, ...extra };
  // Run the real setup and handlers without starting a WebGL scene or live polling.
  const app = createSSRApp({
    setup() {
      state = VillageVisit.setup({ village }, { expose() {} });
      return () => null;
    },
  });
  app.use(createPinia());
  await renderToString(app);
  const result = await loadVisitorProfile();
  // VisitPresence emits the server's selected town even on a direct share link,
  // where CloudRoot and its account/sync initialization never mount.
  state.homeTown.value = result.towns[0] ?? null;
  return state;
}

it('claims through the visit session without starting account sync', async () => {
  await loadVisitorProfile();
  expect(cloud.account).toBeNull();
  await expect(tapHiddenFind('shared-town', 'helmet', home.townId)).resolves.toEqual({
    readyAt: 44_200,
  });
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/v1/villages/shared-town/helmet',
    expect.objectContaining({
      method: 'POST',
      credentials: 'same-origin',
      headers: expect.objectContaining({ 'X-CSRF-Token': 'visit-csrf' }),
      body: JSON.stringify({ townId: home.townId }),
    }),
  );
});

it('bursts coins and confirms the rewarded town after a direct-link find', async () => {
  await visit();
  expect(cloud.account).toBeNull();
  await state.findHidden({ find: 'helmet', ...origin });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(state.finds.helmet.note).toEqual({ kind: 'found', town: home.name });
  expect(state.findMessage.value).toContain('Silver Creek receives half an hour');
  expect(state.findBurst.value).toMatchObject({ amount: null, origin });
  const html = await renderToString(
    createSSRApp({
      render: () =>
        h(TownResourceCollection, { resource: 'helmet-coins', ...state.findBurst.value }),
    }),
  );
  expect(html).toContain('collection-particles');
  expect(html).toContain('Found the astronaut: coins for your town!');
  await state.findHidden({ find: 'helmet', ...origin });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('counts cached town takings on a direct link without changing either save', async () => {
  const town = createTown();
  Object.assign(town.buildings, { home: 3, well: 3, farm: 3, saloon: 3 });
  townStorage.account({ id: 'owner' });
  townStorage.remember({ ...home, revision: 1, profile: { town } }, 'owner');
  const before = localStorage.getItem(townStorage.selectedKey());
  const saved = townStorage.get(home.townId, 'owner');
  await visit();
  await state.findHidden({ find: 'helmet', ...origin });
  expect(state.findBurst.value?.amount).toBe(spaceHelmetReward(town, 'visitor'));
  expect(state.findBurst.value?.amount).toBeGreaterThan(0);
  expect(townStorage.get(home.townId, 'owner')).toEqual(saved);
  expect(localStorage.getItem(townStorage.selectedKey())).toBe(before);
});

it('does not claim for signed-out visitors or owners visiting their own town', async () => {
  visitor = { profile: null, towns: [] };
  await visit();
  await state.findHidden({ find: 'helmet', ...origin });
  expect(state.finds.helmet.note).toEqual({ kind: 'signed-out' });
  expect(state.visitNotice.value.message).toContain('Sign in with a town of your own');
  expect(state.findBurst.value).toBeNull();
  state.homeTown.value = { own: true };
  await state.findHidden({ find: 'helmet', ...origin });
  expect(state.finds.helmet.note).toEqual({ kind: 'own' });
  expect(state.visitNotice.value.message).toContain('This is your own town');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it('announces a known cooldown on each tap without sending another claim', async () => {
  await visit({ helmetReadyAt: 44_200 });
  await state.findHidden({ find: 'helmet', ...origin });
  expect(state.findBurst.value).toBeNull();
  expect(state.visitNotice.value.message).toContain('Come back in 12 h.');
  const html = await renderToString(
    createSSRApp(TownVisitorNotice, { notice: state.visitNotice.value }),
  );
  expect(html).toContain('Come back in 12 h.');
  expect(html).toContain('role="status"');
  await vi.advanceTimersByTimeAsync(6000);
  expect(state.visitNotice.value).toBeNull();
  await state.findHidden({ find: 'helmet', ...origin });
  expect(state.visitNotice.value.message).toContain('Come back in 12 h.');
  expect(fetch).toHaveBeenCalledTimes(1);
});

it.each(['helmet_taken', 'helmet_resting'])('announces a server %s cooldown', async (code) => {
  await visit();
  fetch.mockResolvedValueOnce({
    ok: false,
    status: 409,
    json: async () => ({ code, readyAt: 44_200 }),
  });
  await state.findHidden({ find: 'helmet', ...origin });
  expect(state.findBurst.value).toBeNull();
  expect(state.visitNotice.value.message).toContain('12 h.');
  expect(state.finds.helmet.busy).toBe(false);
  await state.findHidden({ find: 'helmet', ...origin });
  expect(fetch).toHaveBeenCalledTimes(2);
});

it('announces failed claims and lets the player retry', async () => {
  await visit();
  fetch.mockRejectedValueOnce(new Error('Network unavailable.'));
  await state.findHidden({ find: 'helmet', ...origin });
  expect(state.visitNotice.value.message).toBe(
    'The server could not be reached. Check your connection and try again.',
  );
  expect(state.findBurst.value).toBeNull();
  await state.findHidden({ find: 'helmet', ...origin });
  expect(state.finds.helmet.note.kind).toBe('found');
  expect(state.findBurst.value).toMatchObject({ origin });
});

it('keeps the accepted coin burst if the optional local estimate cannot be read', async () => {
  townStorage.account({ id: 'owner' });
  await visit();
  localStorage.setItem('prospect-town-v2:owner:home-town', 'damaged');
  await state.findHidden({ find: 'helmet', ...origin });
  expect(state.finds.helmet.note.kind).toBe('found');
  expect(state.findBurst.value).toMatchObject({ amount: null, origin });
});

it('reports a visitor who has left in the dismissible map notice', async () => {
  await visit();
  await state.findVisitor('departed-visitor');
  expect(state.visitNotice.value).toEqual({ kind: 'unavailable' });
  const html = await renderToString(
    createSSRApp(TownVisitorNotice, { notice: state.visitNotice.value }),
  );
  expect(html).toContain('This visitor is no longer visible.');
  expect(html).toContain('Dismiss visitor notification');
  await vi.advanceTimersByTimeAsync(6000);
  expect(state.visitNotice.value).toBeNull();
});

it('keeps no thanks or rest of the first player for the next one', async () => {
  const state = await visit();
  await state.findHidden({ find: 'helmet', ...origin });
  await state.collectSaloon();
  expect(state.finds.helmet.note.kind).toBe('found');
  state.forgetPlayer();
  expect(state.finds.helmet).toMatchObject({ readyAt: 0, note: null });
  expect(state.visitNotice.value).toBeNull();
  expect(state.findBurst.value).toBeNull();
  expect(state.collected.value).toBe(false);
  // The town's own rest is the same for everyone.
  expect(state.finds.helmet.townReadyAt).toBe(44_200_000);
});

it.each([
  ['a find', { ok: true, status: 200, json: async () => ({ readyAt: 44_200 }) }, 44_200_000],
  ['a rest', { ok: false, status: 409, json: async () => ({ readyAt: 44_200 }) }, 0],
])('shows the next player nothing of %s that was still on its way', async (_, reply, townRest) => {
  const state = await visit();
  let answer;
  fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  const finding = state.findHidden({ find: 'helmet', ...origin });
  await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
  state.forgetPlayer();
  answer(reply);
  await finding;
  expect(state.finds.helmet).toMatchObject({
    readyAt: 0,
    townReadyAt: townRest,
    note: null,
    busy: false,
  });
  expect(state.findBurst.value).toBeNull();
  expect(state.visitNotice.value).toBeNull();
});

it('names the account whose town receives the find', async () => {
  const state = await visit();
  townStorage.account({ id: 'alice' }, true);
  cloud.account = { id: 'alice' };
  state.homeTown.value = { ...home, account: 'alice' };
  await state.findHidden({ find: 'helmet', ...origin });
  expect(fetch.mock.lastCall[1].headers).toMatchObject({ 'X-Account-Id': 'alice' });
});
