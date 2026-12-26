import { createPinia, setActivePinia } from 'pinia';
import { ESLint } from 'eslint';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AccountPanel from '../src/components/account/AccountPanel.vue';
import { cloud, configureSync, missedSession, refreshAccount } from '../src/services/cloudProfile';
import { townStorage } from '../src/services/townStorage';
import {
  clientComponent,
  findNode,
  mountComponent,
  nodeText,
  settle,
} from './helpers/componentMount';

// The Mayor's Office shows one account. Another tab may sign in to a different one while it
// is open: the browser's session is then that account's, and any reply carries its CSRF token.
vi.mock('../src/components/account/AccountSignIn.vue', () => ({
  default: { render: () => 'Sign-in form' },
}));
vi.mock('../src/components/account/TownSlots.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/components/account/TownManage.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/components/account/DeviceCopies.vue', () => ({ default: { render: () => null } }));
vi.mock('../src/services/recoveryStore', () => ({
  recoveryStore: { clearOwner: () => cleanup(), list: async () => [] },
}));

const cleanup = vi.hoisted(() => vi.fn(async () => {}));
let session, sent, names, root, unmount, reloaded;
const button = (label) =>
  findNode(root, (node) => node.type === 'button' && nodeText(node).includes(label));
const press = async (label) => {
  await button(label).props.onClick();
  await settle();
};
// Another tab of this browser signs in: the shared cookie and the stored account change.
function signInElsewhere(id) {
  session = id;
  townStorage.account({ id }, true);
}
beforeEach(async () => {
  const values = new Map();
  vi.stubGlobal('localStorage', {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  });
  vi.stubGlobal('document', {
    activeElement: null,
    addEventListener() {},
    removeEventListener() {},
  });
  // v-model checks whether a document or shadow root focuses the input.
  vi.stubGlobal('Document', class {});
  vi.stubGlobal('ShadowRoot', class {});
  vi.stubGlobal('location', new URL('https://hollow.test/'));
  sent = [];
  // Without `names` the server ignores the header, so those tests cover the page alone.
  names = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, { method, headers }) => {
      const reply = (data, status = 200) => ({ ok: status < 300, status, json: async () => data });
      const path = url.split('/api/v1/')[1];
      const named = headers['X-Account-Id'];
      if (names && named && named !== session)
        return reply(
          { error: 'The account changed. Sign in again.', code: 'account_changed' },
          409,
        );
      if (method !== 'GET') {
        if (headers['X-CSRF-Token'] !== `csrf-${session}`) return reply({ error: 'Refresh' }, 403);
        sent.push(`${method} ${path} on ${session}`);
        return reply({ ok: true });
      }
      return reply(
        {
          account: {
            account: { id: session, email: `${session}@example.test` },
            towns: [],
            csrf: `csrf-${session}`,
          },
          'account/data': {
            publicName: `Mayor ${session}`,
            email: `${session}@example.test`,
            pendingEmail: `new-${session}@example.test`,
            lastIp: '203.0.113.7',
            createdAt: 10000,
            sessions: 2,
          },
          'account/profile': {
            profile: { displayName: '', visitingTownId: null, anonymousVisits: false },
            towns: [],
            csrf: `csrf-${session}`,
          },
        }[path],
      );
    }),
  );
  session = 'account-a';
  townStorage.account({ id: session, email: `${session}@example.test` }, true);
  configureSync({});
  const Panel = clientComponent(AccountPanel, 'src/components/account/AccountPanel.vue');
  setActivePinia(createPinia());
  ({ root, unmount } = mountComponent(Panel, {
    section: 'office',
    onChanged: (reloaded = vi.fn()),
  }));
  await vi.waitFor(() => expect(nodeText(root)).toContain('Mayor account-a'));
  await vi.waitFor(() => expect(cloud.csrf).toBe('csrf-account-a'));
});
afterEach(() => {
  unmount();
  vi.unstubAllGlobals();
});

