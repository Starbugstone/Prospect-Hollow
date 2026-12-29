import { attachmentAttempt, attachmentAttempts } from './attachmentAttempts';
import { reactive, watch } from 'vue';
import { Capacitor } from '@capacitor/core';
import { expiredGeneration, townStorage, townKey } from './townStorage';
import { townCoordinator } from './townCoordinator';
import { createSyncService, legacyRecovery, tooLate, uploadBlocked } from './syncService';
import { recoveryStore } from './recoveryStore';
import { prepareIntegritySnapshot } from './saveIntegrity';
import { backgroundJson } from './backgroundJson';
import { waitForSyncIdle } from './syncIdle';
import { fetchCloudReply } from './backgroundTransport';
import { problemFrench } from '../i18n';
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
  // Goes up whenever somebody signs in or out, here or in another tab. What one player left
  // open, such as a sign-in link, is good only for the number it was opened under.
  session: 0,
});
// Remembers the session stored for every tab as the one this tab follows.
function followSession() {
  const { generation } = townStorage.auth();
  // When the very session of this tab ends by itself, the same player is still there.
  const ended = cloud.account && generation === expiredGeneration(sessionGeneration ?? '');
  if (generation !== sessionGeneration && !ended) cloud.session++;
  sessionGeneration = generation;
}
const accountChanged = () => new Error('The account changed. Sign in again.');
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
  followSession();
  cloud.storageVersion++;
}
// A signed-in request belongs to one account: `account`, the one a page shows, or this tab's.
// Another tab may have signed in to a different one since, and the browser's session is then
// that account's. The request is refused here when the stored account says so, and by the
// server, which reads the account's name in the header, when this tab cannot know yet. The
// app has a session of its own, so it sends no header.
// `late()`: nobody waits for this answer any more, so it is not sent.
export async function request(
  path,
  body,
  method = body === undefined ? 'GET' : 'POST',
  authentication = false,
  account = null,
  late = null,
) {
  if (cloud.sessionExpired && !authentication)
    throw new Error('Sign in again to resume cloud saving. Your town stays playable offline.');
  if (!cloud.account && !authentication) throw new Error('Sign in to use cloud features.');
  const owner = account ?? (authentication ? null : cloud.account.id);
  leaveIfReplaced(owner);
  if (owner && cloud.account?.id !== owner) throw accountChanged();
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
  const generation = epoch,
    storedGeneration = storedAuth();
  const townId = path.match(/^towns\/([^/]+)/)?.[1] ?? (path === 'towns' ? body?.townId : null);
  if (!authentication) await waitForSyncIdle();
  const serialized = body === undefined ? undefined : await backgroundJson.stringify(body);
  const checkAccount = () => {
    if (generation === epoch && storedGeneration === storedAuth()) return;
    leaveIfReplaced(owner);
    throw new Error('The account changed while this request was in progress.');
  };
  checkAccount();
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
      ...(owner && !native ? { 'X-Account-Id': owner } : {}),
      ...(native && bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    ...(body === undefined ? {} : { body: serialized }),
  };
  // Network delivery/decoding also stays off the rendering thread for big saves.
  // Session and town identity checks remain on the owning tab.
  problemFrench();
  if (late?.()) throw tooLate();
  const response = await backgroundJson
    .run('fetchText', { url, options }, () => fetchCloudReply({ url, options }))
    .catch((cause) => {
      if (cause?.workerStopped) throw cause;
      // Offline or timed out: each browser words this differently, in its own language.
      throw new Error('The server could not be reached. Check your connection and try again.', {
        cause,
      });
    });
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
          : 'Cloud saving failed. Your local progress is kept.',
    };
  });
  checkAccount();
  if (
    townId &&
    (data.townId ?? data.cloud?.townId) &&
    (data.townId ?? data.cloud?.townId) !== townId
  )
    throw new Error('The server returned a different town. Your local save has been kept.');
  if (townId && !authentication) noticeCloudCopy(townId, owner, path, method, response, data);
  if (!response.ok) {
    if (response.status === 401 && !authentication) expireSession();
    // Nothing here can work until the player signs in, so the pages of this account close.
    if (response.status === 409 && data.code === 'account_changed') leaveAccount();
    const error = new Error(data.error ?? 'Cloud save unavailable. Your local progress is safe.');
    error.status = response.status;
    error.data = data;
    throw error;
  }
  if (data.csrf) cloud.csrf = data.csrf;
  if (!authentication) rememberDistinctions(data.distinctions);
  return data;
}
// A request from a page that shows one account, which this tab may have left meanwhile.
export async function accountRequest(account, path, body, method) {
  if (!account) throw accountChanged();
  return request(path, body, method, false, account);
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
// Whether the stored save is all there is of a town, as the open game reports it.
let storedInFull = () => true;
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
/** Whether another tab signed in or out, also to the same account, since this one looked. */
export function missedSession() {
  try {
    return townStorage.auth().generation !== sessionGeneration;
  } catch {
    return false; // Without readable storage there is no account to follow.
  }
}
export function configureSync(options) {
  storedInFull = options.canApply ?? (() => true);
  retrySave = options.retrySave ?? (() => {});
  cloudRead = options.cloudRead ?? (() => {});
  const stored = townStorage.auth().account;
  if (stored?.id !== cloud.account?.id || sessionGeneration !== townStorage.auth().generation) {
    resetSession();
    cloud.towns = [];
    cloud.error = '';
  }
  followSession();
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
// `account` is the open account that town was loaded for; a share link has none.
export const tapHiddenFind = (id, find, townId, account) =>
  request(`villages/${encodeURIComponent(id)}/${find}`, { townId }, 'POST', true, account);
// One read at a time. With `late()` (see request) it may end unsent; who still needs it asks again.
export function refreshAccount(late) {
  const generation = townStorage.auth().generation;
  if (accountRefresh?.generation === generation) {
    if (!accountRefresh.late || late) return accountRefresh.promise;
    return accountRefresh.promise.catch((error) => {
      if (error.name !== 'TimeoutError' || generation !== townStorage.auth().generation)
        throw error;
      return refreshAccount();
    });
  }
  const promise = fetchAccount(late).finally(() => {
    if (accountRefresh?.promise === promise) accountRefresh = undefined;
  });
  accountRefresh = { generation, promise, late };
  return promise;
}
// A read that started before a change on the server may still show the list without it.
// Waiting for that read, instead of starting another beside it, keeps it from landing last.
// `checkSession` belongs to the change: another account may sign in during that wait.
async function refreshAfterChange(checkSession) {
  checkSession();
  await accountRefresh?.promise.catch(() => {});
  checkSession();
  return refreshAccount();
}
async function fetchAccount(late) {
  if (!cloud.account || cloud.sessionExpired) return;
  const { generation } = townStorage.auth(),
    opened = townStorage.activeMeta();
  const result = await request('account', undefined, 'GET', false, null, late);
  if (generation !== townStorage.auth().generation) throw accountChanged();
  if (result.account.id !== cloud.account.id) {
    // The sign-in that replaced the session is about to store its account, here or in
    // another tab. Writing a sign-out over that record would undo it.
    leaveAccount();
    throw accountChanged();
  }
  cloud.account = result.account;
  townStorage.account(result.account);
  cloud.towns = result.towns;
  if (opened?.missing) findAgain(opened, result.towns);
}
// A town marked missing is not synced any more. When the account lists it after all, the open
// game saves it again. Nothing waits for this: the read may be part of work on the same town.
function findAgain({ id, owner }, towns) {
  if (!towns.some((town) => town.townId === id) || !townCoordinator.owns(townKey(id, owner)))
    return;
  townAction(id, () =>
    townStorage.mutateAsync(id, owner, (r) => {
      r.meta.missing = false;
    }),
  ).catch(() => {});
}
// Opening a town that is marked missing asks the account again whether it has the town.
export async function recheckMissingTown() {
  if (cloud.account && !cloud.sessionExpired && townStorage.activeMeta()?.missing)
    await refreshAfterChange(askedBySession());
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
// The wins in this town's older preserved copies join it before it opens (syncService), for at
// most `limit` milliseconds. Without them the town opens as it is, and the next opening tries again.
export async function rescueWins(limit) {
  const meta = townStorage.activeMeta();
  if (!service || !cloud.account || cloud.sessionExpired || meta?.owner !== cloud.account.id)
    return;
  if (!meta.recovery || meta.recovery.id === meta.winsChecked) return;
  let timer,
    late = false;
  const rescue = async () => {
    if (!cloud.csrf) await refreshAccount(() => late);
    if (!late) await service.rescueWins(meta.id, () => late);
  };
  await Promise.race([
    rescue().catch(() => {}),
    new Promise((resolve) => (timer = setTimeout(resolve, limit))),
  ]);
  clearTimeout(timer);
  late = true;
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
  const signIn = ++epoch;
  bearer = result.token ?? '';
  try {
    townStorage.account(result.account, true);
  } catch (cause) {
    // Every request compares this tab's account with the stored one, so none would be sent.
    // Share links act for the browser's session, so it ends here too. Its CSRF token keeps
    // this from ending a later sign-in.
    await request('auth/logout', {}, 'POST', true).catch(() => {});
    // Otherwise the tab follows a later sign-in by now.
    if (signIn === epoch) {
      leaveAccount();
      renewStoredSession();
    }
    throw new Error(
      'This device could not keep you signed in. Free some storage space, then ask for a new sign-in link.',
      { cause },
    );
  }
  followSession();
  if (cloud.account?.id !== result.account.id) cloud.towns = [];
  cloud.account = result.account;
  cloud.sessionExpired = false;
  await refreshAccount();
  await syncNow();
}
// Only this tab stops using the account; the account stored for every tab stays, and
// `missedSession` keeps this one out of it until another session is stored.
function leaveAccount() {
  resetSession();
  cloud.session++;
  cloud.account = null;
  cloud.sessionExpired = false;
  cloud.towns = [];
  cloud.status = 'local';
  cloud.storageVersion++;
}
// Other tabs may hold what the last player left open, and would not learn of this sign-in. The
// stored account and its towns stay, so the record does not grow and fits a full device.
function renewStoredSession() {
  if (missedSession()) return;
  try {
    townStorage.renewSession();
    followSession();
  } catch {
    // Not even that fits: only on a device that never stored a session.
  }
}
// Another tab signed out or in to a different account, which this tab may not have heard: it
// stops showing `owner`. The session it last followed stays, so it still follows the new one.
function leaveIfReplaced(owner) {
  if (owner && cloud.account?.id === owner && townStorage.auth().account?.id !== owner)
    leaveAccount();
}
// The player signed out or deleted the account: every tab leaves it.
export function disconnect() {
  leaveAccount();
  townStorage.logout();
  followSession();
}
// `storeTown` throws while the open town holds progress this device cannot store: a puzzle may
// have been won while the server answered. That town then stays, with its session over.
export async function logout(account, all = false, storeTown = () => {}) {
  // Revocation must succeed before claiming the server session is signed out.
  await accountRequest(account, all ? 'auth/revoke-all' : 'auth/logout', {});
  try {
    storeTown();
  } catch (error) {
    expireSession();
    throw error;
  }
  disconnect();
}
// Work that waited for a lock belongs to the session that asked for it: another account may
// have signed in since, here or in another tab.
function askedBySession() {
  const asked = epoch,
    owner = cloud.account?.id,
    generation = townStorage.auth().generation;
  return () => {
    // This tab may not know yet that another one signed in to a different account.
    const { account, generation: current } = townStorage.auth();
    if (asked !== epoch || generation !== current || account?.id !== owner) throw accountChanged();
  };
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
// The selected town with all its progress. While something was awaited it may have been
// played, or another town opened, and that one must never be saved over.
function storedTown(key, id) {
  if (townStorage.selectedKey() !== key || townStorage.active()?.meta.id !== id)
    throw new Error('The selected town changed.');
  retrySave();
  if (!storedInFull(id))
    throw new Error('Your progress is not saving. Keep this page open to continue.');
  return townStorage.active();
}
// Until the outcome is known, a retry keeps the original UUID and exact request.
// `profile` is a save, or a function that reads it once the request's turn has come.
export async function createAccountTown(name, profile) {
  const owner = cloud.account?.id;
  if (!owner) throw new Error('Sign in to save this town.');
  const checkSession = askedBySession();
  return townCoordinator.run(`account-creation:${owner}`, async () => {
    checkSession();
    const previous = townStorage.state()?.creation;
    const body =
      previous?.owner === owner
        ? previous.body
        : {
            townId: crypto.randomUUID(),
            name: townName(name),
            baseRevision: 0,
            uploadId: crypto.randomUUID(),
            profile: prepareIntegritySnapshot(typeof profile === 'function' ? profile() : profile),
          };
    townStorage.creation({ owner, body }, owner);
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
          if (lookup.status === 404) townStorage.creation(null, owner);
          throw lookup;
        }
      } else {
        if (rejectedCreation(error)) townStorage.creation(null, owner);
        throw error;
      }
    }
    // Cache the accepted snapshot before forgetting a lost-response receipt.
    await cacheTown(result);
    await refreshAfterChange(checkSession);
    // The creation is kept per account: another one's must not be forgotten instead.
    checkSession();
    townStorage.creation(null, owner);
    return result;
  });
}
/** A check that the town selected now still is, with all its progress stored; returns it. */
export function selectedTownCheck() {
  const key = townStorage.selectedKey(),
    { id } = townStorage.activeMeta();
  return () => storedTown(key, id);
}
/** Saves the progress of the selected town as a new account town. */
export async function copySelectedTown(name, check = selectedTownCheck()) {
  const town = await createAccountTown(name, () => check().profile);
  // Opening the copy leaves this town, so its latest progress must be stored by then too.
  check();
  return town;
}
export async function attachLocal(name) {
  if (!cloud.account) throw new Error('Sign in to save this town.');
  const { id, owner: attached } = townStorage.active().meta,
    owner = cloud.account.id,
    key = townStorage.selectedKey();
  if (attached) throw new Error('This town is already attached to an account.');
  const checkSession = askedBySession();
  // Whether the account may hold this town now, while its list here does not show it yet.
  let listStale = false;
  const attaching = townCoordinator.run(key, () =>
    townCoordinator.run(townKey(id, owner), async () => {
      checkSession();
      const local = storedTown(key, id);
      // This save-level retry is durable, including an acknowledgment lost during attachment.
      // Another account never repeats it: the name and the progress were that player's choice.
      const saved = attachmentAttempt(local.meta, owner);
      const unfinished = attachmentAttempts(local.meta).filter((other) => other.owner !== owner);
      const known = cloud.towns.find((t) => t.townId === id);
      if (known && (!saved || townStorage.get(id, owner)))
        throw new Error(
          'This town is already on your account. Open it from your town list; your local town is kept.',
        );
      const body = saved
        ? saved.body
        : {
            townId: id,
            name: townName(name),
            baseRevision: 0,
            uploadId: crypto.randomUUID(),
            profile: prepareIntegritySnapshot(local.profile),
          };
      const sequence = saved?.body === body ? saved.sequence : local.meta.sequence;
      townStorage.attachment(body, sequence, owner, unfinished);
      // A reset or an import drops the attempt, even when it brings back the same town.
      const pending = () =>
        townStorage.selectedKey() === key &&
        townStorage.active()?.meta.attachment?.body.uploadId === body.uploadId;
      let result;
      try {
        result = await request('towns', body);
        listStale = true;
      } catch (error) {
        // A newer save of this town replaced the attempt, so repeating it can never work.
        listStale = error.data?.code === 'town_exists';
        // Another account's attempt is still that player's to finish.
        const refused = rejectedCreation(error) || listStale;
        if (refused && pending()) townStorage.attachment(null, null, null, unfinished);
        throw error;
      }
      // Progress the device could not store during the request must not be left behind. The
      // stored attempt stays, so trying again finishes it.
      checkSession();
      storedTown(key, id);
      if (!pending()) throw new Error('The selected town changed.');
      townStorage.attach(result, owner, sequence);
    }),
  );
  try {
    await attaching;
  } catch (error) {
    // A failed refresh must not replace the reason the player is told.
    if (listStale) await refreshAfterChange(checkSession).catch(() => {});
    throw error;
  }
  await refreshAfterChange(checkSession);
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

export async function restoreSave(id, profile, review) {
  await service.restore(id, profile, review);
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
    const owner = cloud.account.id,
      checkSession = askedBySession();
    const selected = townStorage.selectedKey() === townKey(town.townId, owner);
    const baseRevision = selected
      ? townStorage.get(town.townId, owner).meta.baseRevision
      : town.revision;
    try {
      await request(`towns/${town.townId}`, { baseRevision, confirmation }, 'DELETE');
    } catch (error) {
      // The town changed elsewhere: show its latest card before another attempt.
      if (error.status === 409) await refreshAfterChange(checkSession).catch(() => {});
      throw error;
    }
    townStorage.mutate(town.townId, owner, (r) => {
      r.meta.missing = true;
      r.meta.conflict = null;
    });
    cloud.storageVersion++;
    await refreshAfterChange(checkSession);
  });
}
export async function deleteAccount(owner, confirmation) {
  await accountRequest(owner, 'account', { confirmation }, 'DELETE');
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
