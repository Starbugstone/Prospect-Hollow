import { reactive, watch } from 'vue';
import { Capacitor } from '@capacitor/core';
import { townStorage, townKey } from './townStorage';
import { townCoordinator } from './townCoordinator';
import { createSyncService, legacyRecovery, uploadBlocked } from './syncService';
import { recoveryStore } from './recoveryStore';
import { prepareIntegritySnapshot } from './saveIntegrity';
import { backgroundJson } from './backgroundJson';
import { waitForSyncIdle } from './syncIdle';
import { fetchCloudReply } from './backgroundTransport';
const native = Capacitor.isNativePlatform();
const base = (import.meta.env.VITE_API_BASE ?? '/api/v1').replace(/\/$/, '');
const unreadableAuth = Symbol('unreadable account record');
let bearer = '',
  epoch = 0,
  service,
  sessionGeneration,
  accountRefresh;
// Sync status codes: local, syncing, offline, expired, blocked, conflict, missing,
// pending, saved. `describeSaveState` turns them into player-facing text.
export const cloud = reactive({
  account: null,
  sessionExpired: false,
  csrf: '',
  towns: [],
  status: 'local',
  busy: false,
  error: '',
  storageVersion: 0,
});
// Fence replies from the previous session and forget its credentials.
function resetSession() {
  epoch++;
  bearer = '';
  cloud.csrf = '';
}
// The server ended this session. The player stays, with the town that is open.
function expireSession() {
  resetSession();
  cloud.sessionExpired = true;
  townStorage.expireSession();
  sessionGeneration = townStorage.auth().generation;
  cloud.storageVersion++;
}
export async function request(
  path,
  body,
  method = body === undefined ? 'GET' : 'POST',
  authentication = false,
) {
  if (cloud.sessionExpired && !authentication)
    throw new Error('Sign in again to resume cloud saving. Your town stays playable offline.');
  if (!cloud.account && !authentication) throw new Error('Sign in to use cloud features.');
  if (native && !base.startsWith('https://'))
    throw new Error('Cloud saving needs an HTTPS server configured for this app.');
  // The stored generation fences replies after another tab changes the account. A public
  // read that answers the same for everyone (a shared village, the privacy contact) still
  // goes out when local storage is denied; every other request, including the visitor
  // profile with the account's towns and CSRF token, needs that fence and fails with the
  // storage error.
  const publicRead =
    authentication && method === 'GET' && (path.startsWith('villages/') || path === 'privacy');
  const storedAuth = () => {
    try {
      return townStorage.auth().generation;
    } catch (error) {
      if (publicRead) return unreadableAuth;
      throw error;
    }
  };
  const owner = cloud.account?.id;
  const generation = epoch,
    storedGeneration = storedAuth();
  const townId = path.match(/^towns\/([^/]+)/)?.[1] ?? (path === 'towns' ? body?.townId : null);
  if (!authentication) await waitForSyncIdle();
  const serialized = body === undefined ? undefined : await backgroundJson.stringify(body);
  if (generation !== epoch || storedGeneration !== storedAuth())
    throw new Error('The account changed while this request was in progress.');
  // Relative API bases resolve against the page, including when fetch executes
  // from an assets-directory worker or a Capacitor document origin.
  const endpoint = `${base}/${path}`;
  const url = globalThis.location?.href ? new URL(endpoint, location.href).href : endpoint;
  const options = {
    method,
    credentials: native ? 'omit' : 'same-origin',
    cache: 'no-store',
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      'X-CSRF-Token': cloud.csrf,
      ...(native && bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    ...(body === undefined ? {} : { body: serialized }),
  };
  // Network delivery/decoding also stays off the rendering thread for big saves.
  // Session and town identity checks remain on the owning tab.
  const response = await backgroundJson.run('fetchText', { url, options }, () =>
    fetchCloudReply({ url, options }),
  );
  // Hosting may reject oversized requests before the API can return JSON.
  const decoded =
    response.text !== undefined
      ? backgroundJson.parse(response.text)
      : response.unreadable
        ? Promise.reject(new SyntaxError())
        : Promise.resolve(response.data);
  const data = await decoded.catch(() => {
    if (response.ok) throw new Error('The server returned an unreadable save response.');
    return {
      error:
        response.status === 413
          ? 'This save is too large for cloud storage. Your local progress is kept.'
          : `Cloud saving failed (HTTP ${response.status}). Your local progress is kept.`,
    };
  });
  if (generation !== epoch || storedGeneration !== storedAuth())
    throw new Error('The account changed while this request was in progress.');
  if (
    townId &&
    (data.townId ?? data.cloud?.townId) &&
    (data.townId ?? data.cloud?.townId) !== townId
  )
    throw new Error('The server returned a different town. Your local save has been kept.');
  if (townId && !authentication) noticeCloudCopy(townId, owner, path, method, response, data);
  if (!response.ok) {
    if (response.status === 401 && !authentication) expireSession();
    const error = new Error(data.error ?? 'Cloud save unavailable. Your local progress is safe.');
    error.status = response.status;
    error.data = data;
    throw error;
  }
  if (data.csrf) cloud.csrf = data.csrf;
  if (!authentication) rememberDistinctions(data.distinctions);
  return data;
}
// Account, town save and load replies and the owner's guestbook poll carry the player's
// distinctions as the server decides them now (a new time step, an admin grant or
// removal). They are kept with the account record for offline play.
export function rememberDistinctions(distinctions) {
  if (!cloud.account || !distinctions || typeof distinctions !== 'object') return;
  if (Array.isArray(distinctions)) return;
  if (JSON.stringify(cloud.account.distinctions ?? null) === JSON.stringify(distinctions)) return;
  cloud.account = { ...cloud.account, distinctions };
  townStorage.account(cloud.account);
}
// Every copy of a town the server shows, whatever was asked, or null once it has none.
let cloudRead = () => {};
function noticeCloudCopy(id, owner, path, method, response, data) {
  const { profile, revision } = data.cloud ?? data;
  if (profile) cloudRead(id, owner, profile, revision);
  else if (
    response.status === 404
      ? [`towns/${id}`, `towns/${id}/resolve`].includes(path)
      : response.ok && method === 'DELETE' && path === `towns/${id}`
  )
    cloudRead(id, owner, null);
}
// Saves again after a failure: nothing else does until the player's next action.
let retrySave = () => {};
export function configureSync(options) {
  retrySave = options.retrySave ?? (() => {});
  cloudRead = options.cloudRead ?? (() => {});
  const stored = townStorage.auth().account;
  if (stored?.id !== cloud.account?.id || sessionGeneration !== townStorage.auth().generation) {
    resetSession();
    cloud.towns = [];
  }
  sessionGeneration = townStorage.auth().generation;
  service = createSyncService({
    storage: {
      ...townStorage,
      get: townStorage.getAsync.bind(townStorage),
      mutate: townStorage.mutateAsync.bind(townStorage),
    },
    request,
    account: () => (cloud.sessionExpired ? null : cloud.account),
    ...options,
  });
  cloud.account = stored;
  cloud.sessionExpired = townStorage.auth().expired === true;
  return service;
}
// A share link is view-only, so anyone can open it without an account or a town.
export const publicVillage = (id) =>
  request(`villages/${encodeURIComponent(id)}`, undefined, 'GET', true);
// The same view, refreshed while the visitor watches; it never counts as another visit.
export const latestVillage = (id) =>
  request(`villages/${encodeURIComponent(id)}/latest`, undefined, 'GET', true);
// Any visitor may collect a shared town's saloon for its owner, once per hour per town.
export const tapSaloon = (id) =>
  request(`villages/${encodeURIComponent(id)}/saloon`, {}, 'POST', true);
// Direct share links do not initialize account sync. The visit profile supplies CSRF;
// the server checks the session and that `townId` belongs to the finder.
// A hidden find (`helmet`, ...) made in a shared town, for one of the visitor's own towns.
export const tapHiddenFind = (id, find, townId) =>
  request(`villages/${encodeURIComponent(id)}/${find}`, { townId }, 'POST', true);
export function refreshAccount() {
  const generation = townStorage.auth().generation;
  if (accountRefresh?.generation === generation) return accountRefresh.promise;
  const promise = fetchAccount().finally(() => {
    if (accountRefresh?.promise === promise) accountRefresh = undefined;
  });
  accountRefresh = { generation, promise };
  return promise;
}
async function fetchAccount() {
  if (!cloud.account || cloud.sessionExpired) return;
  const generation = townStorage.auth().generation;
  const result = await request('account');
  if (generation !== townStorage.auth().generation)
    throw new Error('The account changed. Sign in again.');
  if (result.account.id !== cloud.account.id) {
    disconnect();
    throw new Error('The account changed. Sign in again.');
  }
  cloud.account = result.account;
  townStorage.account(result.account);
  cloud.towns = result.towns;
}
export async function syncNow({ pull = true, retryRejected = false } = {}) {
  if (!cloud.account || cloud.sessionExpired || cloud.busy || !service) return;
  await waitForSyncIdle();
  if (!cloud.account || cloud.sessionExpired || cloud.busy || !service) return;
  cloud.busy = true;
  cloud.status = 'syncing';
  cloud.error = '';
  try {
    retrySave();
    if (retryRejected) {
      const meta = townStorage.activeMeta();
      if (meta?.owner === cloud.account.id)
        await townStorage.mutateAsync(meta.id, meta.owner, (r) => {
          r.meta.uploadError = null;
        });
    }
    if (!cloud.csrf) await refreshAccount();
    await service.sync({ pull });
    updateSaveStatus();
    return true;
  } catch (error) {
    updateSaveStatus();
    if (cloud.account && !cloud.sessionExpired && !townStorage.activeMeta()?.uploadError)
      cloud.status = 'offline';
    cloud.error = error.message;
    return false;
  } finally {
    cloud.busy = false;
    cloud.storageVersion++;
  }
}
// Resolves after a whole sync that began after this call, or after `limit` milliseconds. A sync
// already running may have read the cloud too early, and another one may win the turn.
export async function freshSync(limit) {
  let late = false,
    stop = () => {};
  const idle = () =>
    new Promise((resolve) => {
      stop = watch(
        () => cloud.busy,
        (busy) => busy || resolve(),
        { flush: 'sync', immediate: true },
      );
    });
  const run = async () => {
    do {
      await idle();
      stop();
    } while (!late && (await syncNow()) === undefined && cloud.busy);
  };
  let timer;
  await Promise.race([run(), new Promise((resolve) => (timer = setTimeout(resolve, limit)))]);
  late = true;
  clearTimeout(timer);
  stop();
}
export function sendLogin(email) {
  return request('auth/login-link', { email }, 'POST', true);
}
export async function confirmLogin(link) {
  const token = link.includes('#login=') ? link.split('#login=')[1] : link.trim();
  const result = await request('auth/confirm', { token, native }, 'POST', true);
  epoch++;
  bearer = result.token ?? '';
  cloud.account = result.account;
  cloud.sessionExpired = false;
  townStorage.account(result.account, true);
  sessionGeneration = townStorage.auth().generation;
  await refreshAccount();
  await syncNow();
}
export function disconnect() {
  resetSession();
  cloud.account = null;
  cloud.sessionExpired = false;
  cloud.towns = [];
  cloud.status = 'local';
  townStorage.logout();
  cloud.storageVersion++;
}
// `storeTown` throws while the open town holds progress this device cannot store: a puzzle may
// have been won while the server answered. That town then stays, with its session over.
export async function logout(all = false, storeTown = () => {}) {
  // Revocation must succeed before claiming the server session is signed out.
  await request(all ? 'auth/revoke-all' : 'auth/logout', {});
  try {
    storeTown();
  } catch (error) {
    expireSession();
    throw error;
  }
  disconnect();
}
const rejectedCreation = (error) =>
  [413, 422].includes(error.status) ||
  (error.status === 409 && ['name_taken', 'slots_full'].includes(error.data?.code));
function townName(name) {
  name = name.normalize('NFKC').trim().replace(/ +/g, ' ');
  if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} '’-]{2,23}$/u.test(name))
    throw new Error('Use 3–24 letters, numbers, spaces, apostrophes or hyphens for the town name.');
  return name;
}
// Until the outcome is known, a retry keeps the original UUID and exact request.
export async function createAccountTown(name, profile) {
  const owner = cloud.account?.id;
  if (!owner) throw new Error('Sign in to save this town.');
  return townCoordinator.run(`account-creation:${owner}`, async () => {
    const previous = townStorage.state()?.creation;
    const body =
      previous?.owner === owner
        ? previous.body
        : {
            townId: crypto.randomUUID(),
            name: townName(name),
            baseRevision: 0,
            uploadId: crypto.randomUUID(),
            profile: prepareIntegritySnapshot(profile),
          };
    townStorage.creation({ owner, body });
    let result;
    try {
      result = await request('towns', body);
    } catch (error) {
      if (error.status === 409 && error.data?.code === 'town_exists') {
        // A later save may have replaced the creation receipt after its reply was lost.
        // This endpoint still checks authenticated ownership of the original UUID.
        try {
          result = await request(`towns/${body.townId}`);
        } catch (lookup) {
          if (lookup.status === 404) townStorage.creation(null);
          throw lookup;
        }
      } else {
        if (rejectedCreation(error)) townStorage.creation(null);
        throw error;
      }
    }
    // Cache the accepted snapshot before forgetting a lost-response receipt.
    await cacheTown(result);
    await refreshAccount();
    townStorage.creation(null);
    return result;
  });
}
export async function attachLocal(name) {
  if (!cloud.account) throw new Error('Sign in to save this town.');
  const local = townStorage.active(),
    owner = cloud.account.id;
  if (local.meta.owner) throw new Error('This town is already attached to an account.');
  await townCoordinator.run(townStorage.selectedKey(), () =>
    townCoordinator.run(townKey(local.meta.id, owner), async () => {
      const known = cloud.towns.find((t) => t.townId === local.meta.id);
      if (known)
        throw new Error(
          'This town is already on your account. Open it from your town list; your local town is kept.',
        );
      // This save-level retry is durable, including an acknowledgment lost during attachment.
      const saved = local.meta.attachment;
      const body = saved
        ? saved.body
        : {
            townId: local.meta.id,
            name: townName(name),
            baseRevision: 0,
            uploadId: crypto.randomUUID(),
            profile: prepareIntegritySnapshot(local.profile),
          };
      const sequence = saved?.body === body ? saved.sequence : local.meta.sequence;
      townStorage.attachment(body, sequence);
      let result;
      try {
        result = await request('towns', body);
      } catch (error) {
        if (rejectedCreation(error)) townStorage.attachment(null);
        throw error;
      }
      townStorage.attach(result, owner, sequence);
    }),
  );
  await refreshAccount();
  await syncNow();
}
export async function reviewRecovery(id, recoveryId) {
  try {
    return await service.reviewRecovery(id, recoveryId);
  } finally {
    cloud.storageVersion++;
    updateSaveStatus();
  }
}
export async function overwriteRecovery(id, review) {
  try {
    await service.overwriteRecovery(id, review);
  } finally {
    cloud.storageVersion++;
    updateSaveStatus();
  }
}

