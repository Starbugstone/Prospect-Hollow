import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { LEVEL_COUNT } from '../src/data/campaign';
import { useGameStore } from '../src/stores/gameStore';
import { useCampaignStore, freshProfile } from '../src/stores/campaignStore';
import { localProfile } from '../src/services/localProfile';
import { townStorage } from '../src/services/townStorage';
import { createSyncService, storedInFull } from '../src/services/syncService';

// A later release adds levels. This build then opens a town another device played further.
const NEWER = LEVEL_COUNT + 1;
beforeEach(() => {
  const saved = new Map();
  vi.stubGlobal('localStorage', {
    get length() {
      return saved.size;
    },
    key: (index) => [...saved.keys()][index] ?? null,
    getItem: (key) => saved.get(key) ?? null,
    setItem: (key, value) => saved.set(key, value),
    removeItem: (key) => saved.delete(key),
  });
  setActivePinia(createPinia());
});
afterEach(() => {
  useGameStore().cancelHint();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function finishedTown() {
  const profile = freshProfile();
  for (let id = 1; id <= LEVEL_COUNT; id++) profile.records[id] = { score: 100, stars: 1 };
  profile.town.completedRuns = LEVEL_COUNT;
  profile.town.buildings.museum = 1;
  return profile;
}

// The cloud keeps the records it knows and corrects an upload that misses one.
function cloudTown(profile) {
  const owner = { id: 'mayor' };
  townStorage.save(profile);
  townStorage.account(owner);
  let remote = {
    townId: townStorage.active().meta.id,
    name: 'Chest Creek',
    revision: 1,
    updatedAt: 100,
    profile: structuredClone(profile),
    isPublic: false,
    publicId: 'chest-creek',
  };
  townStorage.attach(remote, owner.id, townStorage.active().meta.sequence);
  const game = useGameStore();
  const campaign = useCampaignStore();
  const uploads = [];
  const outbox = new Map();
  const sync = createSyncService({
    storage: townStorage,
    request: async (_path, body) => {
      if (!body) return structuredClone(remote);
      const upload = structuredClone(body.profile);
      uploads.push(upload);
      const { integrity } = upload;
      const ackSequence = integrity.actions.at(-1)?.sequence ?? integrity.baseSequence;
      const missing = Object.keys(remote.profile.records).filter((id) => !upload.records[id]);
      remote = {
        ...remote,
        revision: remote.revision + 1,
        profile: {
          ...upload,
          records: { ...remote.profile.records, ...upload.records },
          integrity: { ...integrity, baseSequence: ackSequence, actions: [] },
        },
        integrity: { version: 1, epoch: integrity.epoch, ackSequence, status: 'tracked' },
      };
      return structuredClone({
        ...remote,
        ...(missing.length ? { correction: { findings: missing } } : {}),
      });
    },
    account: () => owner,
    recoveries: {
      put: async () => {},
      putUpload: async (value) => outbox.set(value.id, structuredClone(value)),
      getUpload: async (id) => structuredClone(outbox.get(id)),
      removeUpload: async (id) => outbox.delete(id),
    },
    // As CloudRoot.vue wires the sync to the live game.
    canApply: () => storedInFull(game, campaign),
    integrityApplied: () => campaign.reloadLocal({ integrityOnly: true }),
    applied: () => {
      const resume = localProfile.suspendWrites();
      try {
        game.exitLevel();
        campaign.reloadLocal();
      } finally {
        resume();
      }
    },
  });
  return { sync, uploads, game, campaign, remote: () => remote };
}

it('keeps a win when the town syncs between its start and its end', async () => {
  const profile = finishedTown();
  profile.records[NEWER] = { score: 700, stars: 2, bestTimeMs: 9000 };
  const { sync, uploads, game, campaign, remote } = cloudTown(profile);
  game.bootstrap();
  expect(game.startLevel(1)).toBe(true);
  await sync.sync({ pull: false });
  game.remainingLayers = 0;
  game.completeLevel();
  game.exitLevel();
  expect(campaign.town.completedRuns).toBe(LEVEL_COUNT + 1);
  await sync.sync({ pull: false });
  await sync.sync({ pull: true });
  expect(campaign.town.completedRuns).toBe(LEVEL_COUNT + 1);
  const wins = uploads.flatMap(({ integrity }) =>
    integrity.actions.filter(({ kind }) => kind === 'victory'),
  );
  expect(wins).toHaveLength(1);
  expect(remote().profile.town.completedRuns).toBe(LEVEL_COUNT + 1);
  expect(remote().profile.records[NEWER]).toEqual(profile.records[NEWER]);
});

it('uploads the newer records with everything it saves, and counts only its own levels', async () => {
  const profile = finishedTown();
  const plain = cloudTown(profile).campaign;
  const own = JSON.parse(
    JSON.stringify([plain.completedCount, plain.mineStage, plain.nextLevel, plain.completion]),
  );
  setActivePinia(createPinia());
  localStorage.removeItem(townStorage.selectedKey());
  profile.records[NEWER] = { score: 700, stars: 2 };
  profile.records[NEWER + 1] = { score: 800, stars: 3, bestTimeMs: 9000 };
  profile.continuousRecords[2] = { coins: 20, score: 10 };
  profile.continuousRecords[NEWER + 2] = { coins: 15, score: 20 };
  const { sync, uploads, campaign, remote } = cloudTown(profile);
  expect(
    JSON.parse(
      JSON.stringify([
        campaign.completedCount,
        campaign.mineStage,
        campaign.nextLevel,
        campaign.completion,
      ]),
    ),
  ).toEqual(own);
  expect(campaign.newLevelsLeft).toBe(false);
  expect(campaign.canPlay(NEWER)).toBe(false);
  expect(campaign.records[NEWER]).toBeUndefined();
  campaign.markTipSeen('mine');
  await sync.sync({ pull: false });
  expect(uploads).toHaveLength(1);
  expect(uploads[0].records).toEqual(profile.records);
  expect(uploads[0].continuousRecords).toEqual(profile.continuousRecords);
  campaign.reloadLocal();
  expect(campaign.profile().records).toEqual(profile.records);
  expect(remote().profile.records).toEqual(profile.records);
});

it('keeps them in a backup file and drops them with a reset', () => {
  const profile = finishedTown();
  profile.records[NEWER] = { score: 700, stars: 2 };
  townStorage.save(profile);
  const campaign = useCampaignStore();
  const backup = campaign.exportSave();
  expect(campaign.resetProgress()).toBe(true);
  expect(campaign.profile().records).toEqual({});
  campaign.importSave(backup);
  expect(campaign.profile().records).toEqual(profile.records);
});

it('saves a town without newer levels exactly as before', () => {
  const profile = finishedTown();
  townStorage.save(profile);
  const campaign = useCampaignStore();
  const saved = campaign.profile();
  expect(saved.records).toBe(campaign.records);
  expect(saved.continuousRecords).toBe(campaign.continuousRecords);
  expect(Object.keys(saved)).toEqual(Object.keys(freshProfile()));
});

it('ignores records no release could have written', () => {
  const profile = finishedTown();
  profile.records[NEWER] = { score: 700, stars: 2 };
  profile.records[NEWER + 5] = { score: 1, stars: 1 };
  profile.records[NEWER + 1] = { score: 1, stars: 9 };
  profile.records.constructor = { score: 1, stars: 1 };
  Object.defineProperty(profile.records, '__proto__', {
    value: { score: 1, stars: 1 },
    enumerable: true,
  });
  profile.continuousRecords[NEWER + 9] = { coins: 5, score: 5 };
  townStorage.save(profile);
  const saved = JSON.parse(JSON.stringify(useCampaignStore().profile()));
  expect(Object.keys(saved.records).filter((id) => !(Number(id) <= LEVEL_COUNT))).toEqual([
    String(NEWER),
  ]);
  expect(saved.continuousRecords).toEqual({});
});
