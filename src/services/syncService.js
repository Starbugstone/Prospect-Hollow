import { recoveryStore } from './recoveryStore';
import { acknowledgeIntegrity, prepareIntegritySnapshot } from './saveIntegrity';
import { jsonCopy } from './jsonCopy';
import { keepHonours } from '../data/honours';
import { SAVE_SCHEMA_VERSION } from '../data/saveFormat';
import { progressKey } from './townStorage';
const applicationKey = (profile) => progressKey(profile, { includeIncomeCheckpoint: true });
const queues = new WeakMap();
const CHANGED_SINCE_REVIEW = 'Your save changed. Review it before confirming another overwrite.';
const NOT_RESTORED =
  'The cloud save changed first, so the save you chose was not restored. Check your save history before you try again.';
const LEAVE_MINE_TO_REVIEW = 'Return to the village to review your preserved save.';
const WRONG_TOWN = 'The server returned a different town.';
// Formats the server will never accept: it records no comparison support could approve.
const UNSUPPORTED = [
  'save_format_unsupported',
  'save_rules_unsupported',
  'save_integrity_unsupported',
];
// Saves the game loads without asking: support's reset and the server's correction of an
// upload. Their toast has no Compare button.
export const UNCHOSEN_LOADS = ['support', 'correction'];
// A rejected upload waits for new progress, except a format the server will never accept.
export const uploadBlocked = (meta) =>
  !!meta?.uploadError &&
  (UNSUPPORTED.includes(meta.uploadError.code) || meta.uploadError.sequence === meta.sequence);
// Returning to the game reads the cloud once: a clean town may have changed on another device,
// and a blocked one may have been reset by support even though it keeps its rejected upload.
export const checksCloudOnReturn = (meta) =>
  uploadBlocked(meta) || (!meta?.dirty && !meta?.pending);