// Each action of the Office, from opening its tab to its last press.
const actions = {
  'sign out': ['POST auth/logout', () => press('Devices'), () => press('Sign out')],
  'sign out on every device': [
    'POST auth/revoke-all',
    () => press('Devices'),
    () => press('Sign out on every device'),
  ],
  'delete the account': [
    'DELETE account',
    async () => {
      await press('Delete');
      findNode(root, (node) => node.type === 'input' && node.props.autocomplete === 'off').props[
        'onUpdate:modelValue'
      ]('DELETE MY ACCOUNT');
      await settle();
    },
    async () => {
      findNode(root, (node) => node.type === 'form').props.onSubmit({ preventDefault() {} });
      await settle();
    },
  ],
};
describe.each(Object.entries(actions))('%s in the Mayor’s Office', (_, [request, open, act]) => {
  it('acts on the account the Office shows', async () => {
    await open();
    await act();
    expect(sent).toEqual([`${request} on account-a`]);
  });
  it('sends nothing when another account signed in and this tab missed it', async () => {
    await open();
    signInElsewhere('account-b');
    await act();
    expect(sent).toEqual([]);
    expect(nodeText(root)).toContain('Sign-in form');
    expect(nodeText(root)).toContain('The account changed. Sign in again.');
    expect(townStorage.auth().account.id).toBe('account-b');
    // It can still follow the other tab.
    expect(missedSession()).toBe(true);
    configureSync({});
    await vi.waitFor(() => expect(nodeText(root)).toContain('Mayor account-b'));
  });
});

it.each([
  ['ends', () => {}],
  ['fails', () => Promise.reject(new Error('Blocked'))],
])('says nothing about a deleted account to the next one when its cleanup %s', async (_, end) => {
  const [, open, act] = actions['delete the account'];
  let finish;
  cleanup.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)).then(end));
  await open();
  await act();
  await vi.waitFor(() => expect(finish).toBeTypeOf('function'));
  signInElsewhere('account-b');
  configureSync({});
  await settle();
  finish();
  await vi.waitFor(() => expect(nodeText(root)).toContain('Mayor account-b'));
  await settle();
  expect(nodeText(root)).not.toContain('account was deleted');
  expect(nodeText(root)).not.toContain('backup cleanup failed');
  // The next player may be in the middle of a puzzle.
  expect(reloaded).not.toHaveBeenCalled();
});

it.each(['another account', 'nobody'])(
  'tells only its own player that a download failed (now signed in: %s)',
  async (next) => {
    await press('Delete');
    let answer;
    fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const download = button('Download my data').props.onClick();
    await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
    if (next === 'nobody') townStorage.logout();
    else signInElsewhere('account-b');
    configureSync({});
    await settle();
    answer({ ok: true, status: 200, json: async () => ({}) });
    await download;
    await settle();
    const reason = 'The account changed while this request was in progress.';
    if (next === 'nobody') expect(nodeText(root)).toContain(reason);
    else expect(nodeText(root)).not.toContain(reason);
  },
);

it.each([
  ['the page is gone that held it', () => null, 1],
  ['something else still holds it', () => ({}), 0],
])('takes the focus when the account changes and %s', async (_, holder, times) => {
  document.activeElement = holder();
  const close = findNode(root, (node) => node.props['aria-label'] === 'Close account settings');
  close.focus = vi.fn();
  signInElsewhere('account-b');
  configureSync({});
  await settle();
  expect(close.focus).toHaveBeenCalledTimes(times);
});

it('takes the focus from a sign-in form that starts afresh, with its message', async () => {
  townStorage.logout();
  configureSync({});
  await settle();
  cloud.error = 'Of the last player';
  const close = findNode(root, (node) => node.props['aria-label'] === 'Close account settings');
  close.focus = vi.fn();
  // The same as a session that came and went elsewhere: still nobody is signed in.
  cloud.session++;
  await settle();
  expect(close.focus).toHaveBeenCalledOnce();
  expect(nodeText(root)).not.toContain('Of the last player');
});

