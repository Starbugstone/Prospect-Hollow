import { normalizeTown } from '../src/game/town/TownRules';
import { createTown } from '../src/data/town';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SAVE_KEY, createTownStorage, progressKey } from '../src/services/townStorage';
import { checksCloudOnReturn, createSyncService } from '../src/services/syncService';
import { createHonours } from '../src/data/honours';
import { SAVE_SCHEMA_VERSION } from '../src/data/saveFormat';
import {
  GUEST_JOURNAL_LIMIT,
  appendIntegrityAction,
  createIntegrity,
} from '../src/services/saveIntegrity';

const memory = () => {
  const values = new Map();
  return {
    get length() {
      return values.size;
    },
    key: (index) => [...values.keys()][index] ?? null,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
};
const copy = (value) => structuredClone(value);
const owner = { id: 'integrity-owner' };
let storage, request, service, uploads, preserved, remote;

function advance() {
  const next = storage.active().profile;
  next.town.coins++;
  next.integrity = appendIntegrityAction(next.integrity, 'vip-spend', {
    key: crypto.randomUUID(),
    building: 'saloon',
    at: Date.now(),
  });
  storage.save(next);
}

function accepted(body) {
  const sequence =
    body.profile.integrity.actions.at(-1)?.sequence ?? body.profile.integrity.baseSequence;
  const integrity = { ...body.profile.integrity, baseSequence: sequence, actions: [] };
  return {
    ...remote,
    revision: remote.revision + 1,
    profile: { ...body.profile, integrity },
    integrity: { version: 1, epoch: integrity.epoch, ackSequence: sequence, status: 'tracked' },
  };
}

beforeEach(() => {
  const local = memory();
  const session = memory();
  storage = createTownStorage({ storage: () => local, session: () => session, changed: () => {} });
  storage.save({
    schemaVersion: 2,
    records: {},
    continuousRecords: {},
    powers: [],
    town: { era: 'frontier', buildings: {}, coins: 10 },
    integrity: createIntegrity(),
  });
  storage.account(owner);
  remote = {
    townId: storage.active().meta.id,
    name: 'Receipt Creek',
    revision: 1,
    updatedAt: 100,
    profile: storage.active().profile,
    isPublic: false,
    publicId: 'receipt-town',
  };
  storage.attach(remote, owner.id, storage.active().meta.sequence);
  uploads = new Map();
  preserved = new Map();
  request = vi.fn(async (_path, body) => {
    if (body) remote = accepted(body);
    return copy(remote);
  });
  service = createSyncService({
    storage,
    request,
    account: () => owner,
    recoveries: {
      put: async (value) => preserved.set(value.id, copy(value)),
      get: async (id) => copy(preserved.get(id)),
      list: async () =>
        [...preserved.values()]
          .sort((a, b) => b.createdAt - a.createdAt)
          .map(({ profile, ...descriptor }) => descriptor),
      putUpload: async (value) => uploads.set(value.id, copy(value)),
      getUpload: async (id) => copy(uploads.get(id)),
      removeUpload: async (id) => uploads.delete(id),
    },
  });
});

it('acknowledges only the uploaded prefix while later offline actions and earnings remain dirty', async () => {
  advance();
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    advance();
    return accepted(body);
  });
  await service.sync();
  const local = storage.active();
  expect(local.profile.town.coins).toBe(12);
  expect(local.profile.integrity.baseSequence).toBe(1);
  expect(local.profile.integrity.actions.map((action) => action.sequence)).toEqual([2]);
  expect(local.meta.dirty).toBe(true);
  expect(local.meta.baseRevision).toBe(2);
  expect(uploads.size).toBe(0);
});

it('retries the identical staged timestamp and actions after an acknowledgment is lost', async () => {
  advance();
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    throw new Error('connection interrupted');
  });
  await expect(service.sync()).rejects.toThrow('connection interrupted');
  const sent = copy(request.mock.calls.at(-1)[1]);
  advance();
  request.mockImplementation(async (_path, body) => accepted(body));
  await service.sync();
  expect(request.mock.calls.at(-1)[1]).toEqual(sent);
  expect(storage.active().profile.town.coins).toBe(12);
  expect(storage.active().profile.integrity.actions.map((action) => action.sequence)).toEqual([2]);
  expect(storage.active().meta.dirty).toBe(true);
});

it.each(['save_format_unsupported', 'save_rules_unsupported', 'save_integrity_unsupported'])(
  'prepares a fresh upload on retry after the server refuses %s',
  async (code) => {
    advance();
    request.mockImplementation(async (_path, body) => {
      if (!body) return copy(remote);
      throw Object.assign(new Error('Update the game.'), { status: 422, data: { code } });
    });
    await expect(service.sync()).rejects.toThrow('Update the game.');
    const local = storage.active();
    expect(local.meta.pending).toBeNull();
    expect(local.meta.uploadError.code).toBe(code);
    expect(local.profile.integrity.actions).toHaveLength(1);
    expect(uploads.size).toBe(0);
  },
);

it('keeps progress and queued actions after a validation error without repeatedly resending it', async () => {
  advance();
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    throw Object.assign(new Error('Your local save is kept.'), {
      status: 422,
      data: { code: 'save_integrity_mismatch' },
    });
  });
  await expect(service.sync()).rejects.toThrow('Your local save is kept.');
  const local = storage.active();
  expect(local.profile.town.coins).toBe(11);
  expect(local.profile.integrity.actions).toHaveLength(1);
  expect(local.meta.pending.rejected).toBe(true);
  expect(uploads.size).toBe(1);
  expect(local.meta.uploadError.code).toBe('save_integrity_mismatch');
  request.mockClear();
  await service.sync();
  expect(request.mock.calls.every(([, body]) => !body)).toBe(true);
  expect(storage.active().meta.uploadError.code).toBe('save_integrity_mismatch');
});

it('loads a support reset over a blocked upload without asking, keeping a backup', async () => {
  advance();
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    throw Object.assign(new Error('Your local save is kept.'), {
      status: 422,
      data: { code: 'save_integrity_mismatch' },
    });
  });
  await expect(service.sync()).rejects.toThrow('Your local save is kept.');
  remote = {
    ...remote,
    revision: 2,
    adminReset: true,
    profile: { ...copy(remote.profile), town: { ...remote.profile.town, coins: 500 } },
  };
  request.mockImplementation(async (_path, body) => {
    if (body) throw new Error('A blocked town must not upload.');
    return copy(remote);
  });
  await service.sync({ pull: false });
  expect(storage.active().profile.town.coins).toBe(11);
  await service.sync();
  const local = storage.active();
  expect(local.profile.town.coins).toBe(500);
  expect(local.meta.baseRevision).toBe(2);
  expect(local.meta.uploadError).toBeNull();
  expect(local.meta.desyncNotice).toBe('support');
  expect(uploads.size).toBe(0);
  expect([...preserved.values()].map((saved) => saved.profile.town.coins)).toEqual([11]);
});