// The stored save is all there is of a town: no puzzle runs and the last save worked.
export const storedInFull = (game, campaign) => !game.sessionActive && !campaign.saveWarning;
// Recovery copies used to live inline in the town record; they move to the recovery store.
export const legacyRecovery = (recovery, owner, townId) => ({
  ...recovery,
  owner,
  townId,
  createdAt: recovery.updatedAt ?? 0,
});
// What the server answers for a win the cloud save now holds: added to it, completed on both
// devices (it pays once), or counted before.
const WINS_KEPT = ['added', 'best', 'counted'];
const WIN_ATTEMPTS = 3;
const RESCUED_COPIES = 5;
// Server-owned town details that every accepted reply refreshes.
const cloudMeta = (result) => ({
  baseRevision: result.revision,
  cloudAt: result.updatedAt,
  name: result.name,
  publicId: result.publicId,
  isPublic: result.isPublic,
});
const recoveryCopy = (record, reason) => ({
  id: crypto.randomUUID(),
  profile: record.profile,
  updatedAt: record.meta.updatedAt,
  baseRevision: record.meta.baseRevision,
  reason,
});
function serialize(storage, key, operation) {
  let pending = queues.get(storage);
  if (!pending) queues.set(storage, (pending = new Map()));
  const task = (pending.get(key) ?? Promise.resolve()).catch(() => {}).then(operation);
  pending.set(key, task);
  task
    .finally(() => {
      if (pending.get(key) === task) pending.delete(key);
    })
    .catch(() => {});
  return task;
}
export const tooLate = () => new DOMException('Too late', 'TimeoutError');
// Gameplay remains local; the server checks resource receipts with each snapshot.
export function createSyncService({
  storage,
  recoveries = recoveryStore,
  request,
  account,
  canApply = () => true,
  applied = () => {},
  integrityApplied = () => {},
  eligible = () => true,
  targets = (owner) => storage.records(owner),
  run = (id, owner, operation) => serialize(storage, `${owner}:${id}`, operation),
}) {
  let running;
  const current = (owner) => account()?.id === owner;
  // Before a town opens (rescueWins) nothing is sent once `late()`: that ends like a lost
  // connection, and the next sync goes on from there.
  const ask = (late, ...call) => {
    if (!late) return request(...call);
    if (late()) return Promise.reject(tooLate());
    const [path, body, method] = call;
    return request(path, body, method, false, null, late);
  };
  // A failed browser backup pauses uploads for this sequence and is reported to the player.
  const backupFailed = async (townId, owner, error) => {
    if (current(owner))
      await storage.mutate(townId, owner, (r) => {
        r.meta.uploadError = {
          message: error.message,
          code: 'local_backup_failed',
          sequence: r.meta.sequence,
        };
      });
  };
  const entry = async (id, owner) =>
    storage.get ? storage.get(id, owner) : storage.records(owner).find((r) => r.meta.id === id);
  async function preserve(record, reason, details = {}) {
    const owner = record.meta.owner,
      townId = record.meta.id;
    // Upgrade the old inline backup before anything can replace its pointer.
    if (record.meta.recovery?.profile)
      await recoveries.put(legacyRecovery(record.meta.recovery, owner, townId));
    if (!current(owner)) throw new Error('The account changed while preserving this save.');
    const saved = {
      ...recoveryCopy(record, reason),
      ...details,
      owner,
      townId,
      createdAt: Math.max(Date.now(), (record.meta.recovery?.createdAt ?? 0) + 1),
    };
    try {
      await recoveries.put(saved);
    } catch (error) {
      await backupFailed(townId, owner, error);
      throw error;
    }
    const { profile, ...descriptor } = saved;
    return descriptor;
  }
  // The wins of a replaced copy join the cloud save. The server adds each at most once, however
  // often it is asked. `settled`: it answered for all of them, so nobody has to ask again;
  // `missed`: some stay in the copy only.
  async function keepWins(id, owner, cloud, profile, late) {
    const none = { cloud, settled: true, kept: false, added: false, missed: false };
    const journal = profile?.integrity;
    // The server only counts a win it can check: a copy without a signed start, or with a
    // damaged journal, keeps its wins to itself.
    const kinds = Array.isArray(journal?.actions) ? journal.actions.map((a) => a?.kind) : [null];
    const damaged = !kinds.every((kind) => kind && typeof kind === 'string');
    if (!damaged && !kinds.includes('victory')) return none;
    if (damaged || !journal.checkpoint) return { ...none, missed: true };
    const { integrity } = prepareIntegritySnapshot(profile);
    for (let attempt = 0; attempt < WIN_ATTEMPTS && current(owner) && !late?.(); attempt++) {
      // Support chose the save to go on with.
      if (cloud.adminReset) return { ...none, cloud, missed: true };
      try {
        const { wins, ...result } = await ask(
          late,
          `towns/${id}/wins`,
          { baseRevision: cloud.revision, integrity },
          'PUT',
        );
        if (result.townId !== id || !Array.isArray(wins)) break;
        const kept = wins.every((answer) => WINS_KEPT.includes(answer));
        return {
          cloud: { ...result, correction: cloud.correction ?? result.correction },
          settled: true,
          kept,
          missed: !kept,
          added: wins.some((answer) => answer !== 'counted' && WINS_KEPT.includes(answer)),
        };
      } catch (error) {
        if (late?.()) break;
        // Without an answer the copy stays in play and the next sync asks again.
        if (!error.status || error.status === 401) throw error;
        // This copy will never be taken; the server may still take the others.
        if ([413, 422].includes(error.status)) return { ...none, cloud, missed: true };
        if (error.status !== 409 || !error.data?.cloud) break;
        cloud = error.data.cloud;
      }
    }
    return { ...none, cloud, settled: false, missed: true };
  }
  // A local save is replaced only while the game holds nothing newer, and only with its
  // stored backup unless it is a clean copy of the cloud. The game can start or end a puzzle
  // while an answer is awaited, so both are checked when committing.
  const canReplace = (id, recovery) => canApply(id) && !!recovery;
  async function accept(
    id,
    owner,
    result,
    sequence,
    downloaded = false,
    pending = null,
    submittedIntegrity = null,
  ) {
    if (!current(owner)) return;
    if (result.townId !== id) throw new Error(WRONG_TOWN);
    // The server saved this upload with its own replayed values: load them, like
    // support's reset. The corrected profile carries its own receipt.
    const corrected = !!(pending && result.correction && !pending.replace);
    const ack = result.integrity;
    // A save from before the journal carries none: the server gives a restored one its own,
    // which comes with the profile that is loaded below.
    const journal =
      submittedIntegrity ?? (pending?.replace ? result.profile?.integrity : undefined);
    if (ack && pending && !corrected) {
      const submittedSequence = journal?.actions?.at(-1)?.sequence ?? journal?.baseSequence;
      if (
        ack.version !== 1 ||
        ack.epoch !== journal?.epoch ||
        !Number.isSafeInteger(ack.ackSequence) ||
        ack.ackSequence < journal?.baseSequence ||
        ack.ackSequence > submittedSequence
      )
        throw new Error(
          'The server returned an invalid save receipt. Your local progress is kept.',
        );
    }
    let replaced = false,
      recovery,
      acceptedProfile;
    const before = await entry(id, owner);
    let gameplayChanged = false;
    if ((pending?.replace || corrected) && before?.meta.sequence === sequence && canApply(id))
      recovery = await preserve(before, corrected ? 'correction' : 'replacement');
    if (!current(owner)) return;
    const commit = (r) => {
      replaced = false;
      acceptedProfile = null;
      if (result.revision < r.meta.baseRevision) return false;
      if (pending && r.meta.pending?.body.uploadId !== pending.body.uploadId) return false;
      if (pending?.replace) {
        if (r.meta.sequence !== sequence || !canReplace(id, recovery)) {
          const { profile, ...summary } = result;
          r.meta.conflict = summary;
          r.meta.pending = null;
          return;
        }
        r.meta.recovery = recovery;
        r.meta.desyncNotice = false;
        r.profile = keepHonours(result.profile, r.profile);
        replaced = true;
      }
      if (corrected) {
        // Newer progress, a running puzzle, or a backup not taken because a puzzle was
        // running a moment ago: the corrected save loads later, backing up first.
        if (r.meta.sequence !== sequence || !canReplace(id, recovery)) {
          const { profile, ...summary } = result;
          r.meta.conflict = summary;
          r.meta.pending = null;
          return;
        }
        r.meta.recovery = recovery;
        r.meta.desyncNotice = 'correction';
        r.profile = keepHonours(result.profile, r.profile);
        replaced = true;
      }
      if (downloaded && (r.meta.sequence !== sequence || r.meta.dirty || !canApply(id)))
        return false;
      if (downloaded) {
        r.profile = keepHonours(result.profile, r.profile);
        replaced = true;
      }
      acceptedProfile = replaced ? r.profile : null;
      gameplayChanged = replaced && applicationKey(r.profile) !== applicationKey(before.profile);
      if (ack && !replaced && r.profile.integrity)
        r.profile.integrity = acknowledgeIntegrity(r.profile.integrity, ack);
      if (replaced || (pending?.restoreIntent && pending.restoreIntent === r.meta.restoreIntent))
        delete r.meta.restoreIntent;
      r.meta = {
        ...r.meta,
        ...cloudMeta(result),
        // Honours kept from the replaced copy still need uploading.
        dirty: r.meta.sequence !== sequence || (replaced && r.profile !== result.profile),
        // Said of the save that is replaced now; this one may be from before those wins.
        winsKept: !replaced && !!r.meta.winsKept,
        pending: null,
        conflict: null,
        missing: false,
        uploadError: null,
      };
    };
    const allowed = () => !replaced || canApply(id);
    const committed = await storage.mutate(id, owner, commit, allowed);
    if (committed && replaced && gameplayChanged) applied(id, acceptedProfile);
    else if (committed && replaced) integrityApplied(id, acceptedProfile?.integrity);
  }
  const unasked = async (id, owner) =>
    (await recoveries.list(owner, id)).filter(
      (copy) => copy.reason === 'desync' && !copy.winsSettled,
    );
  async function conflict(id, owner, cloud, pending = null, late = undefined) {
    if (cloud.townId !== id) throw new Error(WRONG_TOWN);
    let replaced = false,
      recovery,
      acceptedProfile;
    const before = await entry(id, owner);
    let gameplayChanged = false;
    let wins = null;
    // A clean save reaches here from a restore or a correction that could not load yet.
    if (current(owner) && before && eligible(id, owner) && canApply(id)) {
      if (before.meta.dirty) {
        wins = await keepWins(id, owner, cloud, before.profile, late);
        if (!wins.settled && late?.()) return;
        cloud = wins.cloud;
        // An older copy still waits for its answer: the next opening announces them together.
        if (wins.kept && (await unasked(id, owner)).length) wins.kept = false;
        recovery = await preserve(before, 'desync', { winsSettled: wins.settled });
      } else recovery = await preserve(before, 'replacement');
    }
    let committed = false;
    if (current(owner)) {
      const commit = (r) => {
        replaced = false;
        acceptedProfile = null;
        if (cloud.revision < Math.max(r.meta.baseRevision, r.meta.conflict?.revision ?? 0))
          return false;
        if (pending && r.meta.pending?.body.uploadId !== pending.body.uploadId) return false;
        const { profile, ...summary } = cloud;
        r.meta.conflict = summary;
        r.meta.pending = null;
        // The newer cloud save settles a refused upload, also when it can only load later.
        r.meta.uploadError = null;
        // A running mine stays entirely local. Its final village changes join the
        // recovery copy when we can safely apply the server save on return.
        if (
          !eligible(id, owner) ||
          !canReplace(id, recovery) ||
          r.meta.sequence !== before.meta.sequence
        )
          return;
        // A clean copy joins the preserved saves without hiding progress still to compare.
        if (r.meta.dirty || !r.meta.recovery) r.meta.recovery = recovery;
        if (wins?.settled && wins.missed) r.meta.winsMissed = true;
        // The server copy wins, but the town never loses an earned honour.
        const previousProfile = r.profile;
        r.profile = keepHonours(cloud.profile, r.profile);
        delete r.meta.restoreIntent;
        r.meta = {
          ...r.meta,
          ...cloudMeta(cloud),
          dirty: r.profile !== cloud.profile,
          conflict: null,
          sequence: r.meta.sequence + 1,
          // Support edited this save after a blocked sync, or the server corrected an
          // upload: load it, without a choice.
          desyncNotice: cloud.adminReset
            ? 'support'
            : cloud.correction
              ? 'correction'
              : recovery.reason === 'desync' || r.meta.desyncNotice === true,
          winsKept: !!wins?.kept && !r.meta.winsMissed,
        };
        replaced = true;
        acceptedProfile = r.profile;
        gameplayChanged = applicationKey(r.profile) !== applicationKey(previousProfile);
      };
      const allowed = () => !replaced || canApply(id);
      committed = await storage.mutate(id, owner, commit, allowed);
    }
    // The game loads the stored copy before anything else is awaited: until then its next
    // save would write the replaced progress over it.
    if (committed && replaced && gameplayChanged) applied(id, acceptedProfile);
    else if (committed && replaced) integrityApplied(id, acceptedProfile?.integrity);
    if (before?.meta.pending?.snapshot && !(await entry(id, owner))?.meta.pending)
      await recoveries.removeUpload(before.meta.pending.body.uploadId, owner, id).catch(() => {});
  }
  async function stage(id, owner, pending) {
    pending = {
      ...pending,
      body: { ...pending.body, profile: prepareIntegritySnapshot(pending.body.profile) },
    };
    try {
      await recoveries.putUpload({
        id: pending.body.uploadId,
        owner,
        townId: id,
        profile: pending.body.profile,
      });
    } catch (error) {
      await backupFailed(id, owner, error);
      throw error;
    }
    if (!current(owner) || !eligible(id, owner)) return null;
    if (
      pending.replace &&
      (!canApply(id) || (await entry(id, owner))?.meta.sequence !== pending.sequence)
    ) {
      await recoveries.removeUpload(pending.body.uploadId, owner, id);
      throw new Error(CHANGED_SINCE_REVIEW);
    }
    const { profile, ...body } = pending.body;
    const durable = { ...pending, body, snapshot: true };
    const saved = await storage.mutate(id, owner, (r) => {
      if (r.meta.pending) return false;
      r.meta.pending = durable;
    });
    return saved ? durable : null;
  }
  async function upload(id, owner, pending, resolve = false, late = undefined) {
    if (!pending) return;
    try {
      let body = pending.body;
      if (pending.snapshot) {
        const snapshot = await recoveries.getUpload(body.uploadId, owner, id);
        if (
          !current(owner) ||
          (await entry(id, owner))?.meta.pending?.body.uploadId !== body.uploadId
        )
          return;
        if (!snapshot) {
          await storage.mutate(id, owner, (r) => {
            r.meta.pending = null;
            r.meta.dirty = true;
            r.meta.uploadError = {
              message:
                'The pending upload is unavailable. Your current town is kept; retry cloud saving to check the server.',
              sequence: r.meta.sequence,
            };
          });
          return;
        }
        body = { ...body, profile: snapshot.profile };
      }
      const result = await ask(late, `towns/${id}${resolve ? '/resolve' : ''}`, body, 'PUT');
      await accept(id, owner, result, pending.sequence, false, pending, body.profile?.integrity);
    } catch (error) {
      if (error.status === 409 && error.data?.cloud) {
        await conflict(id, owner, error.data.cloud, pending, late);
        if (pending.recoveryOverride)
          throw new Error(
            'The cloud save changed again. Review it before confirming another overwrite.',
            { cause: error },
          );
        if (pending.replace) throw new Error(NOT_RESTORED, { cause: error });
      } else if (error.status === 404 && current(owner)) {
        await storage.mutate(id, owner, (r) => {
          if (r.meta.pending?.body.uploadId !== pending.body.uploadId) return false;
          r.meta.missing = true;
        });
      } else {
        if ([413, 422].includes(error.status) && current(owner))
          await storage.mutate(id, owner, (r) => {
            if (r.meta.pending?.body.uploadId !== pending.body.uploadId) return false;
            // Keep the immutable rejected upload for an exact retry after support
            // approves it. Restaging would change clientAt and invalidate that approval.
            // An unsupported format cannot be approved, so a retry prepares a fresh copy.
            if (error.status === 422 && !UNSUPPORTED.includes(error.data?.code))
              r.meta.pending.rejected = true;
            else r.meta.pending = null;
            r.meta.uploadError = {
              message: error.message,
              status: error.status,
              code: error.data?.code,
              sequence: pending.sequence,
            };
          });
        throw error;
      }
    } finally {
      if (
        pending.snapshot &&
        current(owner) &&
        (await entry(id, owner))?.meta.pending?.body.uploadId !== pending.body.uploadId
      )
        await recoveries.removeUpload(pending.body.uploadId, owner, id).catch(() => {});
    }
  }
  // The cloud copy, or null once the server no longer has the town.
  async function readCloud(id, owner, late) {
    try {
      const cloud = await ask(late, `towns/${id}`);
      return cloud;
    } catch (error) {
      if (error.status !== 404) throw error;
      if (current(owner))
        await storage.mutate(id, owner, (r) => {
          r.meta.missing = true;
          r.meta.conflict = null;
        });
      return null;
    }
  }
  async function replaceBlocked(id, owner, late) {
    const remote = await readCloud(id, owner, late);
    const local = await entry(id, owner);
    if (!remote || !current(owner) || !local || !eligible(id, owner) || !uploadBlocked(local.meta))
      return;
    if (remote.townId !== id) throw new Error(WRONG_TOWN);
    if (remote.revision > local.meta.baseRevision) await conflict(id, owner, remote, null, late);
  }
  async function syncTown(id, owner, pull, late) {
    let local = await entry(id, owner);
    if (!local || local.meta.missing || !current(owner) || !eligible(id, owner)) return;
    // A rejected upload waits, but a newer cloud save (support's reset, another device)
    // still replaces the progress the server would not take.
    if (uploadBlocked(local.meta)) return pull && replaceBlocked(id, owner, late);
    // New progress gets its own review; only an unchanged explicit retry reuses the
    // rejected snapshot. The blocked check above still prevents automatic retry loops.
    if (local.meta.pending?.rejected && local.meta.pending.sequence !== local.meta.sequence) {
      const discarded = local.meta.pending;
      await storage.mutate(id, owner, (r) => {
        if (r.meta.pending?.body.uploadId !== discarded.body.uploadId) return false;
        r.meta.pending = null;
      });
      await recoveries.removeUpload(discarded.body.uploadId, owner, id).catch(() => {});
      local = await entry(id, owner);
      if (!local || !current(owner) || !eligible(id, owner)) return;
    }
    if (local.meta.pending)
      return upload(id, owner, local.meta.pending, local.meta.pending.resolve, late);
    if (local.meta.conflict && !canApply(id)) {
      // Nothing may replace this progress yet, but the game must know what waits (cloudRead).
      if (pull) await readCloud(id, owner, late);
      return;
    }
    if (!local.meta.conflict && !pull && !local.meta.dirty) return;
    const remote = await readCloud(id, owner, late);
    if (!remote || !current(owner)) return;
    local = await entry(id, owner);
    if (!local || !eligible(id, owner)) return;
    // A separate worker may have staged a durable retry while the GET waited.
    if (local.meta.pending)
      return upload(id, owner, local.meta.pending, local.meta.pending.resolve, late);
    if (remote.townId !== id) throw new Error(WRONG_TOWN);
    if (remote.revision < Math.max(local.meta.baseRevision, local.meta.conflict?.revision ?? 0))
      throw new Error('The cloud reply is older than this device. Your local save has been kept.');
    if (
      remote.name !== local.meta.name ||
      remote.isPublic !== local.meta.isPublic ||
      remote.publicId !== local.meta.publicId
    )
      await storage.mutate(id, owner, (r) => {
        r.meta.name = remote.name;
        r.meta.isPublic = remote.isPublic;
        r.meta.publicId = remote.publicId;
      });
    if (local.meta.conflict || remote.revision !== local.meta.baseRevision) {
      if (local.meta.dirty || local.meta.conflict) await conflict(id, owner, remote, null, late);
      else await accept(id, owner, remote, local.meta.sequence, true);
    } else if (local.meta.dirty) {
      const pending = {
        resolve: !!local.meta.restoreIntent,
        restoreIntent: local.meta.restoreIntent ?? null,
        sequence: local.meta.sequence,
        body: {
          baseRevision: local.meta.baseRevision,
          profile: local.profile,
          uploadId: crypto.randomUUID(),
        },
      };
      await upload(id, owner, await stage(id, owner, pending), pending.resolve, late);
    }
  }
  return {
    sync({ pull = true } = {}) {
      if (running) return running;
      const owner = account()?.id;
      if (!owner) return Promise.resolve();
      running = (async () => {
        for (const r of await targets(owner)) {
          if (!current(owner)) break;
          if (eligible(r.meta.id, owner))
            await run(r.meta.id, owner, () => syncTown(r.meta.id, owner, pull));
        }
      })().finally(() => {
        running = null;
      });
      return running;
    },
    // Copies replaced before their wins could join the cloud save, by 1.3.x or while the server
    // could not take them; the oldest first, a few per opening. Before the town is played.
    // Nothing more is asked once `late()`.
    rescueWins(id, late = () => false) {
      const owner = account()?.id;
      return run(id, owner, async () => {
        const waiting = async () => {
          const local = await entry(id, owner);
          const { recovery, winsChecked, missing, handoff } = local?.meta ?? {};
          const rescue = recovery && recovery.id !== winsChecked && !missing && !handoff;
          // A town of a newer version waits for that version: nothing can be stored for it here.
          const newer = local?.profile.schemaVersion > SAVE_SCHEMA_VERSION;
          return rescue && !newer && canApply(id) ? local : null;
        };
        const busy = ({ meta }) => meta.dirty || meta.pending || meta.conflict;
        let local = await waiting();
        // Its own changes go first: often only the honours kept from the replaced copy. Once more
        // when that loaded what another device saved meanwhile: they then join that save too.
        for (let turn = 0, base; turn < 2 && local && busy(local); turn++) {
          if (local.meta.baseRevision === base) break;
          base = local.meta.baseRevision;
          await syncTown(id, owner, true, late);
          local = await waiting();
        }
        if (!local || busy(local) || !current(owner)) return;
        const { recovery, baseRevision, sequence, winsKept } = local.meta;
        const copies = (await unasked(id, owner)).reverse();
        let cloud = { revision: baseRevision },
          left = copies.length,
          added = false,
          missed = false;
        // Said again below, of all of them.
        if (left) await storage.mutate(id, owner, (r) => void (r.meta.winsKept = false));
        for (const { id: copyId } of copies.slice(0, RESCUED_COPIES)) {
          if (late()) break;
          const copy = await recoveries.get(copyId, owner, id);
          if (!current(owner)) return;
          if (!copy) continue;
          const wins = await keepWins(id, owner, cloud, copy.profile, late);
          cloud = wins.cloud;
          added ||= wins.added;
          if (!wins.settled) continue;
          if (wins.missed && !missed) {
            missed = true;
            // Nobody asks for this copy again, also when the rest has to wait.
            await storage.mutate(id, owner, (r) => void (r.meta.winsMissed = true));
          }
          await recoveries.put({ ...copy, winsSettled: true });
          left--;
        }
        if (!current(owner)) return;
        if (cloud.revision > baseRevision) await accept(id, owner, cloud, sequence, true);
        await storage.mutate(id, owner, (r) => {
          // Something changed here meanwhile: the next sync joins that with the cloud save.
          if (r.meta.baseRevision < cloud.revision) return false;
          // Or the player imported a backup, which knows nothing of these wins.
          if (r.meta.restoreIntent) return false;
          // The next opening goes on with the copies that are left, and announces them all.
          const complete = !left && !r.meta.winsMissed;
          if (added) r.meta.desyncNotice = true;
          r.meta.winsKept = complete && (added || !!winsKept);
          if (left) return;
          r.meta.winsChecked = recovery.id;
          delete r.meta.winsMissed;
        });
      });
    },
    reviewRecovery(id, recoveryId) {
      const owner = account()?.id;
      return run(id, owner, async () => {
        if (!current(owner) || !eligible(id, owner)) throw new Error('Review this town again.');
        if (!canApply(id)) throw new Error(LEAVE_MINE_TO_REVIEW);
        await syncTown(id, owner, true);
        const local = await entry(id, owner);
        if (!current(owner) || !eligible(id, owner) || !canApply(id))
          throw new Error(LEAVE_MINE_TO_REVIEW);
        if (
          !local?.meta.recovery?.id ||
          local.meta.pending ||
          local.meta.conflict ||
          local.meta.dirty
        )
          throw new Error('Sync this town before reviewing the preserved save.');
        const recovery =
          local.meta.recovery?.profile && (!recoveryId || recoveryId === local.meta.recovery.id)
            ? local.meta.recovery
            : await recoveries.get(recoveryId ?? local.meta.recovery.id, owner, id);
        if (!recovery) throw new Error('This preserved save is unavailable.');
        return jsonCopy({
          townId: id,
          owner,
          revision: local.meta.baseRevision,
          sequence: local.meta.sequence,
          recovery,
          cloud: { profile: local.profile, updatedAt: local.meta.cloudAt },
        });
      });
    },
    overwriteRecovery(id, review) {
      const owner = account()?.id;
      return run(id, owner, async () => {
        const local = await entry(id, owner);
        if (
          !current(owner) ||
          !eligible(id, owner) ||
          review?.owner !== owner ||
          review?.townId !== id
        )
          throw new Error('Review this town again.');
        if (!canApply(id)) throw new Error(LEAVE_MINE_TO_REVIEW);
        if (
          !local?.meta.recovery ||
          local.meta.sequence !== review.sequence ||
          local.meta.baseRevision !== review.revision ||
          local.meta.pending ||
          local.meta.conflict
        )
          throw new Error(CHANGED_SINCE_REVIEW);
        const recovery =
          local.meta.recovery?.profile && local.meta.recovery.id === review.recovery.id
            ? local.meta.recovery
            : await recoveries.get(review.recovery.id, owner, id);
        if (
          !recovery ||
          (await entry(id, owner))?.meta.sequence !== review.sequence ||
          !current(owner) ||
          !canApply(id)
        )
          throw new Error(CHANGED_SINCE_REVIEW);
        const pending = {
          resolve: true,
          replace: true,
          recoveryOverride: recovery.id,
          sequence: local.meta.sequence,
          body: {
            baseRevision: review.revision,
            profile: keepHonours(jsonCopy(recovery.profile), local.profile),
            uploadId: crypto.randomUUID(),
          },
        };
        await upload(id, owner, await stage(id, owner, pending), true);
      });
    },
    // `review` is the town the player saw when confirming: { sequence, baseRevision }.
    restore(id, profile, review) {
      const owner = account()?.id;
      return run(id, owner, async () => {
        const local = await entry(id, owner);
        if (!current(owner) || !eligible(id, owner) || !local || !canApply(id))
          throw new Error('Leave the mine before restoring a save.');
        if (local.meta.dirty || local.meta.pending || local.meta.conflict)
          throw new Error(
            'Sync or resolve your current progress before restoring a previous save.',
          );
        // A pull that was already queued may have loaded another save meanwhile.
        if (
          local.meta.sequence !== review?.sequence ||
          local.meta.baseRevision !== review.baseRevision
        )
          throw new Error(CHANGED_SINCE_REVIEW);
        const pending = {
          resolve: true,
          replace: true,
          sequence: local.meta.sequence,
          body: {
            baseRevision: local.meta.baseRevision,
            profile: keepHonours(jsonCopy(profile), local.profile),
            uploadId: crypto.randomUUID(),
          },
        };
        await upload(id, owner, await stage(id, owner, pending), true);
      });
    },
  };
}