it('closes when another account signs in while the server answers', async () => {
  await press('Devices');
  const answer = fetch.getMockImplementation();
  fetch.mockImplementationOnce(async (...call) => {
    signInElsewhere('account-b');
    return answer(...call);
  });
  // Opening the profile reads from the server, whose reply carries B's CSRF token.
  await press('Profile');
  await vi.waitFor(() => expect(nodeText(root)).toContain('Sign-in form'));
  expect(cloud.csrf).toBe('');
  expect(townStorage.auth().account.id).toBe('account-b');
  expect(missedSession()).toBe(true);
});

it('shows a new Office when this tab follows the other account', async () => {
  await press('Devices');
  signInElsewhere('account-b');
  configureSync({});
  await refreshAccount();
  await vi.waitFor(() => expect(nodeText(root)).toContain('Mayor account-b'));
  expect(nodeText(root)).not.toContain('account-a');
  // Nothing opened for the first account stays open on the second.
  expect(button('Sign out on every device')).toBeUndefined();
});

it('greets a renewed session without the error of the last one', async () => {
  cloud.error = 'Please sign in again.';
  await settle();
  expect(nodeText(root)).toContain('Please sign in again.');
  signInElsewhere('account-a');
  configureSync({});
  await settle();
  expect(nodeText(root)).not.toContain('Please sign in again.');
});

it('saves no public profile, email or download for another account', async () => {
  signInElsewhere('account-b');
  const { savePublicProfile, loadPublicProfile } = await import('../src/services/visitorApi');
  const { requestEmailChange, loadDataSummary, downloadAccountData } =
    await import('../src/services/playerData');
  fetch.mockClear();
  for (const act of [
    () => savePublicProfile('account-a', { displayName: 'Wrong Mayor' }),
    () => loadPublicProfile('account-a'),
    () => requestEmailChange('account-a', 'new@example.test'),
    () => loadDataSummary('account-a'),
    () => downloadAccountData('account-a'),
  ]) {
    cloud.account = { id: 'account-a' };
    await expect(act()).rejects.toThrow('The account changed');
  }
  expect(fetch).not.toHaveBeenCalled();
});

it('refuses the account of a page this tab no longer uses', async () => {
  const { loadDataSummary } = await import('../src/services/playerData');
  // The stored account is still the page's; this tab has moved on.
  cloud.account = { id: 'account-b' };
  fetch.mockClear();
  await expect(loadDataSummary('account-a')).rejects.toThrow('The account changed');
  expect(fetch).not.toHaveBeenCalled();
});

it('offers the sign-in form when the server says the session is another account’s', async () => {
  // The other tab's sign-in reached the browser's cookie, not yet the stored account.
  session = 'account-b';
  names = true;
  const stored = townStorage.auth();
  await press('Devices');
  await press('Sign out on every device');
  expect(sent).toEqual([]);
  expect(cloud.account).toBeNull();
  expect(nodeText(root)).toContain('Sign-in form');
  expect(nodeText(root)).toContain('The account changed. Sign in again.');
  expect(nodeText(root)).not.toContain('Mayor account-a');
  // Every tab's account stays: the sign-in that replaced it is about to be stored.
  expect(townStorage.auth()).toEqual(stored);
});

// Players stream: an address on screen, whole or masked, shows them to everyone watching.
const ALSO_READ = ['aria-label', 'title', 'alt', 'placeholder', 'value'];
const everythingShown = (entry) =>
  [
    entry.text,
    entry.value,
    ...ALSO_READ.map((name) => entry.props[name]),
    ...entry.children.map(everythingShown),
  ]
    .filter(Boolean)
    .join(' ');
it.each(['Profile', 'Your data', 'Devices', 'Delete'])(
  'shows no part of the account’s addresses in the %s tab',
  async (tab) => {
    await press(tab);
    await vi.waitFor(() => expect(nodeText(root)).not.toContain('Loading…'));
    expect(cloud.account.email).toBe('account-a@example.test');
    if (tab === 'Profile') {
      expect(nodeText(root)).toContain('we sent to your new address');
      await press('Change email');
    }
    expect(everythingShown(root)).toContain('Close account settings');
    expect(everythingShown(root)).not.toMatch(/@|example\.test|•|203\.0/);
  },
);