// The server's correction of an upload: its own replayed values with a fresh receipt.
function corrected(body, coins) {
  const reply = accepted(body);
  reply.profile.town = { ...reply.profile.town, coins };
  reply.correction = { findings: [{ kind: 'value', field: 'town.coins', server: coins }] };
  // A journal gap resumes on the cloud's own history.
  reply.integrity = { ...reply.integrity, epoch: 'cloud-epoch' };
  reply.profile.integrity = { ...reply.profile.integrity, epoch: 'cloud-epoch' };
  return reply;
}

it('loads the server correction of an upload without asking, keeping a backup', async () => {
  advance();
  request.mockImplementation(async (_path, body) => {
    if (body) remote = corrected(body, 7);
    return copy(remote);
  });
  await service.sync();
  const local = storage.active();
  expect(local.profile.town.coins).toBe(7);
  expect(local.profile.integrity.epoch).toBe('cloud-epoch');
  expect(local.profile.integrity.actions).toEqual([]);
  expect(local.meta.baseRevision).toBe(2);
  expect(local.meta.desyncNotice).toBe('correction');
  expect(local.meta.pending).toBeNull();
  expect(local.meta.uploadError).toBeNull();
  expect(uploads.size).toBe(0);
  expect([...preserved.values()].map((saved) => [saved.reason, saved.profile.town.coins])).toEqual([
    ['correction', 11],
  ]);
  // The adopted save syncs normally afterwards.
  request.mockImplementation(async (_path, body) => {
    if (body) remote = accepted(body);
    return copy(remote);
  });
  advance();
  await service.sync();
  expect(storage.active().meta.baseRevision).toBe(3);
  expect(storage.active().profile.town.coins).toBe(8);
});

it('waits to load a correction until the game can apply it', async () => {
  let applicable = false;
  service = createSyncService({
    storage,
    request,
    account: () => owner,
    canApply: () => applicable,
    recoveries: {
      put: async (value) => preserved.set(value.id, copy(value)),
      putUpload: async (value) => uploads.set(value.id, copy(value)),
      getUpload: async (id) => copy(uploads.get(id)),
      removeUpload: async (id) => uploads.delete(id),
    },
  });
  advance();
  request.mockImplementation(async (_path, body) => {
    if (body) remote = corrected(body, 7);
    return copy(remote);
  });
  await service.sync();
  // A puzzle is running: the town keeps its progress and remembers the newer cloud save.
  expect(storage.active().profile.town.coins).toBe(11);
  expect(storage.active().meta.conflict.revision).toBe(2);
  applicable = true;
  await service.sync();
  const local = storage.active();
  expect(local.profile.town.coins).toBe(7);
  expect(local.meta.desyncNotice).toBe('correction');
  expect(local.meta.conflict).toBeNull();
});

it('never loads a correction without its backup when a puzzle ends mid-reply', async () => {
  // A puzzle is running when the backup would be taken and has ended when the reply
  // is applied: the correction waits for the next sync, which backs up first.
  let checks = 0;
  service = createSyncService({
    storage,
    request,
    account: () => owner,
    canApply: () => checks++ > 0,
    recoveries: {
      put: async (value) => preserved.set(value.id, copy(value)),
      putUpload: async (value) => uploads.set(value.id, copy(value)),
      getUpload: async (id) => copy(uploads.get(id)),
      removeUpload: async (id) => uploads.delete(id),
    },
  });
  advance();
  request.mockImplementation(async (_path, body) => {
    if (body) remote = corrected(body, 7);
    return copy(remote);
  });
  await service.sync();
  expect(storage.active().profile.town.coins).toBe(11);
  expect(preserved.size).toBe(0);
  await service.sync();
  const local = storage.active();
  expect(local.profile.town.coins).toBe(7);
  expect(local.meta.desyncNotice).toBe('correction');
  expect([...preserved.values()].map((saved) => saved.profile.town.coins)).toEqual([11]);
});

it.each(['conflict', 'replacement'])(
  'never replaces unsynced progress without a backup when a puzzle ends during a %s',
  async (kind) => {
    // Running when the backup would be taken, ended when the cloud copy would be stored.
    let running = false;
    const mine = () => {
      const now = running;
      running = false;
      return !now;
    };
    const applied = vi.fn();
    service = createSyncService({
      storage,
      request,
      account: () => owner,
      canApply: mine,
      applied,
      recoveries: {
        get: async (id) => copy(preserved.get(id)),
        put: async (value) => preserved.set(value.id, copy(value)),
        putUpload: async (value) => uploads.set(value.id, copy(value)),
        getUpload: async (id) => copy(uploads.get(id)),
        removeUpload: async (id) => uploads.delete(id),
      },
    });
    advance();
    if (kind === 'conflict')
      remote = {
        ...remote,
        revision: 2,
        profile: { ...copy(remote.profile), town: { ...remote.profile.town, coins: 80 } },
      };
    else
      storage.mutate(storage.active().meta.id, owner.id, (r) => {
        r.meta.pending = {
          replace: true,
          resolve: true,
          sequence: r.meta.sequence,
          body: { baseRevision: 1, uploadId: crypto.randomUUID(), profile: copy(r.profile) },
        };
      });
    request.mockImplementation(async (_path, body) => {
      if (body) {
        remote = accepted(body);
        remote.profile.town.coins = 80;
      }
      running = true;
      return copy(remote);
    });
    await service.sync();
    expect(storage.active().profile.town.coins).toBe(11);
    expect(storage.active().meta.conflict.revision).toBe(2);
    expect(applied).not.toHaveBeenCalled();
    request.mockImplementation(async () => copy(remote));
    await service.sync();
    expect(storage.active().profile.town.coins).toBe(80);
    expect([...preserved.values()].map((saved) => saved.profile.town.coins)).toEqual([11]);
  },
);

it('loads the adopted cloud copy into the game before it awaits any cleanup', async () => {
  const order = [];
  service = createSyncService({
    storage,
    request,
    account: () => owner,
    applied: () => order.push(`loaded ${storage.active().profile.town.coins}`),
    recoveries: {
      put: async (value) => preserved.set(value.id, copy(value)),
      putUpload: async (value) => uploads.set(value.id, copy(value)),
      getUpload: async (id) => copy(uploads.get(id)),
      removeUpload: async (id) => {
        order.push('cleanup');
        uploads.delete(id);
      },
    },
  });
  advance();
  const cloud = {
    ...copy(remote),
    revision: 2,
    profile: { ...copy(remote.profile), town: { ...remote.profile.town, coins: 80 } },
  };
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    throw Object.assign(new Error('Conflict'), { status: 409, data: { cloud: copy(cloud) } });
  });
  await service.sync();
  expect(order[0]).toBe('loaded 80');
  expect(order).toContain('cleanup');
});

