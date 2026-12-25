import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia } from 'pinia';
import VisitPresence from '../src/components/community/VisitPresence.vue';
import PublicProfile from '../src/components/account/PublicProfile.vue';
import VillageVisit from '../src/components/community/VillageVisit.vue';
import { cloud } from '../src/services/cloudProfile';
import { ACCOUNT_KEY, SAVE_KEY, townStorage } from '../src/services/townStorage';
import { createTown } from '../src/data/town';
import {
  clientComponent,
  findNode,
  mountComponent,
  nodeText,
  settle,
} from './helpers/componentMount';
import { find, sfc } from './helpers/componentFragments';

// The share-link page, as a first-time visitor opens it: no save on this device, maybe no
// readable storage at all, possibly a private profile on the server.
vi.mock('../src/composables/useVillageVisitors', async () => {
  const { ref } = await import('vue');
  return { useVillageVisitors: () => ({ snapshot: ref(null), error: ref('') }) };
});
let poller;
vi.mock('../src/services/villagePolling', () => ({
  createVillagePoller(options) {
    poller = options;
    return { start() {}, stop() {}, resume() {} };
  },
}));

const PRESENCE = 'src/components/community/VisitPresence.vue';
const PROFILE = 'src/components/account/PublicProfile.vue';
const VISIT = 'src/components/community/VillageVisit.vue';
// The fake DOM has no <select> options, so these render their real template without the
// town picker.
const withoutPicker = (path) => {
  const template = sfc(path).template;
  const picker = find(
    template.ast,
    (node) => node.tag === 'label' && node.children?.some((child) => child.tag === 'select'),
  );
  return template.content.replace(picker.loc.source, '');
};
const home = { townId: 'home-town', name: 'Silver Creek', publicId: 'home-public' };
let visitor, mounted, values;
beforeEach(() => {
  values = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  });
  vi.stubGlobal('sessionStorage', { getItem: () => null, setItem() {}, removeItem() {} });
  vi.stubGlobal(
    'document',
    Object.assign(new EventTarget(), { hidden: false, body: { style: {} } }),
  );
  vi.stubGlobal('window', new EventTarget());
  cloud.account = null;
  cloud.sessionExpired = false;
  cloud.csrf = '';
  mounted = [];
  visitor = { profile: null, towns: [] };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => ({
      ok: true,
      status: 200,
      json: async () =>
        url.endsWith('/account/profile')
          ? visitor
          : { active: true, visitId: 'stay-1', expiresAt: Date.now() + 30_000 },
    })),
  );
});
afterEach(() => {
  mounted.forEach((unmount) => unmount());
  vi.unstubAllGlobals();
});

const presenceCalls = () =>
  fetch.mock.calls.filter(
    ([url, options]) => url.endsWith('/presence') && options.method === 'POST',
  );
async function mount(component, path, props = {}) {
  const emitted = [];
  const { root, unmount } = mountComponent(clientComponent(component, path, withoutPicker(path)), {
    ...props,
    onTown: (town) => emitted.push(town),
  });
  mounted.push(unmount);
  await settle();
  return { root, emitted };
}

describe('a first-time visitor on a share link', () => {
  it('joins the visit anonymously without a town on this device', async () => {
    const { root } = await mount(VisitPresence, PRESENCE, { villageId: 'shared-town' });
    expect(nodeText(root)).not.toContain('Live visit unavailable');
    expect(nodeText(root)).toContain('You appear as Visitor while visiting.');
    expect(presenceCalls()).toHaveLength(1);
    expect(JSON.parse(presenceCalls()[0][1].body)).toMatchObject({ townId: null });
  });

  it('joins even when the save on this device cannot be read', async () => {
    values.set(SAVE_KEY, '{"damaged');
    const { root } = await mount(VisitPresence, PRESENCE, { villageId: 'shared-town' });
    expect(nodeText(root)).not.toContain('Live visit unavailable');
    expect(presenceCalls()).toHaveLength(1);
  });

  it('previews the public profile of a signed-in mayor whose town is not on this device', async () => {
    visitor = { profile: { displayName: 'Alice', visitingTownId: null }, towns: [home] };
    townStorage.account({ id: 'alice' }, true);
    cloud.account = { id: 'alice' };
    const { root } = await mount(PublicProfile, PROFILE, { account: 'alice' });
    await vi.waitFor(() => expect(nodeText(root)).toContain('Mayor of Silver Creek'));
  });
});

