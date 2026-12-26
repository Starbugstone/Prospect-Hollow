import { beforeEach, afterEach, expect, it, vi } from 'vitest';
const { uploads, cleanupArchive, cleanupTown } = vi.hoisted(() => ({
  uploads: new Map(),
  cleanupArchive: vi.fn(),
  cleanupTown: vi.fn(),
}));
vi.mock('../src/services/recoveryStore', () => ({
  recoveryStore: {
    putUpload: vi.fn(async (value) => uploads.set(value.id, structuredClone(value))),
    getUpload: vi.fn(async (id) => uploads.get(id)),
    removeUpload: vi.fn(async (id) => uploads.delete(id)),
    clearOwner: cleanupArchive,
    clearTown: cleanupTown,
  },
}));
let cloud, configureSync, request, disconnect, townStorage;
beforeEach(async () => {
  vi.resetModules();
  uploads.clear();
  cleanupArchive.mockClear();
  cleanupTown.mockClear();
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
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal('navigator', {
    locks: { request: async (name, options, callback) => callback({ name }) },
  });
  ({ townStorage } = await import('../src/services/townStorage'));
  townStorage.save({
    schemaVersion: 2,
    town: { era: 'frontier', buildings: {}, coins: 5 },
    records: {},
    continuousRecords: {},
    powers: [],
  });
  ({ cloud, configureSync, request, disconnect } = await import('../src/services/cloudProfile'));
  configureSync({});
});
afterEach(() => vi.unstubAllGlobals());
it('keeps HTTP rejection status when hosting returns HTML instead of JSON', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  fetch.mockResolvedValue({
    ok: false,
    status: 413,
    json: async () => {
      throw new SyntaxError('HTML response');
    },
  });
  await expect(request('towns/test', {}, 'PUT')).rejects.toMatchObject({
    status: 413,
    message: expect.stringContaining('too large'),
  });
});
it('removes only an unused device copy and refuses the current or another tab’s town', async () => {
  const account = { id: 'account-a' },
    ownId = crypto.randomUUID(),
    otherId = crypto.randomUUID();
  const town = { name: 'Cached Town', revision: 1, profile: townStorage.active().profile };
  townStorage.account(account);
  townStorage.remember({ ...town, townId: ownId }, account.id);
  townStorage.remember({ ...town, townId: otherId }, account.id);
  townStorage.select(ownId, account.id);
  configureSync({});
  const { deleteCachedTown } = await import('../src/services/cloudProfile');
  await expect(deleteCachedTown(ownId)).rejects.toThrow('Open another town');
  expect(cleanupTown).not.toHaveBeenCalled();
  navigator.locks.request = async (name, options, callback) => callback(null);
  await expect(deleteCachedTown(otherId)).rejects.toThrow('another tab');
  expect(cleanupTown).not.toHaveBeenCalled();
  navigator.locks.request = async (name, options, callback) => callback({ name });
  await deleteCachedTown(otherId);
  expect(cleanupTown).toHaveBeenCalledWith(account.id, otherId);
  expect(townStorage.get(otherId, account.id)).toBeNull();
  expect(townStorage.get(ownId, account.id)).not.toBeNull();
  expect(fetch).not.toHaveBeenCalled();
});
it('never fetches API data for an anonymous player', async () => {
  await expect(request('account')).rejects.toThrow('Sign in');
  expect(fetch).not.toHaveBeenCalled();
});
it('keeps device progress and ends account transport when a session expires', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  fetch.mockResolvedValue({
    ok: false,
    status: 401,
    json: async () => ({ error: 'Please sign in again.' }),
  });
  await expect(request('account')).rejects.toMatchObject({ status: 401 });
  expect(cloud.account.id).toBe('account-a');
  expect(cloud.sessionExpired).toBe(true);
  expect(townStorage.active().profile.town.coins).toBe(5);
  await expect(request('account')).rejects.toThrow('Sign in');
  expect(fetch).toHaveBeenCalledTimes(1);
});
it('sends nothing once nobody waits for the answer', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  const { backgroundJson } = await import('../src/services/backgroundJson');
  let late = false;
  // The time runs out while a big save is written out.
  vi.spyOn(backgroundJson, 'stringify').mockImplementation(async (value) => {
    late = true;
    return JSON.stringify(value);
  });
  await expect(
    request('towns/test/wins', {}, 'PUT', false, null, () => late),
  ).rejects.toMatchObject({ name: 'TimeoutError' });
  expect(fetch).not.toHaveBeenCalled();
});
it('still reads the account for who joined a read that ended unsent', async () => {
  const account = { id: 'account-a' };
  townStorage.account(account);
  configureSync({});
  const { refreshAccount } = await import('../src/services/cloudProfile');
  fetch.mockResolvedValue({ ok: true, json: async () => ({ account, towns: [], csrf: 'test' }) });
  const timed = refreshAccount(() => true),
    joined = refreshAccount();
  await expect(timed).rejects.toMatchObject({ name: 'TimeoutError' });
  await joined;
  expect(cloud.csrf).toBe('test');
  expect(fetch).toHaveBeenCalledOnce();
});
it.each([
  ['the server failed', () => {}, 'Failed'],
  [
    'another account signed in',
    () => townStorage.account({ id: 'account-b' }, true),
    'The account changed',
  ],
])('reads the account once for who joined a read when %s', async (_, meanwhile, reason) => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  const { refreshAccount } = await import('../src/services/cloudProfile');
  let fail;
  fetch.mockReturnValue(new Promise((resolve) => (fail = resolve)));
  const reads = [refreshAccount(() => false), refreshAccount()].map((read) =>
    expect(read).rejects.toThrow(reason),
  );
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  meanwhile();
  fail({ ok: false, status: 503, json: async () => ({ error: 'Failed' }) });
  await Promise.all(reads);
  expect(fetch).toHaveBeenCalledOnce();
});
it('does not ask for the account any more once the town opened without it', async () => {
  vi.useFakeTimers();
  try {
    const id = '11111111-1111-4111-8111-111111111111';
    townStorage.account({ id: 'account-a' });
    townStorage.remember(
      { townId: id, name: 'Acre', revision: 1, updatedAt: 1, profile: { town: {} } },
      'account-a',
    );
    townStorage.select(id, 'account-a');
    townStorage.mutate(id, 'account-a', (r) => {
      r.meta.recovery = { id: 'older' };
    });
    configureSync({});
    // The page is busy with its first picture for longer than the town may wait.
    const idle = [];
    vi.stubGlobal('window', {});
    vi.stubGlobal('requestIdleCallback', (callback) => idle.push(callback));
    const { rescueWins } = await import('../src/services/cloudProfile');
    const rescued = rescueWins(4000);
    await vi.advanceTimersByTimeAsync(4001);
    await rescued;
    expect(idle).toHaveLength(1);
    idle[0]();
    await vi.advanceTimersByTimeAsync(5000);
    expect(fetch).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});
it('rejects an old session response after account switching', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  let complete;
  fetch.mockReturnValue(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  const pending = request('account');
  disconnect();
  townStorage.account({ id: 'account-b' });
  configureSync({});
  complete({ ok: true, json: async () => ({ csrf: 'stale-csrf', account: { id: 'account-a' } }) });
  await expect(pending).rejects.toThrow('account changed');
  expect(cloud.account.id).toBe('account-b');
  expect(cloud.csrf).toBe('');
});
it('leaves an account the session replaced without signing the other tabs out', async () => {
  // Another tab is signing in: the session is already the new account's, its record is not
  // written yet. A sign-out stored now would make that tab reject its own sign-in.
  townStorage.account({ id: 'account-a' }, true);
  configureSync({});
  const stored = townStorage.auth();
  fetch.mockResolvedValue({
    ok: true,
    json: async () => ({ csrf: 'csrf-b', account: { id: 'account-b' }, towns: [] }),
  });
  const { refreshAccount } = await import('../src/services/cloudProfile');
  await expect(refreshAccount()).rejects.toThrow('account changed');
  expect(cloud.account).toBeNull();
  expect(cloud.csrf).toBe('');
  expect(townStorage.auth()).toEqual(stored);
});
it('rejects a response for another town UUID, including conflict responses', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  for (const ok of [true, false]) {
    fetch.mockResolvedValue({
      ok,
      status: ok ? 200 : 409,
      json: async () => (ok ? { townId: 'wrong-town' } : { cloud: { townId: 'wrong-town' } }),
    });
    await expect(request('towns/expected-town')).rejects.toThrow('different town');
  }
});
it('rejects late responses after another tab signs into the same account again', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  let complete;
  fetch.mockReturnValue(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  const task = request('account');
  townStorage.account({ id: 'account-a' }, true);
  complete({ ok: true, json: async () => ({ csrf: 'old-session' }) });
  await expect(task).rejects.toThrow('account changed');
  expect(cloud.csrf).toBe('');
});
it('shares account refresh while local startup and background sync run together', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  const { refreshAccount } = await import('../src/services/cloudProfile');
  let complete;
  fetch.mockReturnValue(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  const first = refreshAccount(),
    second = refreshAccount();
  expect(first).toBe(second);
  // Transport can wait for an idle boundary; concurrent callers still share it.
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  complete({
    ok: true,
    json: async () => ({ account: { id: 'account-a' }, csrf: 'current', towns: [] }),
  });
  await Promise.all([first, second]);
  expect(cloud.csrf).toBe('current');
});