it('checks the cloud on return for a clean town and for a blocked one', () => {
  const rejected = { sequence: 4, uploadError: { sequence: 4 }, dirty: true, pending: {} };
  expect(checksCloudOnReturn(rejected)).toBe(true);
  expect(checksCloudOnReturn({ ...rejected, sequence: 5 })).toBe(false);
  expect(checksCloudOnReturn({ sequence: 4 })).toBe(true);
  expect(checksCloudOnReturn({ sequence: 4, dirty: true })).toBe(false);
  expect(checksCloudOnReturn({ sequence: 4, pending: {} })).toBe(false);
});

it('marks a blocked town missing once the cloud no longer has it, without failing the sync', async () => {
  advance();
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    throw Object.assign(new Error('Your local save is kept.'), {
      status: 422,
      data: { code: 'save_integrity_mismatch' },
    });
  });
  await expect(service.sync()).rejects.toThrow('Your local save is kept.');
  request.mockImplementation(async (_path, body) => {
    if (body) throw new Error('A blocked town must not upload.');
    throw Object.assign(new Error('Not found'), { status: 404 });
  });
  await service.sync();
  const local = storage.active();
  expect(local.meta.missing).toBe(true);
  expect(local.profile.town.coins).toBe(11);
});

it.each(['sequence', 'epoch'])(
  'retains an immutable retry when the server acknowledgment has an invalid %s',
  async (field) => {
    advance();
    request.mockImplementation(async (_path, body) => {
      if (!body) return copy(remote);
      const result = accepted(body);
      if (field === 'sequence') result.integrity.ackSequence++;
      else result.integrity.epoch = crypto.randomUUID();
      return result;
    });
    await expect(service.sync()).rejects.toThrow('invalid save receipt');
    const local = storage.active();
    expect(local.profile.town.coins).toBe(11);
    expect(local.profile.integrity.baseSequence).toBe(0);
    expect(local.profile.integrity.actions).toHaveLength(1);
    expect(local.meta.pending).not.toBeNull();
    expect(local.meta.baseRevision).toBe(1);
    expect(uploads.size).toBe(1);
  },
);

it.each(['save_rules_unsupported', 'save_integrity_unsupported'])(
  'waits for an explicit retry after %s while keeping new offline progress',
  async (code) => {
    advance();
    request.mockImplementation(async (_path, body) => {
      if (!body) return copy(remote);
      throw Object.assign(new Error('Compatible rules are needed. Your local save is kept.'), {
        status: 422,
        data: { code },
      });
    });
    await expect(service.sync()).rejects.toThrow('Compatible rules');
    advance();
    request.mockClear();
    await service.sync();
    expect(request.mock.calls.every(([, body]) => !body)).toBe(true);
    expect(storage.active().profile.town.coins).toBe(12);
    expect(storage.active().profile.integrity.actions).toHaveLength(2);
    storage.mutate(storage.active().meta.id, owner.id, (record) => {
      record.meta.uploadError = null;
    });
    request.mockImplementation(async (_path, body) => (body ? accepted(body) : copy(remote)));
    await service.sync();
    expect(storage.active().profile.integrity.actions).toEqual([]);
    expect(storage.active().meta.dirty).toBe(false);
  },
);

it('does not turn receipt acknowledgment bookkeeping into gameplay changes or idle uploads', async () => {
  advance();
  const before = storage.active().profile;
  await service.sync();
  const local = storage.active();
  expect(local.profile.integrity.actions).toEqual([]);
  expect(local.profile.integrity.baseSequence).toBe(1);
  expect(progressKey(local.profile)).toBe(progressKey(before));
  storage.save({
    ...local.profile,
    integrity: { ...local.profile.integrity, clientAt: Date.now() },
  });
  expect(storage.active().meta.dirty).toBe(false);
  request.mockClear();
  await service.sync({ pull: false });
  expect(request).not.toHaveBeenCalled();
});

it('acknowledges attachment without discarding progress made while the request was in flight', () => {
  const local = memory();
  const session = memory();
  storage = createTownStorage({ storage: () => local, session: () => session, changed: () => {} });
  storage.save(copy(remote.profile));
  advance();
  const submitted = storage.active();
  const body = { profile: submitted.profile };
  advance();
  storage.account(owner);
  storage.attach(
    { ...accepted(body), townId: submitted.meta.id },
    owner.id,
    submitted.meta.sequence,
  );
  expect(storage.active().profile.town.coins).toBe(12);
  expect(storage.active().profile.integrity.baseSequence).toBe(1);
  expect(storage.active().profile.integrity.actions.map((action) => action.sequence)).toEqual([2]);
  expect(storage.active().meta.dirty).toBe(true);
});

it('routes an older signed file backup into an advanced owned town through resolve', async () => {
  const backup = copy(remote.profile);
  backup.integrity.checkpoint = 'signed-old-checkpoint';
  advance();
  await service.sync();
  expect(storage.active().profile.integrity.baseSequence).toBe(1);
  expect(remote.profile.town.coins).toBe(11);

  storage.import(backup, { id: remote.townId, name: remote.name });
  expect(storage.active().meta.restoreIntent).toBeTruthy();
  request.mockClear();
  await service.sync();

  const [path, submitted] = request.mock.calls.at(-1);
  expect(path).toBe(`towns/${remote.townId}/resolve`);
  expect(submitted.baseRevision).toBe(2);
  expect(submitted.profile.integrity.checkpoint).toBe('signed-old-checkpoint');
  expect(submitted.profile.town.coins).toBe(10);
  expect(storage.active().profile.town.coins).toBe(10);
  expect(storage.active().meta.baseRevision).toBe(3);
  expect(storage.active().meta.restoreIntent).toBeUndefined();
  expect(storage.active().meta.dirty).toBe(false);
});

