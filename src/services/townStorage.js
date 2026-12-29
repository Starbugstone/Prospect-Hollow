// Each town is an atomic save + outbox record. Selection belongs to this tab;
// account identity is shared, but gameplay never rewrites another town's record.
import { acknowledgeIntegrity, compactGuestIntegrity, mergeIntegrity } from './saveIntegrity';
import { jsonCopy } from './jsonCopy';
import { backgroundJson, yieldToBrowser } from './backgroundJson';
import { waitForSyncIdle } from './syncIdle';
import { SAVE_SCHEMA_VERSION } from '../data/saveFormat';
// Names the session that expired, in the same length: a full device can still store it.
export const expiredGeneration = (generation) => `~${generation.slice(1)}`;
export const SAVE_KEY = 'crystal-cascade-profile-v3';
export const TOWN_CHANGED = 'prospect-town-save-changed';
const profileOf = ({ _cloud, ...profile }) => profile;
// Advancing an idle income checkpoint alone is not new player progress. A changed
// stored balance or fractional earning still makes the snapshot dirty.
export const progressKey = (profile, { includeIncomeCheckpoint = false } = {}) =>
  JSON.stringify(
    {
      ...profile,
      // Acknowledging receipts is transport bookkeeping, not new gameplay.
      integrity: undefined,
      // So is the server's list of honours it verified: the game never keeps it, and its
      // next save would otherwise read as progress made on this device.
      honours: profile.honours ? { ...profile.honours, verified: undefined } : undefined,
      town: profile.town
        ? {
            ...profile.town,
            income: profile.town.income
              ? {
                  ...profile.town.income,
                  at: includeIncomeCheckpoint ? profile.town.income.at : null,
                }
              : undefined,
          }
        : undefined,
    },
    // Loading normalizes object key order. That must not look like new gameplay
    // to either cloud synchronization or another tab's renderer.
    (_, value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
      // A null prototype keeps a saved "__proto__" key as ordinary data.
      const sorted = Object.create(null);
      for (const key of Object.keys(value).sort()) sorted[key] = value[key];
      return sorted;
    },
  );
// Everything a puzzle can pay for or spend. Only the saloon's income moves without the player,
// and honours are worth nothing here beyond what they count.
const paidKey = (profile) =>
  progressKey({
    ...profile,
    honours: profile.honours?.counts,
    town: profile.town && { ...profile.town, income: undefined },
  });
// Account towns only accept their own backups; the import screens show this as written.
export const OTHER_TOWN_BACKUP =
  'This backup belongs to another town. Sign out to load it into the local slot, then attach it to an available account slot.';
const freshMeta = (name = 'My town') => ({
  id: crypto.randomUUID(),
  name,
  owner: null,
  baseRevision: 0,
  dirty: true,
  sequence: 0,
  updatedAt: Date.now(),
  pending: null,
  conflict: null,
});
export const ACCOUNT_KEY = 'prospect-account-v2';
// Every account town key starts with its owner's prefix.
const ownerPrefix = (owner) => `prospect-town-v2:${owner}:`;
const SELECTION_KEY = 'prospect-selected-town-v2';
const PREFERRED_PREFIX = 'prospect-preferred-town-v2:';
const CREATION_PREFIX = 'prospect-creation-v2:';
export const townKey = (id, owner) => (owner ? `${ownerPrefix(owner)}${id}` : SAVE_KEY);
// Only ever passed straight to write(), which serializes it; no defensive copy.
const rootOf = (entry) => ({
  ...entry.profile,
  _cloud: { version: 2, active: entry.meta },
});
const entryOf = (root) =>
  root?._cloud ? { profile: profileOf(root), meta: root._cloud.active } : null;
const usesNewerSchema = (root) => root?.schemaVersion > SAVE_SCHEMA_VERSION;
function writableRoot(root) {
  if (usesNewerSchema(root)) throw new Error('This save needs a newer version of the game.');
  return root;
}