it('forgets a typed address once it is sent or cancelled', async () => {
  const field = () => findNode(root, (node) => node.props.type === 'email');
  const form = () =>
    findNode(root, (node) => node.type === 'form' && !!findNode(node, (n) => n === field()));
  const leave = {
    cancel: () => press('Cancel'),
    send: () => form().props.onSubmit({ preventDefault() {} }),
  };
  for (const [how, close] of Object.entries(leave)) {
    await press('Change email');
    expect(field().value, how).toBe('');
    field().props['onUpdate:modelValue']('typed@example.test');
    await settle();
    expect(field().value, how).toBe('typed@example.test');
    await close();
    await vi.waitFor(() => expect(field()).toBeFalsy());
  }
  expect(sent).toEqual(['POST account/email on account-a']);
  await press('Change email');
  expect(field().value).toBe('');
});

it('keeps the form while a changed address is on its way', async () => {
  await press('Change email');
  const field = findNode(root, (node) => node.props.type === 'email');
  field.props['onUpdate:modelValue']('typed@example.test');
  await settle();
  let answer;
  fetch.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
  const form = findNode(
    root,
    (node) => node.type === 'form' && !!findNode(node, (n) => n === field),
  );
  form.props.onSubmit({ preventDefault() {} });
  await vi.waitFor(() => expect(answer).toBeTypeOf('function'));
  await settle();
  // Not disabled: the field would lose the focus the player needs after a failure.
  const locked = () => [!!field.props.readonly, !!button('Cancel').props.disabled];
  expect(locked()).toEqual([true, true]);
  expect(!!field.props.disabled).toBe(false);
  answer({ ok: false, status: 503, json: async () => ({ error: 'Try again later.' }) });
  await vi.waitFor(() => expect(locked()).toEqual([false, false]));
  expect(field.value).toBe('typed@example.test');
  expect(nodeText(root)).toContain('Try again later.');
});

it('keeps the game from reading an address to show it', async () => {
  const lint = async (code, filePath = 'src/components/account/NewCard.vue') =>
    (await new ESLint().lintText(code, { filePath }))[0].messages.filter(
      ({ ruleId }) => ruleId === 'address/never-shown',
    ).length;
  const card = (template, script = '') =>
    `<template><p>${template}</p></template>\n<script setup>\n${script}\n</script>\n`;
  expect(await lint(card('{{ cloud.account?.email }}'))).toBe(1);
  expect(await lint(card('{{ mask(summary.pendingEmail) }}'))).toBe(1);
  expect(await lint(card('{{ summary.lastIp }}'))).toBe(1);
  expect(await lint(card('{{ to }}', 'const to = summary.email;'))).toBe(1);
  expect(await lint(card('{{ email }}', 'const { email } = cloud.account;'))).toBe(1);
  expect(await lint(card('{{ to }}', "const { 'email': to } = cloud.account;"))).toBe(1);
  expect(await lint(card('{{ data.account.pendingEmailChange }}'))).toBe(1);
  expect(await lint(card('{{ data.activity.lastIpAddress }}'))).toBe(1);
  expect(await lint(card('{{ form.lastIp }}'))).toBe(1);
  const read = 'export const address = (cloud) => cloud.account.email;\n';
  expect(await lint(read, 'src/composables/useAddress.js')).toBe(1);
  expect(await lint(read, 'src/services/address.js')).toBe(1);
  // The admin panel looks players up, and the player reads what they type themselves.
  expect(await lint(read, 'src/admin/address.js')).toBe(0);
  const typing = "const email = ref('');\nconst send = () => sendLogin(email.value);";
  expect(await lint(card('{{ summary.emailSignIns }}', typing))).toBe(0);
  expect(await lint(card('{{ errors.email }}', 'const send = () => sendLogin(form.email);'))).toBe(
    0,
  );
});