it('keeps an expired account town selected and allows the same account to reconnect', async () => {
  const account = { id: 'account-a' },
    townId = crypto.randomUUID();
  townStorage.account(account, true);
  townStorage.remember(
    { townId, name: 'My Town', revision: 1, profile: townStorage.active().profile },
    account.id,
  );
  townStorage.select(townId, account.id);
  configureSync({});
  const key = townStorage.selectedKey();
  fetch.mockResolvedValue({
    ok: false,
    status: 401,
    json: async () => ({ error: 'Please sign in again.' }),
  });
  await expect(request('account')).rejects.toMatchObject({ status: 401 });
  expect(townStorage.selectedKey()).toBe(key);
  expect(townStorage.auth().expired).toBe(true);
  townStorage.save({
    ...townStorage.active().profile,
    town: { ...townStorage.active().profile.town, coins: 8 },
  });
  expect(townStorage.active().profile.town.coins).toBe(8);
  townStorage.account(account, true);
  configureSync({});
  expect(cloud.sessionExpired).toBe(false);
  expect(townStorage.selectedKey()).toBe(key);
  expect(townStorage.active().meta.dirty).toBe(true);
});
it('words a lost connection the same in every browser, with French text', async () => {
  const { default: firstDownload } = await import('../src/i18n/fr.json');
  expect(firstDownload).toHaveProperty([
    'The server could not be reached. Check your connection and try again.',
  ]);
  for (const cause of [
    new TypeError('Failed to fetch'),
    new DOMException('', 'TimeoutError'),
    null,
  ]) {
    fetch.mockRejectedValueOnce(cause);
    const error = await request('villages/abc', undefined, 'GET', true).catch((e) => e);
    expect(error.message).toBe(
      'The server could not be reached. Check your connection and try again.',
    );
    expect(error.cause).toBe(cause);
    expect(error.status).toBeUndefined();
  }
});
it('keeps the message of a background worker that stopped', async () => {
  const { backgroundJson } = await import('../src/services/backgroundJson');
  const stopped = Object.assign(new Error('Cloud saving is temporarily unavailable.'), {
    workerStopped: true,
  });
  vi.spyOn(backgroundJson, 'run').mockRejectedValueOnce(stopped);
  await expect(request('villages/abc', undefined, 'GET', true)).rejects.toBe(stopped);
});
it('rejects an invalid attachment name before changing or staging the local town', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  const { attachLocal } = await import('../src/services/cloudProfile');
  const before = townStorage.active();
  await expect(attachLocal('')).rejects.toThrow('3–24');
  expect(townStorage.active()).toEqual(before);
  expect(fetch).not.toHaveBeenCalled();
});
it('allows a new attachment name after a definitive rejection without renaming the local copy early', async () => {
  const account = { id: 'account-a' };
  townStorage.account(account);
  configureSync({});
  const { attachLocal } = await import('../src/services/cloudProfile');
  let remote,
    posted = [];
  fetch.mockImplementation(async (url, options) => {
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      posted.push(body);
      if (body.name === 'Taken Name')
        return {
          ok: false,
          status: 409,
          json: async () => ({ error: 'Name taken', code: 'name_taken' }),
        };
      remote = { ...body, revision: 1, updatedAt: 10 };
    }
    return {
      ok: true,
      json: async () =>
        url.endsWith('/account') ? { account, towns: [remote], csrf: 'test' } : remote,
    };
  });
  const oldName = townStorage.active().meta.name;
  await expect(attachLocal('Taken Name')).rejects.toThrow('Name taken');
  expect(townStorage.active().meta.attachment).toBeNull();
  expect(townStorage.active().meta.name).toBe(oldName);
  await attachLocal('New Name');
  expect(posted.map((body) => body.name)).toEqual(['Taken Name', 'New Name']);
  expect(posted[0].townId).toBe(posted[1].townId);
  expect(townStorage.active().meta.name).toBe('New Name');
});
it('repeats an uncertain attachment for its own account only', async () => {
  const { attachLocal } = await import('../src/services/cloudProfile');
  const posted = [];
  fetch.mockImplementation(async (_url, options) => {
    if (options.method === 'POST') posted.push(JSON.parse(options.body));
    throw new Error('Offline');
  });
  const attach = async (account, name) => {
    townStorage.account({ id: account });
    configureSync({});
    await expect(attachLocal(name)).rejects.toThrow();
    return posted.at(-1);
  };
  const first = await attach('account-a', 'Acre Hollow');
  expect(await attach('account-a', 'Second Name')).toEqual(first);
  const second = await attach('account-b', 'Brook River');
  expect(second.name).toBe('Brook River');
  expect(second.uploadId).not.toBe(first.uploadId);
});
it('never repeats an attachment that names no account', async () => {
  const { attachLocal } = await import('../src/services/cloudProfile');
  townStorage.account({ id: 'account-b' });
  configureSync({});
  const { profile, meta } = townStorage.active();
  const first = { townId: meta.id, name: 'Acre Hollow', uploadId: crypto.randomUUID(), profile };
  townStorage.attachment(first, meta.sequence);
  fetch.mockRejectedValue(new Error('Offline'));
  await expect(attachLocal('Brook River')).rejects.toThrow();
  const posted = JSON.parse(fetch.mock.calls[0][1].body);
  expect(posted.name).toBe('Brook River');
  expect(posted.uploadId).not.toBe(first.uploadId);
  expect(townStorage.active().meta.attachment.owner).toBe('account-b');
});
it('attaches a town only once its progress is stored', async () => {
  const { attachLocal } = await import('../src/services/cloudProfile');
  townStorage.account({ id: 'account-a' });
  let stored = false,
    full = true;
  // The game's last save failed; saving again works once the device has room.
  configureSync({ canApply: () => stored, retrySave: () => (stored = !full) });
  fetch.mockRejectedValue(new Error('Offline'));
  await expect(attachLocal('Acre Hollow')).rejects.toThrow('Your progress is not saving.');
  expect(fetch).not.toHaveBeenCalled();
  expect(townStorage.active().meta.attachment).toBeFalsy();
  full = false;
  await expect(attachLocal('Acre Hollow')).rejects.toThrow('could not be reached');
  expect(fetch).toHaveBeenCalledOnce();
});
it('finishes an attachment whose progress could not be stored during the request', async () => {
  const { attachLocal } = await import('../src/services/cloudProfile');
  const account = { id: 'account-a' },
    posted = [];
  townStorage.account(account);
  let stored = true;
  configureSync({ canApply: () => stored });
  const { id } = townStorage.active().meta;
  fetch.mockImplementation(async (url, options) => {
    if (options.method === 'POST') {
      posted.push(JSON.parse(options.body));
      // The device fills up while the server answers the first request.
      stored = posted.length > 1;
    }
    const remote = { ...posted[0], revision: 1, updatedAt: 10 };
    return {
      ok: true,
      json: async () =>
        url.endsWith('/account') ? { account, towns: [remote], csrf: 'test' } : remote,
    };
  });
  await expect(attachLocal('Acre Hollow')).rejects.toThrow('Your progress is not saving.');
  expect(townStorage.active().meta).toMatchObject({ id, attachment: { owner: 'account-a' } });
  stored = true;
  cloud.towns = [{ townId: id }];
  await attachLocal('Another Name');
  expect(posted[1]).toEqual(posted[0]);
  expect(townStorage.active().meta).toMatchObject({ id, owner: 'account-a', attachment: null });
});
it('never saves over another town that was opened while an attachment waited', async () => {
  const { townCoordinator } = await import('../src/services/townCoordinator');
  const { attachLocal } = await import('../src/services/cloudProfile');
  townStorage.account({ id: 'account-a' });
  const retrySave = vi.fn();
  configureSync({ canApply: () => true, retrySave });
  const { profile, meta } = townStorage.active();
  // The account's own copy of this town, with the same ID.
  townStorage.remember({ townId: meta.id, name: 'Acre Hollow', revision: 2, profile }, 'account-a');
  let release;
  const holding = townCoordinator.run(
    townStorage.selectedKey(),
    () => new Promise((resolve) => (release = resolve)),
  );
  const refused = expect(attachLocal('Acre Hollow')).rejects.toThrow('The selected town changed.');
  await vi.waitFor(() => expect(release).toBeDefined());
  townStorage.select(meta.id, 'account-a');
  release();
  await holding;
  await refused;
  expect(retrySave).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});