it('retries a file restore exactly after a lost acknowledgment and retains later gameplay', async () => {
  const backup = copy(remote.profile);
  backup.integrity.checkpoint = 'signed-old-checkpoint';
  advance();
  await service.sync();
  storage.import(backup, { id: remote.townId });
  const intent = storage.active().meta.restoreIntent;
  let restored;
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    restored = accepted(body);
    remote = copy(restored);
    advance();
    throw new Error('restore acknowledgment lost');
  });
  await expect(service.sync()).rejects.toThrow('restore acknowledgment lost');
  const [path, submitted] = copy(request.mock.calls.at(-1));
  expect(path).toBe(`towns/${remote.townId}/resolve`);
  expect(storage.active().meta.restoreIntent).toBe(intent);
  expect(storage.active().meta.pending.resolve).toBe(true);
  advance();
  request.mockImplementation(async () => copy(restored));
  await service.sync();

  expect(request.mock.calls.at(-1)).toEqual([path, submitted, 'PUT']);
  expect(storage.active().profile.town.coins).toBe(12);
  expect(storage.active().profile.integrity.actions.map((action) => action.sequence)).toEqual([
    1, 2,
  ]);
  expect(storage.active().meta.restoreIntent).toBeUndefined();
  expect(storage.active().meta.dirty).toBe(true);
  expect(uploads.size).toBe(0);
});

it('keeps an edited imported backup local and retains restore intent after server rejection', async () => {
  const backup = copy(remote.profile);
  backup.integrity.checkpoint = 'signed-old-checkpoint';
  advance();
  await service.sync();
  const cloud = copy(remote);
  backup.town.coins = 999999;
  storage.import(backup, { id: remote.townId });
  const intent = storage.active().meta.restoreIntent;
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    throw Object.assign(
      new Error('The imported save could not be verified. Your local save is kept.'),
      {
        status: 422,
        data: { code: 'save_integrity_mismatch' },
      },
    );
  });
  await expect(service.sync()).rejects.toThrow('could not be verified');

  expect(request.mock.calls.at(-1)[0]).toBe(`towns/${remote.townId}/resolve`);
  expect(remote).toEqual(cloud);
  expect(storage.active().profile).toEqual(backup);
  expect(storage.active().meta.restoreIntent).toBe(intent);
  expect(storage.active().meta.pending.rejected).toBe(true);
  advance();
  expect(storage.active().meta.restoreIntent).toBe(intent);
  await expect(service.sync()).rejects.toThrow('could not be verified');
  expect(request.mock.calls.at(-1)[0]).toBe(`towns/${remote.townId}/resolve`);
  expect(remote).toEqual(cloud);
});

it('rejects another town backup before changing the current town or its restore intent', () => {
  const before = storage.active();
  expect(() => storage.import(copy(remote.profile), { id: crypto.randomUUID() })).toThrow(
    'belongs to another town',
  );
  expect(storage.active()).toEqual(before);
});

it('clears file restore intent when newer cloud progress replaces the selected snapshot', async () => {
  storage.import(copy(remote.profile), { id: remote.townId });
  const imported = copy(storage.active().profile);
  remote = { ...remote, revision: 2, profile: { ...remote.profile, town: { coins: 12 } } };
  await service.sync();
  expect(storage.active().profile).toEqual(remote.profile);
  expect(storage.active().meta.restoreIntent).toBeUndefined();
  expect(storage.active().meta.dirty).toBe(false);
  expect([...preserved.values()][0].profile).toEqual(imported);
  expect(request.mock.calls.every(([, body]) => !body)).toBe(true);
});

it('keeps every receipt of an account town and of a guest town being attached', () => {
  for (let i = 0; i <= GUEST_JOURNAL_LIMIT; i++) advance();
  expect(storage.active().profile.integrity.actions).toHaveLength(GUEST_JOURNAL_LIMIT + 1);
  const local = memory();
  const session = memory();
  storage = createTownStorage({ storage: () => local, session: () => session, changed: () => {} });
  storage.save(copy(remote.profile));
  storage.attachment({ profile: storage.active().profile }, storage.active().meta.sequence);
  for (let i = 0; i <= GUEST_JOURNAL_LIMIT; i++) advance();
  expect(storage.active().meta.owner).toBe(null);
  expect(storage.active().profile.integrity.actions).toHaveLength(GUEST_JOURNAL_LIMIT + 1);
  // Once attached, the retained guest copy shares the sealed journal and keeps it.
  storage.account(owner);
  const sealed = {
    ...accepted({ profile: storage.active().profile }),
    townId: storage.active().meta.id,
  };
  sealed.integrity.checkpoint = 'signed-server-checkpoint';
  storage.attach(sealed, owner.id, storage.active().meta.sequence);
  const guest = JSON.parse(local.getItem(SAVE_KEY));
  expect(guest.integrity.checkpoint).toBe('signed-server-checkpoint');
  storage.logout();
  advance();
  expect(storage.active().meta.owner).toBe(null);
  expect(storage.active().profile.integrity.actions).toHaveLength(1);
  expect(storage.active().profile.integrity.baseSequence).toBe(GUEST_JOURNAL_LIMIT + 1);
});

it('keeps a showcase cleared on another device when downloading the newer cloud copy', async () => {
  const honours = { ...createHonours(), showcase: ['stars'] };
  storage.save({ ...storage.active().profile, honours });
  await service.sync();
  expect(remote.profile.honours.showcase).toEqual(['stars']);
  expect(storage.active().meta.dirty).toBe(false);
  // Another device clears its last showcased honour and uploads first.
  const cleared = { ...remote.profile, honours: { ...honours, showcase: [] } };
  remote = { ...remote, revision: remote.revision + 1, profile: cleared };
  await service.sync();
  expect(storage.active().profile.honours.showcase).toEqual([]);
  expect(storage.active().meta.dirty).toBe(false);
  expect(request.mock.calls.at(-1)[1]).toBeUndefined();
});

it('retries the exact rejected profile after support approval, including its original timestamp', async () => {
  advance();
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    throw Object.assign(new Error('Blocked'), {
      status: 422,
      data: { code: 'save_integrity_mismatch' },
    });
  });
  await expect(service.sync()).rejects.toThrow('Blocked');
  const rejected = copy(request.mock.calls.at(-1)[1]);
  storage.mutate(storage.active().meta.id, owner.id, (record) => {
    record.meta.uploadError = null;
  });
  request.mockImplementation(async (_path, body) => {
    expect(body).toEqual(rejected);
    return accepted(body);
  });
  await service.sync();
  expect(storage.active().meta.pending).toBeNull();
  expect(storage.active().meta.dirty).toBe(false);
  expect(uploads.size).toBe(0);
});

it('stages new progress separately instead of retrying an older rejected profile', async () => {
  advance();
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    throw Object.assign(new Error('Blocked'), {
      status: 422,
      data: { code: 'save_integrity_mismatch' },
    });
  });
  await expect(service.sync()).rejects.toThrow('Blocked');
  const rejected = copy(request.mock.calls.at(-1)[1]);
  advance();
  request.mockImplementation(async (_path, body) => {
    if (!body) return copy(remote);
    expect(body.uploadId).not.toBe(rejected.uploadId);
    expect(body.profile.town.coins).toBe(rejected.profile.town.coins + 1);
    return accepted(body);
  });
  await service.sync();
  expect(storage.active().meta.dirty).toBe(false);
  expect(uploads.size).toBe(0);
});