export async function restoreSave(id, profile) {
  await service.restore(id, profile);
  cloud.storageVersion++;
}
// Metadata changes use the same per-town queue as uploads and resolutions.
export function townAction(id, operation) {
  const owner = cloud.account?.id;
  return townCoordinator.run(townKey(id, owner), async () => {
    if (!owner || townStorage.auth().account?.id !== owner)
      throw new Error('Sign in to use account town slots.');
    return operation();
  });
}
export async function cacheTown(town) {
  const owner = cloud.account?.id;
  if (townStorage.get(town.townId, owner)) return;
  await townAction(town.townId, async () => {
    if (!townStorage.get(town.townId, owner))
      townStorage.remember(await request(`towns/${town.townId}`), owner);
  });
}

export async function listRecoveries(id) {
  const owner = cloud.account?.id;
  const legacy = townStorage.get(id, owner)?.meta.recovery;
  if (legacy?.profile) {
    await recoveryStore.put(legacyRecovery(legacy, owner, id));
    townStorage.mutate(id, owner, (r) => {
      if (r.meta.recovery?.id !== legacy.id) return false;
      const { profile, ...descriptor } = legacy;
      r.meta.recovery = descriptor;
    });
  }
  return recoveryStore.list(owner, id);
}
export async function getRecovery(id, recoveryId) {
  return recoveryStore.get(recoveryId, cloud.account?.id, id);
}
export async function deleteRecovery(id, recoveryId) {
  return townAction(id, async () => {
    const owner = cloud.account.id;
    await recoveryStore.remove(recoveryId, owner, id);
    const remaining = await recoveryStore.list(owner, id);
    townStorage.mutate(id, owner, (r) => {
      const { profile, ...descriptor } = remaining[0] ?? {};
      r.meta.recovery = remaining.length ? descriptor : null;
      if (!remaining.length) r.meta.desyncNotice = false;
    });
    cloud.storageVersion++;
  });
}
export async function deleteCachedTown(id) {
  return townAction(id, async () => {
    const owner = cloud.account.id;
    if (townStorage.selectedKey() === townKey(id, owner))
      throw new Error('Open another town before removing this device copy.');
    await recoveryStore.clearTown(owner, id);
    townStorage.forget(id, owner);
    cloud.storageVersion++;
  });
}
// Deletes a cloud town at the revision the player reviewed: the town being played
// deletes at its own base revision, any other at the revision its card shows. A device
// copy is kept but marked missing, so it stays playable and is never uploaded again.
export async function deleteAccountTown(town, confirmation) {
  return townAction(town.townId, async () => {
    const owner = cloud.account.id;
    const selected = townStorage.selectedKey() === townKey(town.townId, owner);
    const baseRevision = selected
      ? townStorage.get(town.townId, owner).meta.baseRevision
      : town.revision;
    try {
      await request(`towns/${town.townId}`, { baseRevision, confirmation }, 'DELETE');
    } catch (error) {
      // The town changed elsewhere: show its latest card before another attempt.
      if (error.status === 409) await refreshAccount().catch(() => {});
      throw error;
    }
    townStorage.mutate(town.townId, owner, (r) => {
      r.meta.missing = true;
      r.meta.conflict = null;
    });
    cloud.storageVersion++;
    await refreshAccount();
  });
}
export async function deleteAccount(confirmation) {
  const owner = cloud.account.id;
  await request('account', { confirmation }, 'DELETE');
  // Explicit account deletion removes this device's caches, unlike expiry/logout.
  disconnect(); // Fence other tabs and in-flight replies before removing their cached records.
  townStorage.clearAccountCache(owner);
  try {
    await recoveryStore.clearOwner(owner);
  } catch (error) {
    throw new Error(
      'The account was deleted, but browser backup cleanup failed. Clear this site’s storage to remove the remaining local backups.',
      { cause: error },
    );
  }
}
function saveStatusOf(meta) {
  if (!cloud.account || meta?.owner !== cloud.account.id) return 'local';
  if (cloud.sessionExpired) return 'expired';
  if (uploadBlocked(meta)) return 'blocked';
  if (meta.conflict) return 'conflict';
  if (meta.missing) return 'missing';
  return meta.dirty || meta.pending ? 'pending' : 'saved';
}
export function updateSaveStatus() {
  cloud.status = saveStatusOf(townStorage.activeMeta());
}