it('copies a town only once its progress is stored', async () => {
  const { copySelectedTown } = await import('../src/services/cloudProfile');
  townStorage.account({ id: 'account-a' });
  let stored = false;
  configureSync({ canApply: () => stored });
  fetch.mockRejectedValue(new Error('Offline'));
  await expect(copySelectedTown('Acre Copy')).rejects.toThrow('Your progress is not saving.');
  expect(fetch).not.toHaveBeenCalled();
  expect(townStorage.state().creation).toBeNull();
  stored = true;
  await expect(copySelectedTown('Acre Copy')).rejects.toThrow('could not be reached');
  expect(JSON.parse(fetch.mock.calls[0][1].body).profile.town.coins).toBe(5);
});
it('leaves a copied town only once its progress is stored, also after a lost reply', async () => {
  const { copySelectedTown } = await import('../src/services/cloudProfile');
  const account = { id: 'account-a' },
    posted = [];
  townStorage.account(account);
  let stored = true;
  configureSync({ canApply: () => stored });
  fetch.mockImplementation(async (url, options) => {
    if (options.method === 'POST') {
      posted.push(JSON.parse(options.body));
      if (posted.length === 1) throw new Error('Response lost');
    }
    const remote = { ...posted[0], revision: 1, updatedAt: 10 };
    return {
      ok: true,
      json: async () =>
        url.endsWith('/account') ? { account, towns: [remote], csrf: 'test' } : remote,
    };
  });
  await expect(copySelectedTown('Acre Copy')).rejects.toThrow('could not be reached');
  stored = false;
  await expect(copySelectedTown('Acre Copy')).rejects.toThrow('Your progress is not saving.');
  // The copy exists, so the next new town must not be answered with it.
  expect(posted[1]).toEqual(posted[0]);
  expect(townStorage.records(account.id)).toHaveLength(1);
  expect(townStorage.state().creation).toBeNull();
});
it('keeps both creations when another account signs in just before one is finished', async () => {
  const { createAccountTown } = await import('../src/services/cloudProfile');
  const account = { id: 'account-a' };
  townStorage.account(account);
  configureSync({});
  let remote;
  fetch.mockImplementation(async (url, options) => {
    if (options.method === 'POST') {
      remote = { ...JSON.parse(options.body), revision: 1, updatedAt: 10 };
      return { ok: true, json: async () => remote };
    }
    return { ok: true, json: async () => ({ account, towns: [remote], csrf: 'test' }) };
  });
  // Another tab signs in to an account with an unfinished creation of its own, right after
  // this one refreshed its account.
  const store = townStorage.account.bind(townStorage);
  vi.spyOn(townStorage, 'account').mockImplementationOnce((refreshed) => {
    store(refreshed);
    store({ id: 'account-b' }, true);
    townStorage.creation({ owner: 'account-b', body: { townId: 'b' } });
  });
  await expect(createAccountTown('First Town', townStorage.active().profile)).rejects.toThrow(
    'The account changed.',
  );
  expect(townStorage.state().creation.owner).toBe('account-b');
  townStorage.account(account, true);
  expect(townStorage.state().creation.body.townId).toBe(remote.townId);
});
it('keeps an attachment another account has not finished when this one is refused', async () => {
  const { attachLocal } = await import('../src/services/cloudProfile');
  townStorage.account({ id: 'account-a' });
  configureSync({ canApply: () => true });
  fetch.mockRejectedValue(new Error('Offline'));
  await expect(attachLocal('Acre Hollow')).rejects.toThrow('could not be reached');
  const { attachment } = townStorage.active().meta;
  expect(attachment.owner).toBe('account-a');
  townStorage.account({ id: 'account-b' }, true);
  configureSync({ canApply: () => true });
  // Refused only after the reply to this account's own first request was lost.
  await expect(attachLocal('Other Name')).rejects.toThrow('could not be reached');
  expect(townStorage.active().meta.attachment.owner).toBe('account-b');
  fetch.mockResolvedValue({
    ok: false,
    status: 409,
    json: async () => ({ error: 'That town is taken.', code: 'town_exists' }),
  });
  await expect(attachLocal('Other Name')).rejects.toThrow('That town is taken.');
  expect(townStorage.active().meta.attachment).toEqual(attachment);
});
it('never writes an unfinished attachment onto a town that replaced the local one', async () => {
  const { attachLocal } = await import('../src/services/cloudProfile');
  townStorage.account({ id: 'account-a' });
  configureSync({ canApply: () => true });
  fetch.mockRejectedValueOnce(new Error('Offline'));
  await expect(attachLocal('Acre Hollow')).rejects.toThrow('could not be reached');
  townStorage.account({ id: 'account-b' }, true);
  configureSync({ canApply: () => true });
  fetch.mockImplementationOnce(async () => {
    townStorage.reset({ ...townStorage.active().profile });
    return {
      ok: false,
      status: 409,
      json: async () => ({ error: 'That town is taken.', code: 'town_exists' }),
    };
  });
  await expect(attachLocal('Other Name')).rejects.toThrow('That town is taken.');
  expect(townStorage.active().meta.attachment).toBeFalsy();
});
it.each(['refused', 'accepted'])(
  'leaves a backup imported while its attachment was %s alone',
  async (outcome) => {
    const { attachLocal } = await import('../src/services/cloudProfile');
    townStorage.account({ id: 'account-a' });
    configureSync({ canApply: () => true });
    fetch.mockRejectedValueOnce(new Error('Offline'));
    await expect(attachLocal('Acre Hollow')).rejects.toThrow('could not be reached');
    townStorage.account({ id: 'account-b' }, true);
    configureSync({ canApply: () => true });
    const { profile, meta } = townStorage.active();
    const towns = [{ townId: meta.id, name: 'Other Name', revision: 1 }];
    fetch.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ account: { id: 'account-b' }, towns, csrf: 'test' }),
    }));
    fetch.mockImplementationOnce(async (_url, options) => {
      // A backup of this same town, with later progress.
      const backup = structuredClone(profile);
      backup.town.coins = 10;
      townStorage.import(backup, { id: meta.id, name: 'Acre Hollow' });
      return outcome === 'refused'
        ? {
            ok: false,
            status: 409,
            json: async () => ({ error: 'That town is taken.', code: 'town_exists' }),
          }
        : { ok: true, json: async () => ({ ...JSON.parse(options.body), revision: 1 }) };
    });
    await expect(attachLocal('Other Name')).rejects.toThrow(
      outcome === 'refused' ? 'That town is taken.' : 'The selected town changed.',
    );
    expect(townStorage.active().meta).toMatchObject({ id: meta.id, owner: null });
    expect(townStorage.active().meta.attachment).toBeFalsy();
    expect(townStorage.active().profile.town.coins).toBe(10);
    // The account has the town either way, so its list shows it without a manual refresh.
    expect(cloud.towns).toEqual(towns);
  },
);
// Attaches the local town while a read of the account that started earlier is still under way.
async function attachDuringRead(accepted, stopped = () => {}) {
  const { townCoordinator } = await import('../src/services/townCoordinator');
  const { attachLocal, refreshAccount } = await import('../src/services/cloudProfile');
  const account = { id: 'account-a' };
  townStorage.account(account);
  configureSync({ canApply: () => true });
  let answer;
  const reply = (data) => ({ ok: true, json: async () => data });
  fetch.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const earlier = refreshAccount().catch(() => {});
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  let town;
  fetch.mockImplementation(async (url, options) => {
    // The server answers for the account that is signed in now, in any tab.
    if (options.method !== 'POST')
      return reply({ account: townStorage.auth().account, towns: [town], csrf: 'test' });
    town = { ...JSON.parse(options.body), revision: 1, updatedAt: 10 };
    accepted();
    return reply(town);
  });
  const key = townStorage.selectedKey();
  const attaching = attachLocal('Acre Hollow');
  attaching.catch(() => {});
  await vi.waitFor(() => expect(town).toBeDefined());
  // Once the attachment has let go of the town, the earlier read lands with its old list.
  await townCoordinator.run(key, stopped);
  answer(reply({ account, towns: [], csrf: 'test' }));
  await earlier;
  await attaching.catch(() => {});
  return { attaching, town };
}
const importSameTown = () => {
  const { profile, meta } = townStorage.active();
  townStorage.import(structuredClone(profile), { id: meta.id, name: 'Acre Hollow' });
};
it.each([
  ['finished', () => {}],
  ['stopped by an import', importSameTown],
])(
  'lists a town whose attachment was %s while an older read was under way',
  async (_, accepted) => {
    const { attaching, town } = await attachDuringRead(accepted);
    if (accepted === importSameTown)
      await expect(attaching).rejects.toThrow('The selected town changed.');
    else await attaching;
    expect(cloud.towns).toEqual([town]);
  },
);
it('does not read the account again when another one signed in during the older read', async () => {
  const { attaching } = await attachDuringRead(importSameTown, () =>
    townStorage.account({ id: 'account-b' }, true),
  );
  await expect(attaching).rejects.toThrow('The selected town changed.');
  expect(fetch).toHaveBeenCalledTimes(2);
});
it.each(
  ['creation', 'deletion', 'refused deletion'].flatMap((change) => [
    [change, 'an older read'],
    // As before a town opens (rescueWins).
    [change, 'an older read with a time limit', () => false],
  ]),
)('shows the town list as it is after a %s while %s was under way', async (change, _, late) => {
  const { createAccountTown, deleteAccountTown, refreshAccount } =
    await import('../src/services/cloudProfile');
  const account = { id: 'account-a' };
  townStorage.account(account);
  configureSync({});
  const reply = (data, status = 200) => ({
    ok: status === 200,
    status,
    json: async () => data,
  });
  let answer,
    towns = [{ townId: 'old', name: 'Old Town', revision: 1 }];
  const before = towns;
  fetch.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const earlier = refreshAccount(late);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  fetch.mockImplementation(async (_url, { method, body }) => {
    if (method === 'GET') return reply({ account, towns });
    if (method === 'POST') {
      const town = { ...JSON.parse(body), revision: 1, updatedAt: 10 };
      towns = [...before, town];
      return reply(town);
    }
    // A refused deletion met a newer save from another device.
    towns = change === 'deletion' ? [] : [{ ...before[0], revision: 2 }];
    return change === 'deletion' ? reply({ ok: true }) : reply({ error: 'It changed.' }, 409);
  });
  const task =
    change === 'creation'
      ? createAccountTown('New Town', townStorage.active().profile)
      : deleteAccountTown(before[0], 'Old Town');
  const settled = task.catch(() => {});
  await vi.waitFor(() => {
    expect(towns).not.toBe(before);
    if (change === 'creation') expect(townStorage.records(account.id)).toHaveLength(1);
  });
  // The reply has been handled by the next task; only the older read is left to wait for.
  await new Promise((resolve) => setTimeout(resolve));
  answer(reply({ account, towns: before }));
  await earlier;
  await settled;
  expect(cloud.towns).toEqual(towns);
});
// Another tab signs in to account B and opens its town; this one has not heard of it.
function otherTabSignsIn() {
  const town = {
    townId: crypto.randomUUID(),
    name: 'Second Hollow',
    revision: 1,
    profile: townStorage.active().profile,
  };
  townStorage.account({ id: 'account-b' }, true);
  townStorage.remember(town, 'account-b');
  townStorage.select(town.townId, 'account-b');
  return () => {
    expect(townStorage.auth().account?.id).toBe('account-b');
    expect(townStorage.active().meta).toMatchObject({ id: town.townId, owner: 'account-b' });
  };
}
it('keeps another account signed in that arrived while an attached town was listed', async () => {
  let stillSignedIn;
  const { attaching } = await attachDuringRead(
    () => {},
    () => (stillSignedIn = otherTabSignsIn()),
  );
  await expect(attaching).rejects.toThrow('The account changed.');
  stillSignedIn();
});
it.each([
  ['accepted', 200],
  ['refused', 409],
])('keeps another account signed in that arrived after a deletion was %s', async (_, status) => {
  const { deleteAccountTown, refreshAccount } = await import('../src/services/cloudProfile');
  const account = { id: 'account-a' },
    townId = crypto.randomUUID();
  townStorage.account(account);
  configureSync({});
  let answer, deleted;
  fetch.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
  const earlier = refreshAccount().catch(() => {});
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
  const reply = (data) => ({ ok: true, json: async () => data });
  fetch.mockImplementation(async (_url, options) => {
    if (options.method !== 'DELETE')
      return reply({ account: townStorage.auth().account, towns: [] });
    return {
      ok: status === 200,
      status,
      json: async () => {
        // Once this answer has been handled, the older read is all that is left to wait for.
        setTimeout(() => (deleted = true));
        return { error: 'This town changed.' };
      },
    };
  });
  const deleting = deleteAccountTown({ townId, name: 'Old Town', revision: 1 }, 'Old Town');
  deleting.catch(() => {});
  await vi.waitFor(() => expect(deleted).toBe(true));
  const stillSignedIn = otherTabSignsIn();
  answer(reply({ account, towns: [], csrf: 'test' }));
  await earlier;
  await expect(deleting).rejects.toThrow(
    status === 200 ? 'The account changed.' : 'This town changed.',
  );
  stillSignedIn();
});
it('refreshes the account from an outdated tab only while it is still the same one', async () => {
  const { refreshAccount } = await import('../src/services/cloudProfile');
  const account = { id: 'account-a' };
  townStorage.account(account);
  configureSync({});
  fetch.mockImplementation(async () => ({
    ok: true,
    json: async () => ({ account: townStorage.auth().account, towns: [{ townId: 'one' }] }),
  }));
  // Another tab renewed the session of this account.
  townStorage.account(account, true);
  await refreshAccount();
  expect(cloud.towns).toHaveLength(1);
  const stillSignedIn = otherTabSignsIn();
  fetch.mockClear();
  await expect(refreshAccount()).rejects.toThrow('The account changed.');
  expect(fetch).not.toHaveBeenCalled();
  stillSignedIn();
});
it('keeps the reason an attachment stopped when the town list cannot be refreshed', async () => {
  const { attachLocal } = await import('../src/services/cloudProfile');
  townStorage.account({ id: 'account-a' });
  configureSync({ canApply: () => true });
  fetch.mockImplementationOnce(async (_url, options) => {
    importSameTown();
    return { ok: true, json: async () => ({ ...JSON.parse(options.body), revision: 1 }) };
  });
  fetch.mockRejectedValue(new Error('Offline'));
  await expect(attachLocal('Acre Hollow')).rejects.toThrow('The selected town changed.');
  expect(fetch).toHaveBeenCalledTimes(2);
});
it('never replaces another account’s creation from a tab that missed its sign-in', async () => {
  const { createAccountTown } = await import('../src/services/cloudProfile');
  townStorage.account({ id: 'account-a' });
  configureSync({});
  const { profile } = townStorage.active();
  // Another tab signs in to account B, which has an unfinished creation.
  townStorage.account({ id: 'account-b' }, true);
  townStorage.creation({ owner: 'account-b', body: { townId: 'b' } });
  fetch.mockRejectedValue(new Error('Offline'));
  await expect(createAccountTown('First Town', profile)).rejects.toThrow('The account changed.');
  expect(townStorage.state().creation.body.townId).toBe('b');
  expect(fetch).not.toHaveBeenCalled();
});
it.each(['attachment', 'creation'])(
  'drops an %s that waited while another account signed in',
  async (kind) => {
    const { townCoordinator } = await import('../src/services/townCoordinator');
    const { attachLocal, createAccountTown } = await import('../src/services/cloudProfile');
    const signIn = (id) => {
      townStorage.account({ id }, true);
      configureSync({});
    };
    signIn('account-a');
    let release;
    const key = kind === 'attachment' ? townStorage.selectedKey() : 'account-creation:account-a';
    const holding = townCoordinator.run(key, () => new Promise((resolve) => (release = resolve)));
    const task =
      kind === 'attachment'
        ? attachLocal('Private Name')
        : createAccountTown('Private Name', townStorage.active().profile);
    const dropped = expect(task).rejects.toThrow('The account changed. Sign in again.');
    signIn('account-b');
    await vi.waitFor(() => expect(release).toBeDefined());
    release();
    await holding;
    await dropped;
    expect(fetch).not.toHaveBeenCalled();
    expect(townStorage.active().meta.attachment).toBeUndefined();
    expect(townStorage.state().creation).toBeNull();
  },
);
it('recovers a lost creation response under its original UUID even if the requested name changes', async () => {
  const account = { id: 'account-a' };
  townStorage.account(account);
  configureSync({});
  const { createAccountTown } = await import('../src/services/cloudProfile');
  const posted = [];
  let remote;
  fetch.mockImplementation(async (url, options) => {
    if (options.method === 'POST') {
      const body = JSON.parse(options.body);
      posted.push(body);
      if (!remote) {
        remote = { ...body, revision: 1, updatedAt: 10 };
        throw new Error('Response lost');
      }
    }
    return {
      ok: true,
      json: async () =>
        url.endsWith('/account') ? { account, towns: [remote], csrf: 'test' } : remote,
    };
  });
  await expect(createAccountTown('First Town', townStorage.active().profile)).rejects.toThrow(
    'could not be reached',
  );
  const result = await createAccountTown('Second Town', townStorage.active().profile);
  expect(posted).toHaveLength(2);
  expect(posted[1]).toEqual(posted[0]);
  expect(result.name).toBe('First Town');
  expect(townStorage.records(account.id)).toHaveLength(1);
  expect(townStorage.state().creation).toBeNull();
});
it('creates a fresh UUID when recovering a missing cloud town and keeps the original cache', async () => {
  const account = { id: 'account-a' },
    oldId = crypto.randomUUID();
  townStorage.account(account);
  townStorage.remember(
    { townId: oldId, name: 'Missing Town', revision: 2, profile: townStorage.active().profile },
    account.id,
  );
  townStorage.select(oldId, account.id);
  townStorage.mutate(oldId, account.id, (r) => {
    r.meta.missing = true;
  });
  configureSync({});
  const { createAccountTown } = await import('../src/services/cloudProfile');
  let remote;
  fetch.mockImplementation(async (url, options) => {
    if (options.method === 'POST') remote = { ...JSON.parse(options.body), revision: 1 };
    return {
      ok: true,
      json: async () =>
        url.endsWith('/account') ? { account, towns: [remote], csrf: 'test' } : remote,
    };
  });
  const copy = await createAccountTown('Recovered Town', townStorage.active().profile);
  expect(copy.townId).not.toBe(oldId);
  expect(copy.profile.town.coins).toBe(5);
  expect(townStorage.get(oldId, account.id).meta.missing).toBe(true);
});