it('round-trips moonstone state and never adds two devices’ migration credits', async () => {
  const legacyTown = createTown();
  delete legacyTown.moonstoneVersion;
  legacyTown.buildings.ribbonLanding = 2;
  legacyTown.buildings.moonstoneWorkshop = 3;
  const deviceA = normalizeTown(legacyTown);
  const deviceB = normalizeTown(legacyTown);
  expect(deviceA.moonstones).toBe(5);
  let profile = storage.active().profile;
  profile.schemaVersion = 4;
  profile.town = deviceA;
  storage.save(profile);
  await service.sync();
  expect(remote.profile.town).toMatchObject({ moonstones: 5, moonstonesEarned: 5 });
  // The second device has independently migrated the same old cloud checkpoint.
  // A conflict selects the whole remote save; balances are never additive counters.
  profile = storage.active().profile;
  profile.town = deviceB;
  storage.save(profile);
  remote = {
    ...remote,
    revision: remote.revision + 1,
    profile: { ...remote.profile, town: { ...remote.profile.town, moonstones: 2, coins: 750 } },
  };
  request.mockImplementation(async (_path, body) => {
    if (body)
      throw Object.assign(new Error('conflict'), { status: 409, data: { cloud: copy(remote) } });
    return copy(remote);
  });
  await service.sync();
  expect(normalizeTown(storage.active().profile.town)).toMatchObject({
    moonstones: 2,
    moonstonesEarned: 5,
  });
  expect(storage.active().profile.town.moonstoneProduction).toEqual({ progress: 0, stored: 0 });
});

it('chooses one complete v1 batch migration across two devices instead of adding stock', async () => {
  const old = {
    ...createTown(),
    moonstoneVersion: 1,
    moonstones: 2,
    moonstonesEarned: 9,
    moonstoneProduction: { progress: 0, charge: 3 },
  };
  old.buildings.moonstoneWorkshop = 3;
  const a = normalizeTown(old),
    b = normalizeTown(old);
  let profile = storage.active().profile;
  profile.schemaVersion = 4;
  profile.town = a;
  storage.save(profile);
  await service.sync();
  profile = storage.active().profile;
  profile.town = b;
  storage.save(profile);
  remote = {
    ...remote,
    revision: remote.revision + 1,
    profile: {
      ...remote.profile,
      town: {
        ...remote.profile.town,
        moonstones: 5,
        moonstonesEarned: 12,
        moonstoneProduction: { progress: 1, stored: 0 },
      },
    },
  };
  request.mockImplementation(async (_path, body) => {
    if (body)
      throw Object.assign(new Error('conflict'), { status: 409, data: { cloud: copy(remote) } });
    return copy(remote);
  });
  await service.sync();
  expect(normalizeTown(storage.active().profile.town)).toMatchObject({
    moonstones: 5,
    moonstonesEarned: 12,
    moonstoneProduction: { progress: 1, stored: 0 },
  });
});

// Two devices win on the same save. A cloud that adds each win once, as SaveIntegrity.php does.
function winningCloud({ adminReset = false } = {}) {
  const local = storage.active();
  const profile = copy(local.profile);
  profile.integrity.checkpoint = 'signed';
  storage.mutate(local.meta.id, owner.id, (r) => {
    r.profile.integrity = copy(profile.integrity);
  });
  remote = {
    ...remote,
    revision: 2,
    ...(adminReset ? { adminReset } : {}),
    profile: { ...profile, records: { 607: { score: 10, stars: 1 } } },
  };
  const counted = new Set();
  const cloud = {
    asked: [],
    before: null,
    after: null,
    add({ baseRevision, integrity }) {
      if (baseRevision !== remote.revision)
        throw Object.assign(new Error('changed'), { status: 409, data: { cloud: copy(remote) } });
      const records = { ...remote.profile.records };
      const wins = integrity.actions
        .filter(({ kind }) => kind === 'victory')
        .map(({ id, data }) => {
          if (counted.has(id)) return 'counted';
          counted.add(id);
          const answer = records[data.levelId] ? 'best' : 'added';
          records[data.levelId] ??= { score: data.score, stars: 1 };
          return answer;
        });
      if (wins.some((answer) => answer !== 'counted'))
        remote = {
          ...remote,
          revision: remote.revision + 1,
          profile: { ...remote.profile, records },
        };
      return { ...copy(remote), wins };
    },
  };
  request.mockImplementation(async (path, body, method) => {
    if (!path.endsWith('/wins')) return copy(remote);
    expect(method).toBe('PUT');
    cloud.asked.push(copy(body));
    await cloud.before?.();
    const reply = cloud.add(body);
    await cloud.after?.();
    return reply;
  });
  return cloud;
}
function win(levelId) {
  const next = storage.active().profile;
  next.records = { ...next.records, [levelId]: { score: 20, stars: 2 } };
  next.integrity = appendIntegrityAction(next.integrity, 'victory', { levelId, score: 20 });
  storage.save(next);
}
const wonLevels = (profile) => Object.keys(profile.records);
const recoveriesOf = () => [...preserved.values()];

it('adds what was won here to the cloud save before that one replaces it', async () => {
  const cloud = winningCloud();
  win(607);
  win(608);
  await service.sync();
  const { profile, meta } = storage.active();
  expect(wonLevels(profile)).toEqual(['607', '608']);
  expect(meta).toMatchObject({ baseRevision: 3, dirty: false, conflict: null });
  expect(meta).toMatchObject({ desyncNotice: true, winsKept: true });
  // The whole copy stays as a backup, and nobody has to ask for its wins again.
  expect(recoveriesOf()).toMatchObject([{ reason: 'desync', winsSettled: true }]);
  expect(recoveriesOf()[0].profile.records[608].score).toBe(20);
  expect(cloud.asked).toHaveLength(1);
});

it('keeps the copy in play while the answer about its wins is missing', async () => {
  const cloud = winningCloud();
  win(608);
  cloud.after = () => {
    cloud.after = null;
    throw new TypeError('Failed to fetch');
  };
  await expect(service.sync()).rejects.toThrow('Failed to fetch');
  expect(wonLevels(storage.active().profile)).toEqual(['608']);
  expect(storage.active().meta.dirty).toBe(true);
  expect(preserved.size).toBe(0);
  // The server had added it already.
  await service.sync();
  expect(wonLevels(storage.active().profile)).toEqual(['607', '608']);
  expect(storage.active().meta).toMatchObject({ baseRevision: 3, winsKept: true });
});