describe('another tab signs in during a visit', () => {
  const news = {
    'its storage event': () =>
      window.dispatchEvent(Object.assign(new Event('storage'), { key: ACCOUNT_KEY })),
    'a return to this tab': () => document.dispatchEvent(new Event('visibilitychange')),
  };
  const orders = Object.keys(news);
  it('takes the first player’s thanks out of the visit', async () => {
    townStorage.account({ id: 'alice' }, true);
    visitor = { profile: { displayName: 'Alice', visitingTownId: null }, towns: [home] };
    const players = [];
    await mount(VisitPresence, PRESENCE, {
      villageId: 'shared-town',
      onPlayer: () => players.push(1),
    });
    expect(players).toHaveLength(0);
    townStorage.account({ id: 'bob' }, true);
    news['a return to this tab']();
    await settle();
    expect(players).toHaveLength(1);
    // The page passes it on to the visit, which forgets them.
    expect(sfc(VISIT).template.content).toContain('@player="forgetPlayer"');
  });

  // A share link names no account, so its token is refused; an open game names one.
  it.each([
    [403, null],
    [409, 'account_changed'],
  ])(
    'takes them out as well when only the server knows of the next player: %s',
    async (status, code) => {
      townStorage.account({ id: 'alice' }, true);
      visitor = { profile: { displayName: 'Alice', visitingTownId: null }, towns: [home] };
      const players = [];
      const answer = fetch.getMockImplementation();
      let refusing = true;
      fetch.mockImplementation(async (url, options) => {
        if (!refusing || !url.endsWith('/presence') || options.method !== 'POST')
          return answer(url, options);
        visitor = { profile: { displayName: 'Bob' }, towns: [{ ...home, townId: 'bobs-town' }] };
        return { ok: false, status, json: async () => ({ code }) };
      });
      const { root, emitted } = await mount(VisitPresence, PRESENCE, {
        villageId: 'shared-town',
        onPlayer: () => players.push(1),
      });
      await vi.waitFor(() => expect(emitted.at(-1)).toMatchObject({ townId: 'bobs-town' }));
      expect(players).toHaveLength(1);
      // A server that goes on refusing is asked once more, not for ever.
      await vi.waitFor(() => expect(nodeText(root)).toContain('Live visit unavailable.'));
      await settle();
      expect(presenceCalls()).toHaveLength(2);
      expect(nodeText(root)).not.toContain('Alice');
      refusing = false;
      findNode(root, (node) => node.type === 'button').props.onClick();
      await vi.waitFor(() => expect(nodeText(root)).toContain('You appear as Bob'));
    },
  );

  it.each([orders, orders.toReversed()])(
    'forgets the first player, whose towns must not show under the next: %s, then %s',
    async (...order) => {
      townStorage.account({ id: 'alice' }, true);
      visitor = { profile: { displayName: 'Alice', visitingTownId: null }, towns: [home] };
      const { root, emitted } = await mount(VisitPresence, PRESENCE, { villageId: 'shared-town' });
      expect(emitted.at(-1)).toMatchObject({ townId: home.townId });
      expect(nodeText(root)).toContain('Alice');
      townStorage.account({ id: 'bob' }, true);
      const answer = fetch.getMockImplementation();
      fetch.mockImplementation(async () => ({ ok: false, status: 503, json: async () => ({}) }));
      const joined = presenceCalls().length;
      news[order[0]]();
      await settle();
      expect(emitted.at(-1)).toBeNull();
      expect(nodeText(root)).not.toContain('Alice');
      expect(presenceCalls()).toHaveLength(joined);
      // The other news brings nothing new, so it asks for nothing.
      const asked = fetch.mock.calls.length;
      news[order[1]]();
      await settle();
      expect(fetch.mock.calls).toHaveLength(asked);
      // The next player's towns come with "Try again".
      fetch.mockImplementation(answer);
      visitor = { profile: { displayName: 'Bob' }, towns: [{ ...home, townId: 'bobs-town' }] };
      findNode(root, (node) => node.type === 'button').props.onClick();
      await vi.waitFor(() => expect(emitted.at(-1)).toMatchObject({ townId: 'bobs-town' }));
      expect(nodeText(root)).toContain('Bob');
    },
  );

  it('names the account whose profile it loaded, inside the game', async () => {
    townStorage.account({ id: 'alice' }, true);
    cloud.account = { id: 'alice' };
    visitor = { profile: { displayName: 'Alice', visitingTownId: null }, towns: [home] };
    const { emitted } = await mount(VisitPresence, PRESENCE, { villageId: 'shared-town' });
    expect(presenceCalls()[0][1].headers).toMatchObject({ 'X-Account-Id': 'alice' });
    expect(emitted.at(-1)).toMatchObject({ townId: home.townId, account: 'alice' });
  });
});