it('deleting an account clears only its local caches and archive after server confirmation', async () => {
  const account = { id: 'account-a' },
    ownId = crypto.randomUUID(),
    otherId = crypto.randomUUID();
  const town = { name: 'Cached Town', revision: 1, profile: townStorage.active().profile };
  townStorage.account(account);
  townStorage.remember({ ...town, townId: ownId }, account.id);
  townStorage.remember({ ...town, townId: otherId }, 'different-account');
  townStorage.select(ownId, account.id);
  configureSync({});
  fetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });
  const { deleteAccount } = await import('../src/services/cloudProfile');
  await deleteAccount('account-a', 'DELETE MY ACCOUNT');
  expect(JSON.parse(fetch.mock.calls[0][1].body).confirmation).toBe('DELETE MY ACCOUNT');
  expect(cloud.account).toBeNull();
  expect(townStorage.records(account.id)).toHaveLength(0);
  expect(townStorage.records('different-account')).toHaveLength(1);
  expect(townStorage.active().meta.owner).toBeNull();
  expect(cleanupArchive).toHaveBeenCalledWith(account.id);
});
it('a rejected account deletion does not remove cached progress', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  const before = townStorage.active();
  fetch.mockResolvedValue({ ok: false, status: 403, json: async () => ({ error: 'Rejected' }) });
  const { deleteAccount } = await import('../src/services/cloudProfile');
  await expect(deleteAccount('account-a', 'incorrect confirmation')).rejects.toThrow('Rejected');
  expect(townStorage.active()).toEqual(before);
  expect(cleanupArchive).not.toHaveBeenCalled();
});
it('deletes any cloud town at the revision the player reviewed and keeps its device copy', async () => {
  const account = { id: 'account-a' },
    ownId = crypto.randomUUID(),
    otherId = crypto.randomUUID();
  const town = { name: 'Cached Town', revision: 3, profile: townStorage.active().profile };
  townStorage.account(account);
  townStorage.remember({ ...town, townId: ownId }, account.id);
  townStorage.remember({ ...town, townId: otherId }, account.id);
  townStorage.select(ownId, account.id);
  configureSync({});
  const { deleteAccountTown } = await import('../src/services/cloudProfile');
  let rejectDelete = false;
  fetch.mockImplementation(async (url, options) => ({
    ok: !(rejectDelete && options.method === 'DELETE'),
    status: rejectDelete && options.method === 'DELETE' ? 409 : 200,
    json: async () =>
      url.endsWith('/account')
        ? { account, towns: [] }
        : rejectDelete
          ? { error: 'This town changed. Review it again before deleting.' }
          : { ok: true },
  }));
  const deletes = () =>
    fetch.mock.calls
      .filter(([, options]) => options.method === 'DELETE')
      .map(([url, options]) => [url.split('/').pop(), JSON.parse(options.body)]);

  // A town that is not being played deletes at the revision its card shows.
  await deleteAccountTown({ townId: otherId, name: 'Cached Town', revision: 7 }, 'Cached Town');
  expect(deletes()).toEqual([[otherId, { baseRevision: 7, confirmation: 'Cached Town' }]]);
  expect(townStorage.get(otherId, account.id).meta.missing).toBe(true);
  expect(fetch.mock.calls.at(-1)[0]).toMatch(/\/account$/);

  // A changed town is refused, refreshes its card and stays backed up.
  rejectDelete = true;
  fetch.mockClear();
  await expect(
    deleteAccountTown({ townId: ownId, name: 'Cached Town', revision: 9 }, 'Cached Town'),
  ).rejects.toMatchObject({ status: 409 });
  // The town being played deletes at its own base revision, not the listing's.
  expect(deletes()).toEqual([[ownId, { baseRevision: 3, confirmation: 'Cached Town' }]]);
  expect(townStorage.get(ownId, account.id).meta.missing).toBeFalsy();
  expect(fetch.mock.calls.at(-1)[0]).toMatch(/\/account$/);
});
it('resolves the API URL on the page before handing it to the background transport', async () => {
  vi.stubGlobal('location', { href: 'https://game.example/play' });
  fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
  await request('account/profile', undefined, 'GET', true);
  expect(fetch.mock.calls[0][0]).toBe('https://game.example/api/v1/account/profile');
});
it('sends public reads when local storage is denied and keeps the account fence for writes', async () => {
  townStorage.account({ id: 'account-a' });
  configureSync({});
  const denied = () => {
    throw new DOMException('Local storage denied', 'SecurityError');
  };
  localStorage.getItem = denied;
  fetch.mockResolvedValue({ ok: true, status: 200, json: async () => ({ villageId: 'scene' }) });
  const { publicVillage, latestVillage, tapSaloon } = await import('../src/services/cloudProfile');
  await expect(publicVillage('scene')).resolves.toMatchObject({ villageId: 'scene' });
  await expect(latestVillage('scene')).resolves.toMatchObject({ villageId: 'scene' });
  expect(fetch).toHaveBeenCalledTimes(2);
  await expect(tapSaloon('scene')).rejects.toThrow('Local storage denied');
  await expect(request('account')).rejects.toThrow('Local storage denied');
  // The visitor profile answers for the signed-in account (its towns and CSRF token), so it
  // keeps the fence too, and the visit page never starts presence it cannot keep.
  const { loadVisitorProfile } = await import('../src/services/visitorApi');
  await expect(loadVisitorProfile()).rejects.toThrow('Local storage denied');
  expect(fetch).toHaveBeenCalledTimes(2);
});