it('adds the wins to the newest save when the cloud changes once more meanwhile', async () => {
  const cloud = winningCloud();
  win(608);
  cloud.before = () => {
    cloud.before = null;
    remote = { ...remote, revision: 3, profile: { ...remote.profile, seenTips: ['mine'] } };
  };
  await service.sync();
  expect(cloud.asked.map((body) => body.baseRevision)).toEqual([2, 3]);
  expect(storage.active().meta).toMatchObject({ baseRevision: 4, winsKept: true });
  expect(storage.active().profile.seenTips).toEqual(['mine']);
  expect(wonLevels(storage.active().profile)).toEqual(['607', '608']);
});

it('does not promise wins the server could not match, and leaves support’s save alone', async () => {
  winningCloud();
  win(608);
  request.mockImplementation(async (path) =>
    path.endsWith('/wins') ? { ...copy(remote), wins: ['unknown'] } : copy(remote),
  );
  await service.sync();
  expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: false });
  expect(recoveriesOf()).toHaveLength(1);

  const cloud = winningCloud({ adminReset: true });
  remote.revision = 3;
  win(609);
  await service.sync();
  expect(cloud.asked).toEqual([]);
  expect(storage.active().meta.desyncNotice).toBe('support');
});

describe('copies whose wins never reached the cloud', () => {
  let cloud;
  const rescue = () => service.rescueWins(storage.active().meta.id);
  beforeEach(async () => {
    cloud = winningCloud();
    win(608);
    // As in 1.3.x, or while the server fails: the cloud save loads without the win.
    cloud.before = () => {
      throw Object.assign(new Error('failed'), { status: 500 });
    };
    await service.sync();
    expect(wonLevels(storage.active().profile)).toEqual(['607']);
    expect(recoveriesOf()).toMatchObject([{ winsSettled: false }]);
    delete recoveriesOf()[0].winsSettled;
    cloud.before = null;
    cloud.asked.length = 0;
  });

  it('join the town before it opens, once', async () => {
    await rescue();
    const { profile, meta } = storage.active();
    expect(wonLevels(profile)).toEqual(['607', '608']);
    expect(meta).toMatchObject({ baseRevision: 3, dirty: false });
    expect(meta).toMatchObject({ desyncNotice: true, winsKept: true });
    expect(recoveriesOf()).toMatchObject([{ winsSettled: true }]);
    await rescue();
    expect(cloud.asked).toHaveLength(1);
  });

  it('are asked for again after a lost answer, and only announce what is new', async () => {
    cloud.after = () => {
      cloud.after = null;
      throw new TypeError('Failed to fetch');
    };
    await expect(rescue()).rejects.toThrow('Failed to fetch');
    expect(recoveriesOf()[0].winsSettled).toBeUndefined();
    await rescue();
    expect(wonLevels(storage.active().profile)).toEqual(['607', '608']);
    expect(storage.active().meta.baseRevision).toBe(3);
    expect(recoveriesOf()).toMatchObject([{ winsSettled: true }]);
  });

  it('join after the town’s own changes are saved', async () => {
    const { profile } = storage.active();
    storage.save({ ...profile, seenTips: ['mine'] });
    const wins = request.getMockImplementation();
    request.mockImplementation(async (path, body, method) =>
      body?.profile ? (remote = accepted(body)) : wins(path, body, method),
    );
    await rescue();
    expect(storage.active().meta).toMatchObject({ baseRevision: 4, dirty: false, winsKept: true });
    expect(wonLevels(storage.active().profile)).toEqual(['607', '608']);
    expect(storage.active().profile.seenTips).toEqual(['mine']);
  });

  it('join also when another device saved while the town’s own changes were sent', async () => {
    takeUploads();
    // An honour only this device earned stays, and has to be saved again after each other save.
    const { profile } = storage.active();
    storage.save({ ...profile, honours: { ...createHonours(), backfilled: 99 } });
    const other = { ...remote.profile, records: { ...remote.profile.records, 612: { score: 1 } } };
    remote = { ...remote, revision: remote.revision + 1, profile: other };
    await rescue();
    expect(wonLevels(storage.active().profile)).toEqual(['607', '608', '612']);
    expect(storage.active().meta).toMatchObject({ dirty: false, desyncNotice: true });
    expect(recoveriesOf().filter((entry) => !entry.winsSettled)).toEqual([]);
    expect(cloud.asked).toHaveLength(1);
  });

  it('wait for a newer version of the game when only that one can save the town', async () => {
    takeUploads();
    const { profile } = storage.active();
    storage.save({ ...profile, honours: { ...createHonours(), backfilled: 99 } });
    remote = {
      ...remote,
      revision: remote.revision + 1,
      profile: { ...remote.profile, schemaVersion: SAVE_SCHEMA_VERSION + 1 },
    };
    uploads.clear();
    for (let opening = 0; opening < 2; opening++) await rescue();
    expect(storage.active().profile.schemaVersion).toBe(SAVE_SCHEMA_VERSION + 1);
    expect(storage.active().meta.winsChecked).toBeUndefined();
    expect(recoveriesOf().filter((entry) => !entry.winsSettled)).toHaveLength(1);
    // Nothing is stored for an upload that this version may not send.
    expect(uploads.size).toBe(0);
    expect(cloud.asked).toEqual([]);
  });

  it('are asked for at once in a town without changes that only a newer version can open', async () => {
    remote = {
      ...remote,
      revision: remote.revision + 1,
      profile: { ...remote.profile, schemaVersion: SAVE_SCHEMA_VERSION + 1 },
    };
    await service.sync();
    expect(storage.active()).toMatchObject({
      profile: { schemaVersion: SAVE_SCHEMA_VERSION + 1 },
      meta: { dirty: false },
    });
    cloud.asked.length = 0;
    await rescue().catch(() => {});
    expect(cloud.asked).toHaveLength(1);
    expect(wonLevels(remote.profile)).toEqual(['607', '608']);
  });

  it('read the cloud once for a town whose upload was refused', async () => {
    const { profile } = storage.active();
    storage.save({ ...profile, seenTips: ['mine'] });
    storage.mutate(storage.active().meta.id, owner.id, (r) => {
      r.meta.uploadError = { code: 'refused', sequence: r.meta.sequence };
    });
    request.mockClear();
    await rescue();
    expect(request).toHaveBeenCalledOnce();
  });

  // Copies of a town replaced again and again, each with one more win.
  const another = (count) => {
    const [first] = recoveriesOf();
    for (let n = 1; n <= count; n++) {
      const next = copy(first);
      Object.assign(next, { id: crypto.randomUUID(), createdAt: first.createdAt + n });
      const victory = next.profile.integrity.actions.find(({ kind }) => kind === 'victory');
      Object.assign(victory, { id: crypto.randomUUID() });
      victory.data.levelId = 608 + n;
      preserved.set(next.id, next);
    }
  };
  const settledCopies = () => recoveriesOf().filter((entry) => entry.winsSettled).length;

  it('are all asked for, the oldest first and a few per opening', async () => {
    another(6);
    await rescue();
    expect(settledCopies()).toBe(5);
    expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: false });
    expect(wonLevels(storage.active().profile)).toEqual(['607', '608', '609', '610', '611', '612']);
    expect(storage.active().meta.winsChecked).toBeUndefined();
    await rescue();
    expect(settledCopies()).toBe(7);
    expect(storage.active().meta.winsKept).toBe(true);
    expect(wonLevels(storage.active().profile)).toHaveLength(8);
    await rescue();
    expect(cloud.asked).toHaveLength(7);
  });

  it('do not wait for a copy that the server will never take', async () => {
    another(1);
    cloud.before = () => {
      cloud.before = null;
      throw Object.assign(new Error('Invalid save structure.'), { status: 422 });
    };
    await rescue();
    expect(wonLevels(storage.active().profile)).toEqual(['607', '609']);
    expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: false });
    expect(settledCopies()).toBe(2);
  });

  it('are not announced as kept when one stays in its copy', async () => {
    const add = cloud.add;
    cloud.add = (body) => {
      const reply = add(body);
      return { ...reply, wins: [...reply.wins, 'refused'] };
    };
    await rescue();
    expect(wonLevels(storage.active().profile)).toEqual(['607', '608']);
    expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: false });
  });

  it('are not announced while the town they joined could not load', async () => {
    storage.mutate(storage.active().meta.id, owner.id, (entry) => {
      entry.meta.desyncNotice = false;
    });
    cloud.after = () => win(609);
    await rescue();
    const { profile, meta } = storage.active();
    expect(wonLevels(profile)).toEqual(['607', '609']);
    expect(meta).toMatchObject({ baseRevision: 2, dirty: true, desyncNotice: false });
    expect(meta.winsKept).toBeFalsy();
    expect(meta.winsChecked).toBeUndefined();
    // The next sync brings both together.
    cloud.after = null;
    await service.sync();
    expect(wonLevels(storage.active().profile)).toEqual(['607', '608', '609']);
    expect(storage.active().meta).toMatchObject({ dirty: false, winsKept: true });
  });

  it('are asked for no longer once the town has to open', async () => {
    another(2);
    let late = false;
    cloud.after = () => {
      late = true;
    };
    await service.rescueWins(storage.active().meta.id, () => late);
    expect(cloud.asked).toHaveLength(1);
    expect(storage.active().meta.winsChecked).toBeUndefined();
    expect(storage.active().meta.winsKept).toBe(false);
    await rescue();
    expect(cloud.asked).toHaveLength(3);
  });

  it('are not asked for when the time ran out during a wait', async () => {
    const id = storage.active().meta.id;
    // While the copy was read from this device.
    let checks = 0;
    await service.rescueWins(id, () => checks++ > 0);
    expect(cloud.asked).toHaveLength(0);
    // While the server answered that another save came first.
    let late = false;
    cloud.before = () => {
      late = true;
      remote = { ...remote, revision: remote.revision + 1 };
    };
    await service.rescueWins(id, () => late);
    expect(cloud.asked).toHaveLength(1);
    expect(settledCopies()).toBe(0);
    // Before the town's own changes were sent.
    const { profile } = storage.active();
    storage.save({ ...profile, seenTips: ['mine'] });
    request.mockClear();
    await expect(service.rescueWins(id, () => true)).rejects.toMatchObject({
      name: 'TimeoutError',
    });
    expect(request).not.toHaveBeenCalled();
  });

  // The cloud also takes ordinary uploads that start from its latest save.
  const takeUploads = () => {
    const wins = request.getMockImplementation();
    request.mockImplementation(async (path, body, method) => {
      if (!body?.profile) return wins(path, body, method);
      if (body.baseRevision !== remote.revision)
        throw Object.assign(new Error('changed'), { status: 409, data: { cloud: copy(remote) } });
      return copy((remote = accepted(body)));
    });
  };
  const TOO_LATE = { name: 'TimeoutError' };
  // Everything sent, with the time running out while `at` happens.
  const rescueLate = async (at) => {
    let late = false;
    at(() => (late = true));
    request.mockClear();
    await expect(service.rescueWins(storage.active().meta.id, () => late)).rejects.toMatchObject(
      TOO_LATE,
    );
    return request.mock.calls.map(([path, body]) => (body ? path : 'read'));
  };
  const afterwards = async () => {
    await service.sync();
    expect(storage.active().meta).toMatchObject({ pending: null, conflict: null });
    await rescue();
    expect(wonLevels(storage.active().profile)).toEqual(['607', '608', '609']);
  };

  it.each([false, true])(
    'leave the town’s own changes to the next sync when the cloud answers late (other device: %s)',
    async (other) => {
      takeUploads();
      const wins = request.getMockImplementation();
      win(609);
      if (other) remote = { ...remote, revision: remote.revision + 1 };
      const id = storage.active().meta.id;
      let late = false;
      request.mockClear();
      request.mockImplementation(async (path, body, method) => {
        late = true;
        return wins(path, body, method);
      });
      await service
        .rescueWins(id, () => late)
        .catch((error) => {
          expect(error).toMatchObject(TOO_LATE);
        });
      expect(request.mock.calls.filter(([, body]) => body)).toEqual([]);
      expect(storage.active().meta.dirty).toBe(true);
      expect(wonLevels(storage.active().profile)).toContain('609');
      request.mockImplementation(wins);
      await afterwards();
    },
  );

  it('send nothing when the time runs out while this device is read', async () => {
    takeUploads();
    win(609);
    const get = uploads.get.bind(uploads);
    const slowSnapshot = (expire) => {
      uploads.get = (key) => {
        expire();
        return get(key);
      };
    };
    // A fresh upload, then the same one left waiting.
    expect(await rescueLate(slowSnapshot)).toEqual(['read']);
    expect(storage.active().meta.pending).toBeTruthy();
    expect(await rescueLate(slowSnapshot)).toEqual([]);
    uploads.get = get;
    // An upload the server refused: only a newer cloud save would be read.
    const { pending } = storage.active().meta;
    const { id, sequence } = storage.active().meta;
    storage.mutate(id, owner.id, (r) => {
      r.meta.uploadError = { message: 'No', status: 422, sequence };
    });
    expect(await rescueLate((expire) => expire())).toEqual([]);
    storage.mutate(id, owner.id, (r) => {
      r.meta.uploadError = null;
    });
    expect(storage.active().meta.pending).toEqual(pending);
    await afterwards();
  });

  it('are not announced as kept after an earlier one was missed and the connection broke', async () => {
    another(1);
    const add = cloud.add;
    let asked = 0;
    cloud.add = (body) => {
      if (++asked === 1) return { ...copy(remote), wins: ['unknown'] };
      if (asked === 2) throw new TypeError('Failed to fetch');
      return add(body);
    };
    await expect(rescue()).rejects.toThrow('Failed to fetch');
    expect(settledCopies()).toBe(1);
    await rescue();
    expect(settledCopies()).toBe(2);
    expect(wonLevels(storage.active().profile)).toEqual(['607', '609']);
    expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: false });
  });

  it('are not announced as kept when only the newest one was', async () => {
    remote = { ...remote, revision: remote.revision + 1 };
    win(609);
    const add = cloud.add;
    cloud.add = (body) =>
      body.integrity.actions.some(({ data }) => data.levelId === 608)
        ? { ...copy(remote), wins: ['unknown'] }
        : add(body);
    await rescue();
    expect(wonLevels(storage.active().profile)).toEqual(['607', '609']);
    expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: false });
  });

  it.each(['unknown', 'refused', 422, 'unsigned'].flatMap((x) => [[x], [x, 'lost']]))(
    'are not announced as kept when only the older one was (the newest: %s, connection: %s)',
    async (answer, connection) => {
      const unsigned = answer === 'unsigned';
      remote = { ...remote, revision: remote.revision + 1 };
      win(609);
      if (unsigned)
        storage.mutate(storage.active().meta.id, owner.id, (r) => {
          delete r.profile.integrity.checkpoint;
        });
      const add = cloud.add;
      cloud.add = (body) => {
        if (!body.integrity.actions.some(({ data }) => data.levelId === 609)) return add(body);
        if (answer === 422) throw Object.assign(new Error('refused'), { status: 422 });
        return { ...copy(remote), wins: [answer] };
      };
      // It breaks before the older one is asked for, which then waits for the next opening.
      const askedFirst = unsigned ? 0 : 1;
      cloud.before = () => {
        if (!connection || cloud.asked.length !== askedFirst + 1) return;
        throw new TypeError('Failed to fetch');
      };
      if (connection) await expect(rescue()).rejects.toThrow('Failed to fetch');
      await rescue();
      expect(storage.active().meta.desyncNotice).toBe(true);
      expect(wonLevels(storage.active().profile)).toEqual(['607', '608']);
      expect(settledCopies()).toBe(2);
      expect(storage.active().meta.winsKept).toBe(false);
      // The next save replaced by another device speaks for itself again.
      remote = { ...remote, revision: remote.revision + 1 };
      storage.mutate(storage.active().meta.id, owner.id, (r) => {
        r.profile.integrity.checkpoint = 'signed';
      });
      win(610);
      await service.sync();
      expect(wonLevels(storage.active().profile)).toContain('610');
      expect(storage.active().meta.winsKept).toBe(true);
    },
  );

  it('are not announced while an older copy still waits for its answer', async () => {
    remote = { ...remote, revision: remote.revision + 1 };
    win(609);
    await service.sync();
    expect(wonLevels(storage.active().profile)).toEqual(['607', '609']);
    expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: false });
    await rescue();
    expect(wonLevels(storage.active().profile)).toEqual(['607', '608', '609']);
    expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: true });
  });

  it('are not announced on a backup imported while the answer arrived', async () => {
    const backup = copy(storage.active().profile);
    const { mutate } = storage;
    storage.mutate = (...args) => {
      const done = mutate.apply(storage, args);
      // Right after the save with the wins loaded, before the notice about it.
      if (wonLevels(storage.active().profile).includes('608')) {
        storage.mutate = mutate;
        storage.import(backup, { id: remote.townId });
      }
      return done;
    };
    await rescue();
    expect(storage.mutate).toBe(mutate);
    expect(wonLevels(storage.active().profile)).toEqual(['607']);
    expect(storage.active().meta).toMatchObject({ desyncNotice: false, winsKept: false });
  });

  it.each([[null], [{ kind: 42 }], [{ kind: '' }]])(
    'are not announced while a damaged copy holds others: %j',
    async (entry) => {
      remote = { ...remote, revision: remote.revision + 1 };
      win(609);
      storage.mutate(storage.active().meta.id, owner.id, (r) => {
        r.profile.integrity.actions = [entry];
      });
      await rescue();
      expect(wonLevels(storage.active().profile)).toEqual(['607', '608']);
      expect(settledCopies()).toBe(2);
      expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: false });
    },
  );

  it.each([[[null]], ['damaged'], [undefined]])(
    'are preserved from a damaged journal, and never hold back the others: %j',
    async (actions) => {
      const damage = (profile) => {
        if (actions === undefined) delete profile.integrity.actions;
        else profile.integrity.actions = actions;
      };
      remote = { ...remote, revision: remote.revision + 1 };
      storage.mutate(storage.active().meta.id, owner.id, (r) => {
        damage(r.profile);
        r.meta.dirty = true;
      });
      const older = { ...copy(recoveriesOf()[0]), id: crypto.randomUUID(), createdAt: 1 };
      damage(older.profile);
      preserved.set(older.id, older);
      await service.sync();
      expect(recoveriesOf()).toHaveLength(3);
      expect(storage.active().meta).toMatchObject({ dirty: false, conflict: null });
      await rescue();
      expect(wonLevels(storage.active().profile)).toEqual(['607', '608']);
      expect(settledCopies()).toBe(3);
    },
  );

  it('are not announced any more once an earlier backup is imported', async () => {
    const backup = copy(storage.active().profile);
    await rescue();
    expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: true });
    storage.import(backup, { id: remote.townId });
    takeUploads();
    await service.sync();
    expect(wonLevels(storage.active().profile)).toEqual(['607']);
    expect(storage.active().meta).toMatchObject({
      dirty: false,
      desyncNotice: false,
      winsKept: false,
    });
  });

  it('are not announced any more once another save replaces the town they joined', async () => {
    await rescue();
    expect(storage.active().meta.winsKept).toBe(true);
    remote = { ...remote, revision: 9, profile: { ...remote.profile, records: {} } };
    await service.sync();
    expect(wonLevels(storage.active().profile)).toEqual([]);
    expect(storage.active().meta.winsKept).toBe(false);
  });

  it('are announced as kept only if every opening kept its share', async () => {
    another(6);
    const add = cloud.add;
    cloud.add = (body) => {
      const reply = add(body);
      return { ...reply, wins: [...reply.wins, 'refused'] };
    };
    await rescue();
    cloud.add = add;
    await rescue();
    expect(settledCopies()).toBe(7);
    expect(storage.active().meta).toMatchObject({ desyncNotice: true, winsKept: false });
  });
});