// Injectable stores let tests model separate tabs sharing the same durable storage.
export function createTownStorage({
  storage = () => globalThis.localStorage,
  session = () => globalThis.sessionStorage,
  changed = () => globalThis.window?.dispatchEvent(new Event(TOWN_CHANGED)),
} = {}) {
  let fallbackSelection = SAVE_KEY,
    previousStorage,
    // A stored town beside the same progress as this version loads it.
    loaded = null,
    progressCache,
    preparedLoad,
    metadataObservers = 0,
    guard = () => true;
  // Parsed once per stored string: the account record is read by every selection
  // check, and the active town's metadata after every save. Neither is mutated.
  const parsed = new Map();
  // A kept puzzle (puzzleKeeper.js) belongs to the progress it was stored with: a write that
  // changes that progress drops the board, so the same move can never pay twice. An update
  // that only rewrites the town, for a new save format, changes nothing it was worth.
  function dropPaidPuzzle(meta, before, after) {
    if (!meta.handoff?.kept || before === after) return;
    const stored = paidKey(before),
      now = paidKey(after);
    if (stored !== now && !(loaded?.stored === stored && loaded.now === now)) delete meta.handoff;
  }
  function parsedOnce(key, raw, parse) {
    const cached = parsed.get(key);
    if (cached && cached.store === storage() && cached.raw === raw) return cached.value;
    const value = raw ? parse(JSON.parse(raw)) : null;
    parsed.set(key, { store: storage(), raw, value });
    return value;
  }
  function read(key) {
    const raw = storage()?.getItem(key);
    const root = raw ? JSON.parse(raw) : null;
    return root;
  }
  // `current` is the stored string when the caller has just read it.
  function commitRaw(key, serialized, current, meta, root) {
    const updated = current !== serialized;
    // A quota error must leave both durable state and observed metadata unchanged.
    if (updated) storage().setItem(key, serialized);
    if (meta)
      parsed.set(`meta:${key}`, {
        store: storage(),
        raw: serialized,
        value: Object.freeze({ ...meta }),
      });
    if (updated) {
      if (root) preparedLoad = { store: storage(), key, raw: serialized, root };
      changed();
    }
    return serialized;
  }
  function write(key, value, current = storage()?.getItem(key), meta) {
    if (!storage()) throw new Error('Local storage is unavailable.');
    const serialized = JSON.stringify(value);
    return commitRaw(key, serialized, current, meta);
  }
  const accountOf = () =>
    parsedOnce(ACCOUNT_KEY, storage()?.getItem(ACCOUNT_KEY) ?? null, (root) => root?.account);
  function selected() {
    if (previousStorage !== storage()) {
      previousStorage = storage();
      fallbackSelection = SAVE_KEY;
    }
    const selectedKey = session()?.getItem(SELECTION_KEY) ?? fallbackSelection;
    const account = accountOf();
    return account && selectedKey.startsWith(ownerPrefix(account.id)) ? selectedKey : SAVE_KEY;
  }
  function rememberPreference(id, owner) {
    // This is only a default for new tabs, never a save or an ownership record.
    // A full store must not prevent opening an already cached town.
    try {
      write(`${PREFERRED_PREFIX}${owner}`, id);
    } catch {
      /* Optional preference. */
    }
  }
  function selectKey(key) {
    // Commit selection before notifying the view; a failed session write must not
    // leave the game saving into a town different from the displayed one.
    session()?.setItem(SELECTION_KEY, key);
    fallbackSelection = key;
    previousStorage = storage();
    changed();
  }
  function assertWrite(key = selected()) {
    if (!guard(key)) throw new Error('This town is open in another tab.');
  }
  function activeRoot() {
    return read(selected());
  }
  function persist(entry, key = selected(), current) {
    assertWrite(key);
    const store = () =>
      write(
        key,
        rootOf(entry),
        current === undefined ? storage()?.getItem(key) : current,
        entry.meta,
      );
    try {
      return store();
    } catch (error) {
      // A kept puzzle never stands in the way of a save.
      if (!entry.meta.handoff?.kept) throw error;
      delete entry.meta.handoff;
      return store();
    }
  }
  const api = {
    // Run once under the browser migration lock before mounting the application.
    // The original combined save is replaced LAST, so a quota error or closed tab
    // leaves it recoverable. Retrying never overwrites an already migrated town.
    initialize() {
      const root = read(SAVE_KEY);
      // Leave newer saves untouched so localProfile can open them read-only.
      if (!root || usesNewerSchema(root) || root._cloud?.version === 2) return;
      const legacy = root._cloud;
      if (!legacy) return;
      const current = entryOf(root);
      const slots = { ...legacy.slots };
      if (current.meta.owner) slots[`${current.meta.owner}:${current.meta.id}`] = current;
      for (const entry of Object.values(slots)) {
        const key = townKey(entry.meta.id, entry.meta.owner);
        if (!read(key)) write(key, rootOf(entry));
      }
      if (!read(ACCOUNT_KEY))
        write(ACCOUNT_KEY, { account: legacy.account, generation: crypto.randomUUID() });
      if (legacy.creation) write(`${CREATION_PREFIX}${legacy.creation.owner}`, legacy.creation);
      if (current.meta.owner) {
        rememberPreference(current.meta.id, current.meta.owner);
        selectKey(townKey(current.meta.id, current.meta.owner));
      }
      const local = current.meta.owner ? legacy.local : current;
      write(SAVE_KEY, rootOf(local ?? { profile: {}, meta: freshMeta() }));
    },
    setWriteGuard(next) {
      guard = next;
    },
    canWrite() {
      return guard(selected());
    },
    handoff(snapshot) {
      const entry = this.active();
      if (snapshot === undefined) return entry?.meta.handoff ?? null;
      if (snapshot === null) delete entry.meta.handoff;
      else entry.meta.handoff = jsonCopy(snapshot);
      persist(entry);
    },
    // What the stored town became when this version loaded it, before anything was played: the
    // first save after an update must not cost the player a waiting puzzle.
    noteLoaded(profile) {
      const stored = paidKey(this.active().profile);
      loaded = { stored, now: paidKey(profile) };
    },
    selectedKey: selected,
    hasSelection() {
      return session()?.getItem(SELECTION_KEY) != null || fallbackSelection !== SAVE_KEY;
    },
    pinSelection() {
      selectKey(selected());
    },
    preferredTown(owner) {
      let preferred;
      try {
        preferred = read(`${PREFERRED_PREFIX}${owner}`);
      } catch {
        /* A damaged optional preference must not prevent opening valid saves. */
      }
      const known = preferred ? this.get(preferred, owner) : null;
      if (known && !known.meta.missing) return known;
      return this.records(owner).find((entry) => !entry.meta.missing) ?? null;
    },
    auth() {
      return read(ACCOUNT_KEY) ?? { account: null, generation: null };
    },
    load() {
      // A worker commit already owns a detached parsed snapshot. Consume it once
      // for a sync reload; later loads still return independently parsed data.
      const cached = preparedLoad;
      preparedLoad = null;
      if (
        cached &&
        cached.store === storage() &&
        cached.key === selected() &&
        cached.raw === storage()?.getItem(cached.key)
      )
        return cached.root;
      return activeRoot();
    },
    ensure(profile) {
      const root = writableRoot(activeRoot());
      if (!root?._cloud) persist({ profile: root ?? profile, meta: freshMeta() });
      return this.state();
    },
    state() {
      const active = this.active();
      return active
        ? {
            version: 2,
            active: active.meta,
            account: this.auth().account,
            creation: read(`${CREATION_PREFIX}${this.auth().account?.id}`),
          }
        : null;
    },
    active() {
      return entryOf(activeRoot());
    },
    // Browser storage events invalidate this cache for other writers. Without an
    // observer (headless/injected stores), continue comparing the durable string.
    observeMetadata(target = globalThis.window) {
      if (!target?.addEventListener) return () => {};
      metadataObservers++;
      const invalidate = ({ key }) => {
        if (key == null) parsed.clear();
        else parsed.delete(`meta:${key}`);
      };
      target.addEventListener('storage', invalidate);
      return () => {
        metadataObservers--;
        target.removeEventListener('storage', invalidate);
      };
    },
    // Read-only metadata of the selected town, for status displays and routing.
    activeMeta() {
      const key = selected();
      const cached = parsed.get(`meta:${key}`);
      if (metadataObservers && cached?.store === storage()) return cached.value;
      return parsedOnce(`meta:${key}`, storage()?.getItem(key) ?? null, (root) => {
        const entry = entryOf(root);
        return entry ? Object.freeze({ ...entry.meta }) : null;
      });
    },
    get(id, owner) {
      return entryOf(read(townKey(id, owner)));
    },
    async getAsync(id, owner) {
      const raw = storage()?.getItem(townKey(id, owner));
      return raw ? entryOf(await backgroundJson.parse(raw)) : null;
    },
    // Serialization yields to rendering. Re-read after every yield: a gameplay
    // save or another tab must never be overwritten by an older worker result.
    // `allowed` is asked last, with nothing awaited before the write: a refusal decides again.
    async mutateAsync(id, owner, operation, allowed = () => true) {
      const key = townKey(id, owner),
        generation = this.auth().generation;
      const owned = () =>
        this.auth().account?.id === owner && this.auth().generation === generation;
      for (;;) {
        if (!owned()) return false;
        const store = storage(),
          raw = store?.getItem(key);
        if (!raw) return false;
        const next = entryOf(await backgroundJson.parse(raw));
        if (!next || usesNewerSchema(next.profile)) return false;
        if (store !== storage()) {
          await yieldToBrowser();
          continue;
        }
        if (!owned()) return false;
        assertWrite(key);
        const before = next.meta.handoff?.kept ? jsonCopy(next.profile) : next.profile;
        if (operation(next) === false) {
          // A no-op must also be evaluated against current gameplay. Successful
          // operations need only the final comparison, after all worker yields.
          if (store.getItem(key) !== raw) {
            await yieldToBrowser();
            continue;
          }
          return false;
        }
        dropPaidPuzzle(next.meta, before, next.profile);
        const root = rootOf(next);
        const serialized = await backgroundJson.stringify(root);
        await waitForSyncIdle();
        if (!owned()) return false;
        if (store !== storage() || store.getItem(key) !== raw || !allowed()) {
          await yieldToBrowser();
          continue;
        }
        assertWrite(key);
        try {
          commitRaw(key, serialized, raw, next.meta, root);
        } catch (error) {
          if (!next.meta.handoff?.kept) throw error;
          persist(next, key, raw);
        }
        return true;
      }
    },
    records(owner) {
      const result = [];
      const store = storage();
      for (let i = 0; i < (store?.length ?? 0); i++) {
        const key = store.key(i);
        if (key?.startsWith(ownerPrefix(owner))) {
          const entry = entryOf(read(key));
          if (entry) result.push(entry);
        }
      }
      return result;
    },
    save(profile, expectedId = null, onStoredIntegrity = null) {
      const key = selected(),
        store = storage(),
        raw = store?.getItem(key);
      const root = writableRoot(raw ? JSON.parse(raw) : null);
      const entry = entryOf(root) ?? { profile: {}, meta: freshMeta() };
      if (expectedId && entry.meta.id !== expectedId) throw new Error('The selected town changed.');
      // Snapshot mutable gameplay once. persist() serializes the immutable journal
      // synchronously, so another copy needlessly walks every offline receipt.
      const { integrity, ...gameplay } = profile;
      const next = jsonCopy(gameplay);
      if (integrity !== undefined)
        next.integrity = mergeIntegrity(integrity, entry.profile.integrity);
      // An attachment in flight is acknowledged against its uploaded journal.
      if (next.integrity !== undefined && key === SAVE_KEY && !entry.meta.attachment)
        next.integrity = compactGuestIntegrity(next.integrity, next);
      const previousKey =
        progressCache?.store === store && progressCache.key === key && progressCache.raw === raw
          ? progressCache.progress
          : progressKey(entry.profile);
      const nextKey = progressKey(next);
      if (previousKey !== nextKey) {
        entry.meta = {
          ...entry.meta,
          dirty: true,
          sequence: entry.meta.sequence + 1,
          updatedAt: Date.now(),
        };
      }
      dropPaidPuzzle(entry.meta, entry.profile, next);
      entry.profile = next;
      const serialized = persist(entry, key, raw ?? null);
      // Exact serialized-record matching invalidates this cache after any other writer.
      progressCache = { store, key, raw: serialized, progress: nextKey };
      onStoredIntegrity?.(next.integrity);
      return entry.meta;
    },
    account(account, newSession = false) {
      const previous = this.auth();
      write(ACCOUNT_KEY, {
        account,
        expired: newSession ? false : previous.expired === true,
        generation:
          newSession || account?.id !== previous.account?.id
            ? crypto.randomUUID()
            : previous.generation,
      });
    },
    expireSession() {
      const auth = this.auth();
      if (!auth.account || auth.expired) return;
      write(ACCOUNT_KEY, {
        ...auth,
        expired: true,
        generation: expiredGeneration(auth.generation),
      });
    },
    // Somebody was signed in whose session could not be stored: other tabs notice this much.
    renewSession() {
      write(ACCOUNT_KEY, { ...this.auth(), generation: crypto.randomUUID() });
    },
    forget(id, owner) {
      const key = townKey(id, owner);
      if (!owner || this.auth().account?.id !== owner)
        throw new Error('Sign in to use account town slots.');
      if (selected() === key)
        throw new Error('Open another town before removing this device copy.');
      assertWrite(key);
      storage().removeItem(key);
      changed();
    },
    clearAccountCache(owner) {
      const keys = [];
      for (let i = 0; i < (storage()?.length ?? 0); i++) {
        const key = storage().key(i);
        if (
          key.startsWith(ownerPrefix(owner)) ||
          key === `${PREFERRED_PREFIX}${owner}` ||
          key === `${CREATION_PREFIX}${owner}`
        )
          keys.push(key);
      }
      for (const key of keys) storage().removeItem(key);
      changed();
    },
    logout() {
      this.account(null, true);
      selectKey(SAVE_KEY);
    },
    select(id, owner) {
      if (!owner || this.auth().account?.id !== owner)
        throw new Error('Sign in to use account town slots.');
      if (!this.get(id, owner)) throw new Error('Download this town before opening it.');
      rememberPreference(id, owner);
      selectKey(townKey(id, owner));
    },
    remember(cloud, owner) {
      if (this.get(cloud.townId, owner)) return;
      persist(
        {
          profile: cloud.profile,
          meta: {
            ...freshMeta(cloud.name),
            id: cloud.townId,
            owner,
            baseRevision: cloud.revision,
            dirty: false,
            cloudAt: cloud.updatedAt,
            isPublic: cloud.isPublic,
            publicId: cloud.publicId,
          },
        },
        townKey(cloud.townId, owner),
      );
    },
    attach(cloud, owner, sequence) {
      if (this.get(cloud.townId, owner))
        throw new Error(
          'This town is already on your account. Open it from your town list; your local town is kept.',
        );
      const current = this.active();
      if (current?.meta.id !== cloud.townId || this.auth().account?.id !== owner)
        throw new Error('The selected town changed. Sign in again to recover the attached copy.');
      assertWrite();
      const attachedProfile = current.profile.integrity
        ? {
            ...current.profile,
            integrity: acknowledgeIntegrity(current.profile.integrity, cloud.integrity),
          }
        : current.profile;
      persist(
        {
          profile: attachedProfile,
          meta: {
            ...current.meta,
            owner,
            name: cloud.name,
            baseRevision: cloud.revision,
            dirty: current.meta.sequence !== sequence,
            cloudAt: cloud.updatedAt,
            pending: null,
            attachment: null,
            isPublic: cloud.isPublic,
            publicId: cloud.publicId,
          },
        },
        townKey(cloud.townId, owner),
      );
      // The account copy now owns retries; the retained guest copy needs no duplicate request.
      // It shares the sealed journal, so it keeps its receipts for a later restore.
      persist({ profile: attachedProfile, meta: { ...current.meta, attachment: null } }, SAVE_KEY);
      rememberPreference(cloud.townId, owner);
      selectKey(townKey(cloud.townId, owner));
    },
    mutate(id, owner, operation) {
      if (this.auth().account?.id !== owner) return false;
      const next = this.get(id, owner);
      if (!next || usesNewerSchema(next.profile)) return false;
      assertWrite(townKey(id, owner));
      const before = next.meta.handoff?.kept ? jsonCopy(next.profile) : next.profile;
      if (operation(next) === false) return false;
      dropPaidPuzzle(next.meta, before, next.profile);
      persist(next, townKey(id, owner));
      return true;
    },
    // Kept for the account that asked: another one may have signed in since, in any tab.
    creation(body, owner = this.auth().account?.id) {
      write(`${CREATION_PREFIX}${owner}`, body);
    },
    // `others`: the unfinished attempts of other accounts on this device, latest first.
    attachment(body, sequence, owner, others = []) {
      const current = this.active();
      const [latest, ...rest] = body ? [{ body, sequence, owner }, ...others] : others;
      current.meta.attachment = latest
        ? { ...latest, others: rest.length ? rest : undefined }
        : null;
      persist(current);
    },
    renameLocal(name) {
      const current = this.active();
      if (current.meta.owner) throw new Error('Rename account towns from account settings.');
      current.meta.name = name;
      persist(current);
    },
    reset(profile) {
      if (entryOf(writableRoot(activeRoot()))?.meta.owner)
        throw new Error('Use account town management to create or delete a town.');
      persist({ profile, meta: freshMeta() });
    },
    // Whether import() keeps the selected town's identity, making the backup a restore of
    // the same town. A backup without an identity always does; another town's replaces it.
    keepsIdentity(identity) {
      const id = this.activeMeta()?.id;
      return !!id && (!identity || identity.id === id);
    },
    import(profile, identity) {
      const current = entryOf(writableRoot(activeRoot())) ?? { profile: {}, meta: freshMeta() };
      if (current.meta.owner && identity && identity.id !== current.meta.id)
        throw new Error(OTHER_TOWN_BACKUP);
      if (!current.meta.owner && identity)
        current.meta = { ...freshMeta(identity.name), id: identity.id };
      current.meta = {
        ...current.meta,
        dirty: true,
        sequence: current.meta.sequence + 1,
        pending: null,
        conflict: null,
        attachment: null,
        uploadError: null,
        // Said of the save that is replaced now.
        desyncNotice: false,
        winsKept: false,
        // The import confirmation authorizes restoring this selected snapshot.
        // Keep that intent separate from receipts so normal offline play can continue.
        restoreIntent: current.meta.owner ? crypto.randomUUID() : null,
        updatedAt: Date.now(),
      };
      // A puzzle stored with the replaced save is not one of this save.
      delete current.meta.handoff;
      current.profile = profile;
      persist(current);
    },
  };
  return api;
}
export const townStorage = createTownStorage();
// The selected town's id, as an optional default (a share-link visit, the public profile
// preview): no local save, a damaged one or refused storage reads as no town.
export function activeTownId() {
  try {
    return townStorage.activeMeta()?.id ?? null;
  } catch {
    return null;
  }
}