// Another tab signed in: the browser's cookie is account B's, while this tab and the stored
// account are still A's. The server refuses a request that names A, and otherwise acts as B.
async function openAs(other) {
  const id = crypto.randomUUID(),
    account = { id: 'account-a' },
    sent = [];
  townStorage.account(account, true);
  const profile = townStorage.active().profile;
  townStorage.remember({ townId: id, name: 'A Town', revision: 1, profile }, account.id);
  configureSync({});
  cloud.csrf = 'csrf-a';
  const server = { session: 'account-a', towns: [] };
  fetch.mockImplementation(async (url, { method, headers, body }) => {
    const reply = (data, status = 200) => ({ ok: status < 300, status, json: async () => data });
    const path = url.split('/api/v1/')[1],
      named = headers['X-Account-Id'];
    if (named && named !== server.session)
      return reply({ error: 'The account changed.', code: 'account_changed' }, 409);
    sent.push(`${method} ${path} on ${server.session}`);
    const csrf = `csrf-${server.session.at(-1)}`;
    if (path === 'account')
      return reply({ account: { id: server.session }, towns: server.towns, csrf });
    if (path === 'account/profile') return reply({ profile: {}, towns: [], csrf });
    if (path === `towns/${id}` && server.session !== 'account-a')
      return reply({ error: 'Town not found.' }, 404);
    return reply({ ...JSON.parse(body ?? '{}'), townId: id, revision: 2, entries: [] });
  });
  if (other) server.session = other;
  return { id, account, profile, sent, server };
}
const progress = (coins) =>
  townStorage.save({
    ...townStorage.active().profile,
    town: { ...townStorage.active().profile.town, coins },
  });