describe('the public profile in the Mayor’s Office', () => {
  beforeEach(() => {
    townStorage.account({ id: 'alice' }, true);
    cloud.account = { id: 'alice' };
  });
  it('sends only the choices changed here', async () => {
    visitor = {
      profile: { displayName: 'Alice', visitingTownId: home.townId, anonymousVisits: false },
      towns: [home],
    };
    let state;
    const Profile = clientComponent(PublicProfile, PROFILE, '<p></p>', (setup) => (state = setup));
    mounted.push(mountComponent(Profile, { account: 'alice' }).unmount);
    await vi.waitFor(() => expect(state.loading.value).toBe(false));
    const sent = () => JSON.parse(fetch.mock.calls.at(-1)[1].body);
    // Another device cleared the name and turned private visits on after this page loaded.
    visitor = { profile: { displayName: '', anonymousVisits: true, visitingTownId: null } };
    state.townId.value = null;
    await state.save();
    expect(sent()).toEqual({ visitingTownId: null });
    expect(state.name.value).toBe('');
    expect(state.anonymous.value).toBe(true);
    state.anonymous.value = false;
    await state.save();
    expect(sent()).toEqual({ anonymousVisits: false });
    state.name.value = 'Alicia ';
    await state.save();
    expect(sent()).toMatchObject({ displayName: 'Alicia' });
  });

  it('stores the first choice again when the reply to another one was lost', async () => {
    visitor = {
      profile: { displayName: 'Alice', visitingTownId: null, anonymousVisits: true },
      towns: [home],
    };
    let state;
    const Profile = clientComponent(PublicProfile, PROFILE, '<p></p>', (setup) => (state = setup));
    mounted.push(mountComponent(Profile, { account: 'alice' }).unmount);
    await vi.waitFor(() => expect(state.loading.value).toBe(false));
    const sent = () => JSON.parse(fetch.mock.calls.at(-1)[1].body);
    state.anonymous.value = false;
    fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await state.save();
    expect(state.message.value).not.toBe('Public profile saved.');
    // The server may have stored the public choice, so private must be sent again.
    state.anonymous.value = true;
    await state.save();
    expect(sent()).toEqual({ anonymousVisits: true });
    expect(state.message.value).toBe('Public profile saved.');
    state.name.value = 'Alicia';
    await state.save();
    expect(sent()).toEqual({ displayName: 'Alicia' });
    // A refused save stored nothing: a choice taken back is not sent over another device's.
    state.anonymous.value = !state.anonymous.value;
    state.name.value = '!!';
    fetch.mockResolvedValueOnce({
      ok: false,
      status: 422,
      json: async () => ({ error: 'Choose another public name.' }),
    });
    await state.save();
    state.anonymous.value = !state.anonymous.value;
    state.name.value = 'Alina';
    await state.save();
    expect(sent()).toEqual({ displayName: 'Alina' });
  });

  it('takes no other choice while the public profile is being saved', async () => {
    visitor = { profile: { displayName: 'Alice', visitingTownId: null }, towns: [home] };
    const { root } = await mount(PublicProfile, PROFILE, { account: 'alice' });
    const disabled = () =>
      [(n) => n.type === 'input', (n) => n.props.role === 'switch'].map(
        (match) => !!findNode(root, match).props.disabled,
      );
    await vi.waitFor(() => expect(disabled()).toEqual([false, false]));
    let answer;
    fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    findNode(root, (n) => n.type === 'form').props.onSubmit({ preventDefault() {} });
    await settle();
    expect(disabled()).toEqual([true, true]);
    await vi.waitFor(() => expect(answer).toBeDefined());
    answer({ ok: true, json: async () => visitor });
    await vi.waitFor(() => expect(disabled()).toEqual([false, false]));
  });
});

describe('a private visit', () => {
  it('says the visitor appears as a plain visitor and still visits as their town', async () => {
    visitor = {
      profile: { displayName: 'Alice', anonymousVisits: true, visitingTownId: home.townId },
      towns: [home],
    };
    const { root, emitted } = await mount(VisitPresence, PRESENCE, { villageId: 'shared-town' });
    expect(nodeText(root)).toContain('You appear as Visitor while visiting.');
    expect(nodeText(root)).not.toContain('Alice');
    expect(emitted.at(-1)).toEqual({ townId: home.townId, name: home.name });
    expect(JSON.parse(presenceCalls()[0][1].body)).toMatchObject({ townId: home.townId });
  });

  it('names a public visitor with their town', async () => {
    visitor = { profile: { displayName: 'Alice', visitingTownId: home.townId }, towns: [home] };
    const { root } = await mount(VisitPresence, PRESENCE, { villageId: 'shared-town' });
    expect(nodeText(root)).toContain('You appear as Alice · Mayor of Silver Creek while visiting.');
  });
});

describe('the owner stops sharing during a full screen visit', () => {
  it('closes the open guestbook and gives the page its scrolling back', async () => {
    vi.useFakeTimers();
    try {
      let state;
      const village = { villageId: 'shared-town', name: 'Red Rock', appearance: createTown() };
      const Visit = clientComponent(
        VillageVisit,
        VISIT,
        '<p>{{ unshared }} {{ fullscreen }} {{ inspected }}</p>',
        (setup) => (state = setup),
      );
      const { unmount } = mountComponent(Visit, { village }, { pinia: createPinia() });
      mounted.push(unmount);
      await settle();
      document.body.style.overflow = 'auto';
      state.fullscreen.value = true;
      await settle();
      state.inspected.value = 'guestbook';
      await settle();
      expect(document.body.style.overflow).toBe('hidden');
      poller.gone();
      await settle();
      expect(state.unshared.value).toBe(true);
      expect(state.inspected.value).toBe('');
      expect(state.fullscreen.value).toBe(false);
      expect(document.body.style.overflow).toBe('auto');
    } finally {
      vi.useRealTimers();
    }
  });
});