it('keeps a town and its waiting upload when the session is another account’s', async () => {
  const { id, account, sent, server } = await openAs('account-b');
  const { syncNow } = await import('../src/services/cloudProfile');
  townStorage.select(id, account.id);
  progress(8);
  // Its upload was already on the way once.
  const pending = {
    sequence: townStorage.activeMeta().sequence,
    body: { baseRevision: 1, profile: townStorage.active().profile, uploadId: 'waiting' },
  };
  for (const waiting of [null, pending]) {
    configureSync({});
    cloud.csrf = 'csrf-a';
    townStorage.mutate(id, account.id, (r) => {
      r.meta.pending = waiting;
    });
    await syncNow();
    const { meta, profile } = townStorage.get(id, account.id);
    expect(meta.missing).toBeFalsy();
    expect(meta.conflict).toBeFalsy();
    expect(meta.dirty).toBe(true);
    expect(meta.pending).toEqual(waiting);
    expect(profile.town.coins).toBe(8);
    expect(cloud.account).toBeNull();
  }
  expect(sent).toEqual([]);
  // The first account signs in again: exactly that upload goes out.
  server.session = account.id;
  townStorage.account(account, true);
  configureSync({});
  cloud.csrf = 'csrf-a';
  expect(await syncNow({ pull: false })).toBe(true);
  expect(sent).toEqual([`PUT towns/${id} on ${account.id}`]);
  expect(JSON.parse(fetch.mock.lastCall[1].body)).toEqual(pending.body);
  expect(townStorage.get(id, account.id).meta).toMatchObject({ pending: null, dirty: false });
});

it.each(['attachLocal', 'createAccountTown'])(
  'puts no town of this account on another one: %s',
  async (action) => {
    const { profile, sent, server } = await openAs();
    const service = await import('../src/services/cloudProfile');
    server.session = 'account-b';
    // Even with the other account's token in this tab.
    cloud.csrf = 'csrf-b';
    await expect(service[action]('My Town', profile)).rejects.toMatchObject({ status: 409 });
    expect(sent).toEqual([]);
    // Nothing is lost: the same request goes out again under the right account.
    if (action === 'createAccountTown')
      expect(townStorage.state().creation.body.name).toBe('My Town');
    else expect(townStorage.active().meta.attachment.body.name).toBe('My Town');
  },
);

it('neither shows nor changes the favourites and visits of another account', async () => {
  const { sent } = await openAs('account-b');
  const { favouriteVillages, setFavourite, drawVillages } =
    await import('../src/services/townDirectory');
  const { loadVisitorProfile } = await import('../src/services/visitorApi');
  for (const act of [
    favouriteVillages,
    () => setFavourite('town', false),
    () => drawVillages('page=1'),
    loadVisitorProfile,
  ]) {
    configureSync({});
    cloud.csrf = 'csrf-a';
    await expect(act()).rejects.toMatchObject({ status: 409 });
    expect(cloud.csrf).toBe('');
  }
  expect(sent).toEqual([]);
  // A share link has no account open and visits as whoever is signed in.
  expect(cloud.account).toBeNull();
  await loadVisitorProfile();
  expect(sent).toEqual(['GET account/profile on account-b']);
});

it('drops a reply that was on its way when another tab signed in', async () => {
  const { server } = await openAs();
  const { favouriteVillages } = await import('../src/services/townDirectory');
  const answer = fetch.getMockImplementation();
  fetch.mockImplementationOnce(async (...call) => {
    const reply = await answer(...call);
    server.session = 'account-b';
    townStorage.account({ id: 'account-b' }, true);
    return { ...reply, json: async () => ({ entries: [], csrf: 'csrf-b' }) };
  });
  await expect(favouriteVillages()).rejects.toThrow('The account changed');
  // Nor does this tab show or send anything more for the account it had.
  expect(cloud.csrf).toBe('');
  expect(cloud.account).toBeNull();
  fetch.mockClear();
  await expect(favouriteVillages()).rejects.toThrow('Sign in');
  expect(fetch).not.toHaveBeenCalled();
});

it('stays in its account when only the session of that account was renewed', async () => {
  const { account } = await openAs();
  const answer = fetch.getMockImplementation();
  fetch.mockImplementationOnce(async (...call) => {
    townStorage.account(account, true);
    return answer(...call);
  });
  await expect(request('account')).rejects.toThrow('The account changed');
  expect(cloud.account.id).toBe(account.id);
});

it('has not missed its own sign-out', async () => {
  await openAs();
  const { missedSession } = await import('../src/services/cloudProfile');
  disconnect();
  expect(missedSession()).toBe(false);
});

it.each(['ends', 'could not end'])(
  'leaves no session behind that the device cannot remember, or says why (%s)',
  async (outcome) => {
    await openAs();
    const { confirmLogin } = await import('../src/services/cloudProfile');
    fetch.mockImplementationOnce(async () => {
      localStorage.setItem = () => {
        throw new DOMException('Storage is full', 'QuotaExceededError');
      };
      const reply = { account: { id: 'account-b' }, csrf: 'csrf-b' };
      return { ok: true, status: 200, json: async () => reply };
    });
    if (outcome === 'could not end')
      fetch.mockImplementationOnce(async () => {
        throw new TypeError('Failed to fetch');
      });
    await expect(confirmLogin('token')).rejects.toThrow('could not keep you signed in');
    const [url, options] = fetch.mock.lastCall;
    expect(url).toMatch(/\/auth\/logout$/);
    // Only this session's token: a later sign-in of another tab refuses it.
    expect(options.headers['X-CSRF-Token']).toBe('csrf-b');
    expect(options.headers).not.toHaveProperty('X-Account-Id');
    expect(cloud.account).toBeNull();
  },
);

it('stays with a player who signed in while a session the device cannot keep was ended', async () => {
  await openAs();
  const { confirmLogin } = await import('../src/services/cloudProfile');
  const store = localStorage.setItem;
  fetch.mockImplementationOnce(async () => {
    localStorage.setItem = () => {
      throw new DOMException('Storage is full', 'QuotaExceededError');
    };
    const reply = { account: { id: 'account-b' }, csrf: 'csrf-b' };
    return { ok: true, status: 200, json: async () => reply };
  });
  fetch.mockImplementationOnce(async () => {
    localStorage.setItem = store;
    townStorage.account({ id: 'account-c' }, true);
    configureSync({});
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  });
  await expect(confirmLogin('token')).rejects.toThrow('could not keep you signed in');
  expect(cloud.account?.id).toBe('account-c');
});

it('tells other tabs of a sign-in that a full device could not keep', async () => {
  await openAs();
  const { confirmLogin, missedSession } = await import('../src/services/cloudProfile');
  const store = localStorage.setItem;
  townStorage.expireSession();
  configureSync({});
  const before = townStorage.auth();
  // A full device still takes what is no longer than the record it replaces.
  const fill = () => {
    localStorage.setItem = (key, value) => {
      if (value.length > (localStorage.getItem(key)?.length ?? 0))
        throw new DOMException('Storage is full', 'QuotaExceededError');
      store.call(localStorage, key, value);
    };
  };
  fill();
  fetch.mockImplementationOnce(async () => ({
    ok: true,
    status: 200,
    json: async () => ({ account: { id: 'x'.repeat(200) }, csrf: 'csrf-b' }),
  }));
  await expect(confirmLogin('token')).rejects.toThrow('could not keep you signed in');
  const { generation, ...kept } = townStorage.auth();
  expect(generation).not.toBe(before.generation);
  expect({ ...kept, generation: before.generation }).toEqual(before);
  // This tab stays out of the stored account, as before.
  expect(missedSession()).toBe(false);
  // An expired session fits as well.
  localStorage.setItem = store;
  townStorage.account(before.account, true);
  fill();
  townStorage.expireSession();
  expect(townStorage.auth().expired).toBe(true);
});

it.each(['a full device', 'a lost connection'])(
  'keeps nothing of the last account when another one signs in on %s',
  async (trouble) => {
    const { server } = await openAs();
    const { confirmLogin } = await import('../src/services/cloudProfile');
    // The first account's session had expired, with its towns still listed.
    townStorage.expireSession();
    configureSync({});
    cloud.towns = [{ townId: 'of-account-a' }];
    server.session = 'account-b';
    fetch.mockImplementationOnce(async () => {
      const reply = { account: { id: 'account-b' }, csrf: 'csrf-b' };
      if (trouble === 'a full device')
        localStorage.setItem = () => {
          throw new DOMException('Storage is full', 'QuotaExceededError');
        };
      else fetch.mockRejectedValue(new TypeError('Failed to fetch'));
      return { ok: true, status: 200, json: async () => reply };
    });
    const signIn = confirmLogin('token');
    if (trouble === 'a full device') {
      await expect(signIn).rejects.toThrow('This device could not keep you signed in.');
      // The sign-in form shows again; a page that stayed could not send anything.
      expect(cloud.account).toBeNull();
      expect(cloud.csrf).toBe('');
    } else {
      await expect(signIn).rejects.toThrow('could not be reached');
      expect(cloud.account.id).toBe('account-b');
    }
    expect(cloud.towns).toEqual([]);
  },
);

it('names the open account in a visit and in what the visitor finds', async () => {
  const { sent } = await openAs('account-b');
  const { tapHiddenFind } = await import('../src/services/cloudProfile');
  const { joinVillage } = await import('../src/services/visitorApi');
  for (const act of [
    () => joinVillage('shared', { townId: 'home' }, 'account-a'),
    () => tapHiddenFind('shared', 'helmet', 'home', 'account-a'),
  ]) {
    configureSync({});
    await expect(act()).rejects.toMatchObject({ status: 409 });
  }
  expect(sent).toEqual([]);
});

it('saves a town marked missing again once the account lists it', async () => {
  const { id, account, server } = await openAs();
  const { refreshAccount } = await import('../src/services/cloudProfile');
  const { townCoordinator } = await import('../src/services/townCoordinator');
  townStorage.select(id, account.id);
  await townCoordinator.acquire(townStorage.selectedKey());
  progress(8);
  const lose = () =>
    townStorage.mutate(id, account.id, (r) => {
      r.meta.missing = true;
    });
  lose();
  await refreshAccount();
  await new Promise((resolve) => setTimeout(resolve));
  // Deleted for good: the account does not list it.
  expect(townStorage.activeMeta().missing).toBe(true);
  server.towns = [{ townId: id }];
  await refreshAccount();
  await vi.waitFor(() => expect(townStorage.activeMeta().missing).toBe(false));
  expect(townStorage.activeMeta().dirty).toBe(true);
  // Lost while the account is being read, as by a deletion here: that read is older.
  const answer = fetch.getMockImplementation();
  fetch.mockImplementationOnce((...call) => {
    lose();
    return answer(...call);
  });
  await refreshAccount();
  await new Promise((resolve) => setTimeout(resolve));
  expect(townStorage.activeMeta().missing).toBe(true);
  await townCoordinator.release();
});
