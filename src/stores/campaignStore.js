import { commissionFor } from '../data/commissions';
import {
  MOONSTONE_VERSION,
  advanceMoonstoneProduction,
  advanceContinuousMoonstones,
  MOONSTONE_ECONOMY,
  earnMoonstones,
  sellMoonstoneBalance,
} from '../data/moonstones';
import {
  AREA_BY_ID,
  LANDMARK_PROGRESSION,
  landmarkOffer,
  advanceMonumentWorks,
  areaChoice,
  monumentWork,
  unveilLandmark,
} from '../data/townLandmarks';
import { personaliseTown } from '../data/townPersonalisation';
import { PRODUCTION_VERSION } from '../data/puzzleProduction';
import { CREST_EMBLEM_IDS } from '../data/townCrests';
import {
  vipSpend,
  VIP_SPEND_VERSION,
  VIP_RECEIPT_LIMIT,
  vipVisitBuildings,
  normalizeVipReceipts,
  vipReceipt,
} from '../data/vipVisits';
import {
  queueBuildingPresentations,
  queueCampaignPresentations,
  acknowledgePresentation,
} from '../data/townPresentations';
import { campaignCompletion } from '../data/campaignCompletion';
import {
  HONOURS_VERSION,
  backfillHonours,
  createHonours,
  creditCounter,
  creditRun,
  creditContinuous,
  evaluateHonours,
  keepUnknownShowcase,
  mergeHonours,
  normalizeHonours,
  protectedIncident,
  recordSocial,
  runClaim,
  validShowcase,
} from '../data/honours';
import { miningDepthBonus, CHEST_ECONOMY_VERSION } from '../data/economy';
import { defineStore } from 'pinia';
import { markRaw, toRaw } from 'vue';
import { SHOP_ITEMS, rollShopStock, shopSlots, shopSpace } from '../data/shop';
import { CHAPTERS, LEVEL_COUNT, POWERS, powerRecord, runChests, getStars } from '../data/campaign';
import { chapterLevelIds } from '../data/chapters';
import { TIP_IDS } from '../data/guidance';
import { grantChapterGift } from '../data/journey';
import { SAVE_SCHEMA_VERSION } from '../data/saveFormat';
import { TOWN_PROJECTS } from '../data/townProjects';
import { finishedRewardProjects } from '../game/town/TownProjects';

import { activeTownId, townStorage } from '../services/townStorage';
import { localProfile, SAVE_KEY } from '../services/localProfile';
import { CLIENT_BUILD, createIntegrity, appendIntegrityAction } from '../services/saveIntegrity';
import { createSaveFile, parseSaveFile } from '../services/saveTransfer';
import {
  bonusCapacity,
  CONTINUOUS_COIN_CAP,
  OVERFLOW_COINS,
  grantReward,
  rollChestReward,
  CHEST_DROPS,
  chestReward,
  pendingChestReward,
  chestRewardFits,
  availableChestDrops,
  COIN_TIERS,
} from '../data/rewards';
import { createTown, BANDIT_EVENT } from '../data/town';
import { HIDDEN_FINDS, hiddenFindCommands, hiddenFindFields } from '../data/hiddenFinds';
import { advanceEra } from '../game/town/TownEras';
import { acknowledgementKey, presentedTown } from '../game/town/TownEventSettlement';
import {
  normalizeTown,
  saloonIncomeRate,
  settleSaloonIncome,
  hiddenFindable,
  hiddenFindReward,
  collectionCooldownRemaining,
  raidBounty,
  miningPayout,
  purchase,
  banditEncounter,
  scheduleRaid,
  reinforceRaid,
  ringTownBell,
  advanceConstruction,
  advanceForge,
  settleForgeProduction,
  constructionRuns,
  constructionReady,
  finishConstruction,
  buildWithHammer,
  needChips,
  needsReport,
  nextGoal,
  openOffers,
  townOffers,
} from '../game/town/TownRules';
export { SAVE_KEY };
export const freshProfile = () => profileData(defaults());

// Receipts are immutable transport data. Track replacement of the journal, while
// avoiding a reactive proxy for every historical command during local saves.
const plainIntegrity = (value) => (value && typeof value === 'object' ? markRaw(value) : value);

const defaults = () => ({
  integrity: plainIntegrity(createIntegrity()),
  hasVisitedVillage: false,
  seenTips: [],
  townProjectFocus: '',
  records: {},
  continuousRecords: {},
  // Records of levels a later release added (see newerLevels).
  newerLevels: { records: {}, continuousRecords: {} },
  continuousRun: null,
  activeRun: null,
  town: createTown(),
  issuedRun: 0,
  settledRun: 0,
  saveWarning: '',
  readOnly: false,
  // The town was saved by a newer version: nothing played here could be stored.
  needsUpdate: false,
  // The same for the cloud copy, while something keeps it from loading here. CloudRoot sets
  // it, outside any action, so localIntegrity.js leaves it open.
  newerInCloud: false,
  // Session only, never saved: acknowledgements that could not be stored (presentedTown).
  heldAcknowledgements: [],
  // The town they were held for: a reload of that same town (a cloud refresh) keeps them.
  heldTown: null,
  // The town this store loaded, which can differ from the selected one for a moment after
  // another tab switches it.
  loadedTown: null,
  lastConstruction: [],
  lastChapterReward: null,
  // The starter projects the latest building action finished, for the village to celebrate.
  lastProjectReward: null,
  builderHammers: 0,
  chestsWithoutBuilderHammer: 0,
  pendingChests: [],
  // Session only, never saved: what the chests claimed by the latest load of this town gave, by
  // chest id. A puzzle won in another window shows it (restoreHandoff). A window that does not
  // own the town keeps none: its owner may still open them for another prize.
  recoveredChests: {},
  shopStock: [],
  shopVisit: 0,
  seenObstacles: [],
  inventoryNotice: '',
  lastSaloonIncome: 0,
  vipReceipts: [],
  powers: POWERS.map((power) => ({ ...powerRecord(power), quantity: 0 })),
  honours: createHonours(),
});
// What honours are evaluated against. Spreading the store itself would run every getter.
const honourState = (state) => ({
  records: toRaw(state.records),
  town: toRaw(state.town),
  powers: toRaw(state.powers),
  honours: state.honours,
});
// The slot and town a profile is loaded from, best effort: an account copy and the device
// copy can share a town id, and a backup import replaces the town in the same slot.
const townIdentity = () => {
  try {
    return `${townStorage.selectedKey()}|${activeTownId()}`;
  } catch {
    return null;
  }
};
const chestId = (chest) => chest.id ?? `${chest.runId}-${chest.source}`;
// A saved record this game can use, or null.
const continuousRecord = (saved) =>
  saved &&
  Number.isSafeInteger(saved.coins) &&
  saved.coins >= 0 &&
  Number.isFinite(saved.score) &&
  saved.score >= 0
    ? {
        coins: Math.min(CONTINUOUS_COIN_CAP, saved.coins),
        score: saved.score,
        ...(Number.isSafeInteger(saved.moonstoneGems) && saved.moonstoneGems > 0
          ? {
              moonstoneGems: Math.min(
                MOONSTONE_ECONOMY.continuousGemsPerPuzzle *
                  MOONSTONE_ECONOMY.continuousPuzzlesPerLevel,
                saved.moonstoneGems,
              ),
            }
          : {}),
      }
    : null;
const levelRecord = (saved) =>
  saved &&
  Number.isFinite(saved.score) &&
  Number.isInteger(saved.stars) &&
  saved.stars >= 1 &&
  saved.stars <= 3
    ? {
        score: Math.max(0, saved.score),
        stars: saved.stars,
        ...(Number.isFinite(saved.bestTimeMs) && saved.bestTimeMs > 0
          ? { bestTimeMs: saved.bestTimeMs }
          : {}),
      }
    : null;
// Another device may have played levels of a later release. This game cannot play or count
// them, so they stay apart from its own records, and profileData() writes them back. Levels
// open one after another: a record behind a gap, in these or in this game's own (`records`),
// is not such progress.
function newerLevels(saved, records) {
  const newer = { records: {}, continuousRecords: {} };
  if (Object.keys(records).length < LEVEL_COUNT) return newer;
  let id = LEVEL_COUNT + 1;
  for (let record; (record = levelRecord(saved?.records?.[id])); id++) newer.records[id] = record;
  // Continuous play also reaches the first level without a record.
  for (let open = LEVEL_COUNT + 1; open <= id; open++) {
    const record = continuousRecord(saved?.continuousRecords?.[open]);
    if (record) newer.continuousRecords[open] = record;
  }
  return newer;
}
const withNewer = (own, newer) => (Object.keys(newer).length ? { ...own, ...newer } : own);
// `opening` names the chests the live game still shows unopened: the player claims those.
const load = (loaded = localProfile.load(), persistRecovered = true, opening = []) => {
  const state = defaults();
  try {
    const saved = loaded.data;
    if (saved?.integrity !== undefined)
      // localProfile/backup parsing already owns this detached immutable receipt
      // snapshot. A second JSON copy would walk the entire offline history.
      state.integrity = plainIntegrity(saved.integrity);
    state.hasVisitedVillage =
      !!saved?.town && typeof saved.town === 'object' && !Array.isArray(saved.town);
    state.seenTips = Array.isArray(saved?.seenTips)
      ? [...new Set(saved.seenTips.filter((id) => TIP_IDS.includes(id)))]
      : [];
    state.saveWarning = loaded.warning ?? '';
    state.readOnly = !!loaded.readOnly;
    state.needsUpdate = !!loaded.newer;
    state.loadedTown = townIdentity();
    state.town = normalizeTown(saved?.town);
    state.vipReceipts = normalizeVipReceipts(saved?.vipReceipts);
    state.honours = normalizeHonours(saved?.honours);
    if (
      TOWN_PROJECTS.some(
        (project) => project.id === saved?.townProjectFocus && project.era === state.town.era,
      )
    )
      state.townProjectFocus = saved.townProjectFocus;
    if (Number.isSafeInteger(saved?.shopVisit) && saved.shopVisit >= 0)
      state.shopVisit = saved.shopVisit;
    if (Array.isArray(saved?.shopStock)) {
      for (const savedOffer of saved.shopStock) {
        const offer = savedOffer?.id === 'hammer' ? { ...savedOffer, id: 'tnt' } : savedOffer;
        if (
          !SHOP_ITEMS.some((item) => item.id === offer?.id) ||
          state.shopStock.some((item) => item.id === offer?.id)
        )
          continue;
        state.shopStock.push({ id: offer.id, sold: offer.sold === true });
      }
      state.shopStock = state.shopStock.slice(0, shopSlots(state.town.buildings.shop));
    }
    state.seenObstacles = Array.isArray(saved?.seenObstacles)
      ? saved.seenObstacles.filter((id) => typeof id === 'string')
      : [];
    if (Number.isInteger(saved?.chestsWithoutBuilderHammer))
      state.chestsWithoutBuilderHammer = Math.max(0, Math.min(9, saved.chestsWithoutBuilderHammer));
    if (Number.isSafeInteger(saved?.issuedRun) && saved.issuedRun >= 0)
      state.issuedRun = saved.issuedRun;
    if (
      Number.isSafeInteger(saved?.settledRun) &&
      saved.settledRun >= 0 &&
      saved.settledRun <= state.issuedRun
    )
      state.settledRun = saved.settledRun;
    for (let id = 1; id <= LEVEL_COUNT; id++) {
      const continuous = continuousRecord(saved?.continuousRecords?.[id]);
      if (continuous) state.continuousRecords[id] = continuous;
      const record = levelRecord(saved?.records?.[id]);
      if (record) state.records[id] = record;
    }
    state.newerLevels = newerLevels(saved, state.records);
    state.town = queueCampaignPresentations(state.town, state.records);
    // The hammer cap limits what play earns, not what a save holds: support can grant more.
    if (Number.isSafeInteger(saved?.builderHammers) && saved.builderHammers >= 0)
      state.builderHammers = saved.builderHammers;
    let overflow = 0;
    state.powers.forEach((power) => {
      const savedPower =
        saved?.powers?.find?.((entry) => entry.id === power.id) ??
        (power.id === 'tnt' ? saved?.powers?.find?.((entry) => entry.id === 'hammer') : null);
      if (Number.isSafeInteger(savedPower?.quantity) && savedPower.quantity >= 0) {
        power.quantity = Math.min(bonusCapacity(state.town), savedPower.quantity);
        overflow += savedPower.quantity - power.quantity;
      }
    });
    // An interrupted reveal automatically claims its saved fallback once. Inventory and
    // pending receipts are written together before another run can start. A reveal still
    // on screen is not interrupted: its chests stay pending for the player to open.
    const pending = Array.isArray(saved?.pendingChests) ? saved.pendingChests : [];
    const unopened = pending.filter((chest) => chest && opening.includes(chestId(chest)));
    const recovered = pending.filter(
      (chest) =>
        chest?.runId > 0 &&
        chest.runId === state.settledRun &&
        ['completion', 'score', 'speed'].includes(chest.source) &&
        !unopened.includes(chest),
    );
    const recoveredSources = new Set();
    for (const chest of recovered) {
      if (recoveredSources.has(chest.source)) continue;
      recoveredSources.add(chest.source);
      const savedId = chest.items?.[0]?.id;
      const drop = pendingChestReward(savedId === 'hammer' ? 'tnt' : savedId, chest);
      if (drop) {
        const granted = grantReward(state, drop);
        if (townStorage.canWrite()) state.recoveredChests[chestId(chest)] = granted;
        state.integrity = plainIntegrity(
          appendIntegrityAction(state.integrity, 'chest-claim', {
            chestId: chestId(chest),
            runId: chest.runId,
            source: chest.source,
            levelId: chest.levelId,
            economyVersion: chest.economyVersion ?? 1,
            selection: drop.id,
            at: Date.now(),
          }),
        );
      }
    }
    if (overflow) {
      state.town.coins = Math.min(
        Number.MAX_SAFE_INTEGER,
        state.town.coins + overflow * OVERFLOW_COINS,
      );
      state.inventoryNotice =
        'Bonus storage now has a limit. Extra saved bonuses were exchanged for 10 coins each.';
    }
    // Older saves earn what their state already proves, with an unknown date. Nothing is
    // written here: the next save stores it, so repeated loads give the same result.
    state.honours = backfillHonours(honourState(state));
    if (persistRecovered && recovered.length && !state.readOnly) {
      // Like save(): no write and no warning while writes are suspended, as when a
      // view reload applies a synced save. The live store saves the claim once writes
      // resume; until then storage keeps the chest unopened, and a reload claims it again.
      if (localProfile.writesSuspended) localProfile.whenResumed(() => useCampaignStore().save());
      else if (
        !localProfile.save({
          ...saved,
          powers: state.powers,
          town: state.town,
          townProjectFocus: state.townProjectFocus,
          builderHammers: state.builderHammers,
          pendingChests: unopened,
          integrity: state.integrity,
        })
      )
        state.saveWarning = 'Your progress is not saving. Keep this page open to continue.';
    }
  } catch (error) {
    if (!persistRecovered) throw error;
    /* Unavailable or invalid storage starts a fresh in-memory journey. */
  }
  return state;
};

const profileData = (state) => ({
  schemaVersion: SAVE_SCHEMA_VERSION,
  integrity: state.integrity,
  records: withNewer(state.records, state.newerLevels.records),
  continuousRecords: withNewer(state.continuousRecords, state.newerLevels.continuousRecords),
  powers: state.powers,
  builderHammers: state.builderHammers,
  chestsWithoutBuilderHammer: state.chestsWithoutBuilderHammer,
  pendingChests: state.pendingChests,
  shopStock: state.shopStock,
  shopVisit: state.shopVisit,
  vipReceipts: state.vipReceipts,
  seenObstacles: state.seenObstacles,
  seenTips: state.seenTips,
  town: state.town,
  townProjectFocus: state.townProjectFocus,
  issuedRun: state.issuedRun,
  settledRun: state.settledRun,
  honours: state.honours,
});

export const useCampaignStore = defineStore('campaign', {
  state: load,
  getters: {
    mineStage: (state) => {
      let chapters = 0;
      while (
        chapters < CHAPTERS.length &&
        chapterLevelIds(chapters).every((id) => state.records[id])
      )
        chapters++;
      return chapters;
    },
    bonusLimit: (state) => bonusCapacity(state.town),
    canCollectForge:
      (state) =>
      (now = Date.now()) =>
        state.town.buildings.blacksmith > 0 &&
        state.town.forge.charge >= 1 &&
        state.powers.find((power) => power.id === 'tnt').quantity < bonusCapacity(state.town) &&
        !collectionCooldownRemaining(state.town, 'blacksmith', now),
    hasMuseum: (state) => state.town.buildings.museum > 0,
    canReplay() {
      return this.hasMuseum || !this.newLevelsLeft;
    },
    unfinishedContinuousLevels() {
      const gemCap =
        MOONSTONE_ECONOMY.continuousGemsPerPuzzle * MOONSTONE_ECONOMY.continuousPuzzlesPerLevel;
      return Array.from({ length: LEVEL_COUNT }, (_, index) => index + 1).filter((id) => {
        if (!this.hasMuseum || !this.isUnlocked(id)) return false;
        const record = this.continuousRecords[id];
        return (
          (record?.coins ?? 0) < CONTINUOUS_COIN_CAP ||
          (this.town.buildings.moonstoneWorkshop > 0 && (record?.moonstoneGems ?? 0) < gemCap)
        );
      });
    },
    nextContinuousLevel() {
      return (after = 0) =>
        this.unfinishedContinuousLevels.find((id) => id > after) ??
        this.unfinishedContinuousLevels.find((id) => id !== after) ??
        null;
    },
    nextLevel(state) {
      for (let id = 1; id <= LEVEL_COUNT; id++) if (!state.records[id]) return id;
      return LEVEL_COUNT;
    },
    nextMiningLevel() {
      if (this.newLevelsLeft) return this.nextLevel;
      return this.completion.replayIds[0] ?? null;
    },
    completedCount: (state) => Object.keys(state.records).length,
    // False once every level is done: the mine then sends players to replays.
    newLevelsLeft() {
      return this.completion.unplayed > 0;
    },
    completion: (state) => campaignCompletion(state.records),
    // What the village derives from the town's offers, computed once per town state and
    // read by every view: the map, the Build tab, its next step and the victory screen.
    townOffers: (state) => townOffers(state.town),
    openOffers() {
      return openOffers(this.town, this.townOffers);
    },
    townNeeds() {
      return needsReport(this.town, this.townOffers);
    },
    townGoal() {
      return nextGoal(this.town, this.townOffers);
    },
    needChips() {
      return needChips(this.townNeeds);
    },
  },
  actions: {
    // Persist a change atomically: apply it, save, and restore every listed field if the
    // save fails, so the village never shows progress that was not stored.
    transaction(fields, apply) {
      const previous = Object.fromEntries(
        [...new Set([...fields, 'integrity'])].map((key) => [key, this[key]]),
      );
      apply();
      if (this.save()) return true;
      Object.assign(this, previous);
      return false;
    },
    commit(changes, receipt = null) {
      return this.transaction(Object.keys(changes), () => {
        Object.assign(this, changes);
        if (receipt) this.recordAction(receipt.kind, receipt.data);
      });
    },
    recordAction(kind, data) {
      this.integrity = plainIntegrity(appendIntegrityAction(this.integrity, kind, data));
    },
    consumePowerItem(id) {
      const slot = this.powers.find((entry) => entry.id === id);
      if (!slot || slot.quantity <= 0) return false;
      const at = Date.now();
      slot.quantity--;
      this.recordAction('power-spend', { itemId: id, at });
      this.save();
      return true;
    },
    visitVillage() {
      if (this.hasVisitedVillage) return;
      this.hasVisitedVillage = true;
      this.save();
    },
    markTipSeen(id) {
      if (!TIP_IDS.includes(id) || this.seenTips.includes(id)) return;
      this.seenTips.push(id);
      this.save();
    },
    focusTownProject(id) {
      if (!TOWN_PROJECTS.some((project) => project.id === id && project.era === this.town.era))
        return false;
      return this.commit({ townProjectFocus: id });
    },
    acknowledgeFirstLights() {
      if (
        this.town.era !== 'industrial' ||
        !this.town.buildings.powerHouse ||
        this.town.firstLightsSeen
      )
        return false;
      return this.acknowledge(acknowledgementKey.firstLights, {
        town: { ...this.town, firstLightsSeen: true },
      });
    },
    advanceEra(expectedEra) {
      if (this.activeRun) return false;
      if (!this.settleHeld()) return false;
      const at = Date.now();
      const next = advanceEra(this.town, expectedEra);
      return (
        !!next && this.commit({ town: next }, { kind: 'era-advance', data: { expectedEra, at } })
      );
    },
    // Town Honours presentation choices. They never change buildings, rewards or progress.
    // The owner's guestbook reports the server's social counts: different signed-in
    // visitors and different villages visited from this town.
    recordTownSocial(reported) {
      const honours = recordSocial(this.honours, reported);
      return !!honours && this.commit({ honours });
    },
    // `received`: the player distinctions this town may show (usePlayerDistinctions).
    setHonourShowcase(ids, received = {}) {
      const chosen = validShowcase(Array.isArray(ids) ? ids : [], this.honours, { received });
      const showcase = keepUnknownShowcase(chosen, this.honours);
      return this.commit({ honours: { ...this.honours, showcase } });
    },
    // Looking at the collection also acknowledges ranks added by a later update.
    markHonoursSeen(ids = Object.keys(this.honours.earned)) {
      return this.updateEarnedHonours(ids, 'seen', {
        seenGeneration: Math.max(this.honours.seenGeneration, HONOURS_VERSION),
      });
    },
    markHonoursAnnounced(ids) {
      return this.updateEarnedHonours(ids, 'announced');
    },
    updateEarnedHonours(ids, flag, { seenGeneration = this.honours.seenGeneration } = {}) {
      if (!['seen', 'announced'].includes(flag) || !Array.isArray(ids)) return false;
      const changed = ids.filter((id) => this.honours.earned[id] && !this.honours.earned[id][flag]);
      if (!changed.length && seenGeneration === this.honours.seenGeneration) return false;
      const earned = { ...this.honours.earned };
      for (const id of changed) earned[id] = { ...earned[id], [flag]: true };
      return this.commit({ honours: { ...this.honours, earned, seenGeneration } });
    },
    // The player removes a finished monument's scaffolding; the unveiling plays after.
    unveilMonument(id, level) {
      const next = unveilLandmark(this.town, id, level);
      return !!next && this.commit({ town: next });
    },
    acknowledgePresentation(id) {
      const next = acknowledgePresentation(this.town, id);
      return !!next && this.acknowledge(acknowledgementKey.presentation(id), { town: next });
    },
    acknowledgeEra() {
      const town = this.town;
      if (!town.transition?.pending) return false;
      return this.acknowledge(acknowledgementKey.era(town.transition), {
        town: {
          ...town,
          transition: { ...town.transition, pending: false },
        },
      });
    },
    // Saves a saved event's acknowledgement. One that cannot be saved is held for the
    // session, so its cinematic or dialog closes while the receipt stays pending until the
    // next save that works stores it (save).
    acknowledge(key, changes, receipt = null) {
      if (this.commit(changes, receipt)) return true;
      if (!this.heldAcknowledgements.includes(key)) this.heldAcknowledgements.push(key);
      this.heldTown = this.loadedTown;
      return false;
    },
    // What the player already dismissed is settled before a change that would read or alter
    // it, such as a sheriff's office finished after its raid was closed. False while saving
    // still fails: that change must wait too.
    settleHeld() {
      if (this.heldAcknowledgements.length) this.save();
      return !this.heldAcknowledgements.length;
    },
    canPlay(id, mode = 'normal') {
      return !this.newerInCloud && this.mayRun(id, mode);
    },
    // A puzzle that runs goes on, and keeps what it earns, when a newer save turns up.
    mayRun(id, mode) {
      return (
        !this.needsUpdate &&
        this.isUnlocked(id) &&
        (mode === 'continuous' ? this.hasMuseum : !this.records[id] || this.canReplay)
      );
    },
    isUnlocked(id) {
      return Number.isInteger(id) && id >= 1 && id <= this.nextLevel;
    },
    // The persisted fields of this profile, as saved locally and synced.
    profile() {
      return profileData(this);
    },
    // The one evaluation point for state-derived honours, so every action (chests, shop,
    // forge, buildings, powers, victories) is covered. New honours are kept only once stored.
    save() {
      if (this.readOnly || localProfile.writesSuspended) return false;
      const { honours, added } = evaluateHonours(honourState(this), { at: Date.now() });
      const profile = this.profile();
      if (added.length) profile.honours = honours;
      // Acknowledgements held after a failed save are stored with the next save that works.
      // A held raid also pays, so it is settled by its own transaction once saving works.
      const incident = this.town.events[BANDIT_EVENT];
      const raid = acknowledgementKey.raid(incident);
      const raidHeld = this.heldAcknowledgements.includes(raid);
      const held = this.heldAcknowledgements.filter((key) => key !== raid);
      if (held.length) profile.town = presentedTown(profile.town, held);
      const saved = localProfile.save(profile, (integrity) => {
        this.integrity = plainIntegrity(integrity);
      });
      if (saved && added.length) this.honours = honours;
      if (saved && held.length) this.town = presentedTown(this.town, held);
      if (saved && this.heldAcknowledgements.length) this.heldAcknowledgements = [];
      this.saveWarning = saved
        ? ''
        : 'Your progress is not saving. Keep this page open to continue.';
      if (saved && raidHeld) this.markRaidSeen(incident.id);
      return saved;
    },
    exportSave() {
      if (this.readOnly)
        throw new Error('This save cannot be exported by this version of the game.');
      return createSaveFile(this.profile());
    },
    reloadLocal({ preserveUnchanged = false, integrityOnly = false } = {}) {
      // A receipt refresh keeps this game's gameplay, so a chest still on screen is the
      // player's to open: claiming it here would add a second receipt when they do.
      const opening = integrityOnly ? this.pendingChests.map((chest) => chest.id) : [];
      const next = load(localProfile.load(), true, opening);
      if (integrityOnly) {
        this.integrity = next.integrity;
        return;
      }
      // A refresh of the same town (a cloud pull) keeps what the player already dismissed
      // and the next save that works stores it; another town starts with none held.
      if (this.heldAcknowledgements.length && next.loadedTown === this.heldTown) {
        next.heldAcknowledgements = this.heldAcknowledgements;
        next.heldTown = this.heldTown;
      }
      this.$patch((state) => {
        for (const [key, value] of Object.entries(next)) {
          // Journals are immutable transport state; don't stringify historical receipts.
          if (
            preserveUnchanged &&
            key !== 'integrity' &&
            JSON.stringify(state[key]) === JSON.stringify(value)
          )
            continue;
          state[key] = value;
        }
      });
    },
    importSave(text) {
      const parsed = parseSaveFile(text);
      const next = load({ data: parsed }, false);
      // A backup of this same town restores its progress, never fewer honours. Another
      // town's backup replaces the slot's identity and its honours with it.
      // A backup saved before the showcase existed keeps the live one.
      if (townStorage.keepsIdentity(parsed._backupTown))
        next.honours = mergeHonours(
          Array.isArray(parsed.honours?.showcase)
            ? next.honours
            : { ...next.honours, showcase: undefined },
          this.honours,
        );
      // Commit the normalized profile before replacing any live progress.
      try {
        townStorage.import(profileData(next), parsed._backupTown);
      } catch (error) {
        throw new Error(
          // eslint-disable-next-line hollow/french-text -- useSaveImport picks the sentence it shows
          `${error.message || 'The save could not be stored.'} Your current progress has not changed.`,
          { cause: error },
        );
      }
      localProfile.load();
      next.loadedTown = townIdentity();
      next.newerInCloud = this.newerInCloud && next.loadedTown === this.loadedTown;
      this.$patch((state) => Object.assign(state, next));
    },
    collectForgeTNT(now = Date.now()) {
      if (!Number.isSafeInteger(now) || now < 0 || this.activeRun || !this.canCollectForge(now))
        return false;
      const amount = Math.min(
        this.town.forge.charge,
        bonusCapacity(this.town) - this.powers.find((power) => power.id === 'tnt').quantity,
      );
      return this.commit(
        {
          town: {
            ...this.town,
            forge: { ...this.town.forge, charge: this.town.forge.charge - amount },
            lastCollections: { ...this.town.lastCollections, blacksmith: now },
          },
          powers: this.powers.map((power) =>
            power.id === 'tnt' ? { ...power, quantity: power.quantity + amount } : power,
          ),
          honours: creditCounter(this.honours, 'forge', amount),
        },
        { kind: 'forge-collect', data: { at: now, production: PRODUCTION_VERSION } },
      );
    },
    beginRun(mode = 'normal', id = null) {
      if (mode === 'continuous' && !this.canPlay(id, mode)) return false;
      this.settlePendingChests();
      const at = Date.now();
      this.lastChapterReward = null;
      this.issuedRun += 1;
      this.activeRun = this.issuedRun;
      this.continuousRun =
        mode === 'continuous' ? { runId: this.issuedRun, id, credited: 0 } : null;
      this.recordAction('run-start', {
        // An offline replay can be uploaded by a later build with more levels.
        ...(CLIENT_BUILD && mode === 'normal' && this.records[id] && !this.hasMuseum
          ? { clientBuild: CLIENT_BUILD }
          : {}),
        runId: this.issuedRun,
        mode,
        levelId: id,
        at,
      });
      this.save();
      return this.issuedRun;
    },
    endRun(runId) {
      if (this.activeRun === runId) this.activeRun = null;
    },
    recordContinuous({ id, runId, jewels, score, tally = null }) {
      const at = Date.now();
      const run = this.continuousRun;
      if (
        !this.mayRun(id, 'continuous') ||
        !run ||
        run.runId !== runId ||
        run.id !== id ||
        runId !== this.issuedRun ||
        runId <= this.settledRun
      )
        return false;
      if (!Number.isSafeInteger(jewels) || jewels < 0 || !Number.isFinite(score) || score < 0)
        return false;
      const previous = this.continuousRecords[id] ?? { coins: 0, score: 0 };
      const baseCoins = Math.floor(jewels / 10);
      const earned = Math.min(CONTINUOUS_COIN_CAP, baseCoins + miningDepthBonus(baseCoins, id));
      const delta = Math.min(
        CONTINUOUS_COIN_CAP - previous.coins,
        Math.max(0, earned - run.credited),
      );
      const observed = Math.max(run.moonstoneJewels ?? 0, jewels);
      const stock = advanceContinuousMoonstones(
        this.town,
        previous.moonstoneGems ?? 0,
        observed - (run.moonstoneJewels ?? 0),
      );
      const best = Math.max(previous.score, score);
      const claim = tally ? { version: 1, ...runClaim(tally), mine: { ...tally.mine } } : null;
      const changed = claim && JSON.stringify(claim) !== JSON.stringify(run.honours);
      // Observe gems before construction too: building during this run must not
      // retroactively credit gems collected while the workshop was unbuilt.
      const unbuiltObservation =
        !this.town.buildings.moonstoneWorkshop && observed > (run.moonstoneJewels ?? 0);
      const receipt =
        delta ||
        unbuiltObservation ||
        stock.gems !== (previous.moonstoneGems ?? 0) ||
        changed ||
        best > previous.score;
      if (!receipt && previous.score === best && this.continuousRecords[id]) return true;
      return this.commit(
        {
          continuousRun: {
            ...run,
            credited: Math.max(run.credited, earned),
            moonstoneJewels: observed,
            ...(claim ? { honours: claim } : {}),
          },
          continuousRecords: {
            ...this.continuousRecords,
            [id]: {
              ...previous,
              coins: previous.coins + delta,
              score: best,
              ...(stock.gems ? { moonstoneGems: stock.gems } : {}),
            },
          },
          town: {
            ...stock.town,
            coins: Math.min(Number.MAX_SAFE_INTEGER, this.town.coins + delta),
          },
          ...(claim
            ? { honours: creditContinuous(this.honours, run.honours, claim, id, score) }
            : {}),
        },
        receipt
          ? {
              kind: 'continuous',
              data: {
                runId,
                levelId: id,
                jewels,
                score,
                at,
                moonstoneVersion: MOONSTONE_VERSION,
                production: PRODUCTION_VERSION,
                ...(claim ? { honours: claim } : {}),
              },
            }
          : null,
      );
    },
    resetProgress() {
      const next = defaults();
      try {
        townStorage.reset(profileData(next));
      } catch {
        return false;
      }
      localProfile.load();
      next.newerInCloud = this.newerInCloud && townIdentity() === this.loadedTown;
      this.$patch((state) => Object.assign(state, next));
      return true;
    },
    // Refresh the displayed reserve without creating an idle save. Collections and
    // other lasting changes persist it; reloads recalculate from the saved checkpoint.
    accrueSaloonIncome(now = Date.now()) {
      const initialize = this.town.income.at === null && saloonIncomeRate(this.town) > 0;
      const result = settleSaloonIncome(this.town, now);
      if (result.town === this.town) return 0;
      this.town = result.town;
      // Older imports may have no starting timestamp. Establish it once so their
      // earnings survive a reload even before the first collection or town change.
      // The server never sees silent refreshes, so its replay starts income here too.
      if (initialize) {
        this.recordAction('income-start', { at: now });
        this.save();
      }
      return result.earned;
    },
    collectMoonstones(now = Date.now()) {
      const amount = this.town.moonstoneProduction.stored;
      if (
        !amount ||
        !Number.isSafeInteger(now) ||
        now < 0 ||
        !this.town.buildings.moonstoneWorkshop ||
        collectionCooldownRemaining(this.town, 'moonstoneWorkshop', now) ||
        this.town.moonstonesEarned > Number.MAX_SAFE_INTEGER - amount
      )
        return 0;
      const town = earnMoonstones(this.town, amount);
      return this.commit(
        {
          town: {
            ...town,
            moonstoneProduction: { ...town.moonstoneProduction, stored: 0 },
            lastCollections: { ...town.lastCollections, moonstoneWorkshop: now },
          },
        },
        { kind: 'moonstone-collect', data: { at: now, moonstoneVersion: MOONSTONE_VERSION } },
      )
        ? amount
        : 0;
    },
    sellMoonstones(amount) {
      if (!this.town.buildings.moonstoneWorkshop) return false;
      const town = sellMoonstoneBalance(this.town, amount);
      return !!town && this.commit({ town }, { kind: 'moonstone-sell', data: { amount } });
    },
    collectVipSpending(receipt) {
      const at = Date.now();
      const key = vipReceipt(receipt);
      const amount = vipSpend(this.records);
      if (
        !key ||
        this.vipReceipts.includes(key) ||
        !vipVisitBuildings(this.town).includes(receipt.building) ||
        this.town.coins > Number.MAX_SAFE_INTEGER - amount
      )
        return 0;
      const saved = this.commit(
        {
          town: { ...this.town, coins: this.town.coins + amount },
          vipReceipts: [...this.vipReceipts, key].slice(-VIP_RECEIPT_LIMIT),
        },
        {
          kind: 'vip-spend',
          data: { key, buildingId: receipt.building, economyVersion: VIP_SPEND_VERSION, at },
        },
      );
      return saved ? amount : 0;
    },
    collectSaloonIncome(now = Date.now()) {
      if (!Number.isSafeInteger(now) || now < 0 || !this.town.buildings.saloon) return 0;
      this.accrueSaloonIncome(now);
      if (collectionCooldownRemaining(this.town, 'saloon', now)) {
        this.save();
        return 0;
      }
      const coins = Math.min(
        this.town.income.stored ?? 0,
        Number.MAX_SAFE_INTEGER - this.town.coins,
      );
      if (!coins) {
        this.save();
        return 0;
      }
      const town = this.town;
      const saved = this.commit(
        {
          town: {
            ...town,
            income: { ...town.income, stored: town.income.stored - coins },
            coins: town.coins + coins,
            lastCollections: { ...town.lastCollections, saloon: now },
          },
          lastSaloonIncome: coins,
        },
        { kind: 'saloon-collect', data: { at: now } },
      );
      return saved ? coins : 0;
    },
    // A share-link visitor collects up to one hour of income from the reserved coins,
    // once per collection, leaving the rest for the owner. Returns coins moved.
    collectSaloonForVisitor(at, now = Date.now()) {
      if (!Number.isSafeInteger(at) || at <= this.town.saloonVisitAt || !Number.isSafeInteger(now))
        return null;
      let town = this.town,
        coins = 0;
      if (town.buildings.saloon) {
        town = settleSaloonIncome(town, now).town;
        coins = Math.min(
          town.income.stored ?? 0,
          saloonIncomeRate(town),
          Number.MAX_SAFE_INTEGER - town.coins,
        );
        town = {
          ...town,
          coins: town.coins + coins,
          income: { ...town.income, stored: town.income.stored - coins },
        };
      }
      const changes = { town: { ...town, saloonVisitAt: at } };
      if (coins) changes.lastSaloonIncome = coins;
      return this.commit(changes, {
        kind: 'saloon-visitor',
        data: { at: now, visitAt: at },
      })
        ? coins
        : null;
    },
    // Making a hidden find (`HIDDEN_FINDS`: the space-helmet wearer, ...) pays an hour of
    // saloon takings, once per completed puzzle. Returns the coins (0 without saloon
    // takings), or null when already found or not out yet.
    findHidden(id, now = Date.now()) {
      if (!Number.isSafeInteger(now) || !hiddenFindable(this.town, id)) return null;
      const town = this.town,
        run = town.completedRuns,
        coins = Math.min(hiddenFindReward(town, id, 'owner'), Number.MAX_SAFE_INTEGER - town.coins);
      return this.commit(
        { town: { ...town, coins: town.coins + coins, [hiddenFindFields(id).run]: run } },
        { kind: hiddenFindCommands(id).find, data: { at: now, run } },
      )
        ? coins
        : null;
    },
    // A hidden find this player made in another town, redeemed here with the server's
    // signed receipt for half an hour of this town's saloon takings. Older finds than the
    // last one redeemed are ignored, so every poll may offer the same list again.
    redeemHiddenFind(id, find, now = Date.now()) {
      const field = HIDDEN_FINDS[id] && hiddenFindFields(id).visitAt;
      if (
        !field ||
        !Number.isSafeInteger(find?.at) ||
        find.at <= this.town[field] ||
        typeof find.receipt !== 'string' ||
        !Number.isSafeInteger(now)
      )
        return null;
      const town = this.town,
        coins = Math.min(
          hiddenFindReward(town, id, 'visitor'),
          Number.MAX_SAFE_INTEGER - town.coins,
        );
      return this.commit(
        { town: { ...town, coins: town.coins + coins, [field]: find.at } },
        {
          kind: hiddenFindCommands(id).visitor,
          data: { at: now, foundAt: find.at, receipt: find.receipt },
        },
      )
        ? coins
        : null;
    },
    // The guest walked into the village: they arrive once per visit.
    markGuestSeen(at) {
      const guest = this.town.guestVip;
      if (!guest || guest.at !== at || guest.seen) return false;
      return this.commit({ town: { ...this.town, guestVip: { ...guest, seen: true } } });
    },
    personalise(commands, received = {}) {
      let next = this.town;
      const purchases = [];
      const earned = [...Object.keys(this.honours.earned), ...Object.keys(received)];
      for (const command of commands) {
        if (command.kind === 'area') {
          const monumentVersion = command.monumentVersion ?? LANDMARK_PROGRESSION.version;
          const area = AREA_BY_ID[command.id];
          const offer = landmarkOffer(next, area, command.value, monumentVersion);
          if (!offer) return false;
          purchases.push({
            ...command,
            monumentVersion,
            currency: area.currency,
            price: offer.price,
          });
        }
        next = personaliseTown(next, command, CREST_EMBLEM_IDS, earned);
        if (!next) return false;
      }
      return this.commit(
        { town: next },
        purchases.length ? { kind: 'landmark-buy', data: { purchases, at: Date.now() } } : null,
      );
    },
    upgradeBuilding(id, expectedStage) {
      const at = Date.now();
      this.accrueSaloonIncome(at);
      const next = purchase(this.town, id, expectedStage);
      if (!next) return false;
      const hammers = this.rewardProjects(this.town, next);
      // A purchase stays usable in memory when storage fails; save() reports the warning.
      this.town = queueBuildingPresentations(this.town, next);
      if (hammers) this.builderHammers += hammers;
      this.ensureShopStock(false, false);
      this.recordAction('building-buy', {
        buildingId: id,
        expectedStage,
        shopStock: this.shopStock,
        shopVisit: this.shopVisit,
        projectRewards: 1,
        at,
      });
      this.save();
      return true;
    },
    finishConstruction(id, expectedStage) {
      if (!this.settleHeld()) return false;
      const at = Date.now();
      const next = finishConstruction(this.town, id, expectedStage);
      return (
        !!next &&
        this.completeProject(
          next,
          {},
          {
            kind: 'building-finish',
            data: {
              buildingId: id,
              expectedStage,
              projectRewards: 1,
              at,
              production: PRODUCTION_VERSION,
            },
          },
        )
      );
    },
    useBuilderHammer(id, expectedStage) {
      if (this.builderHammers < 1) return false;
      if (!this.settleHeld()) return false;
      const at = Date.now();
      const next = buildWithHammer(this.town, id, expectedStage);
      return (
        !!next &&
        this.completeProject(
          next,
          { builderHammers: this.builderHammers - 1 },
          {
            kind: 'building-hammer',
            data: {
              buildingId: id,
              expectedStage,
              projectRewards: 1,
              at,
              production: PRODUCTION_VERSION,
            },
          },
        )
      );
    },
    // A finished building opens its services, refunds prevented raid losses and restocks
    // the shop; the settled balance and income checkpoint carry over unchanged.
    completeProject(next, extra = {}, receipt = null) {
      this.accrueSaloonIncome(receipt?.data.at ?? Date.now());
      next.coins = this.town.coins;
      next.income = this.town.income;
      const hammers = this.rewardProjects(this.town, next);
      if (hammers)
        extra = {
          ...extra,
          builderHammers: (extra.builderHammers ?? this.builderHammers) + hammers,
        };
      return this.transaction(['town', 'shopStock', 'shopVisit', ...Object.keys(extra)], () => {
        Object.assign(this, extra);
        this.town = queueBuildingPresentations(
          this.town,
          settleForgeProduction(reinforceRaid(next)),
        );
        this.ensureShopStock(false, false);
        if (receipt)
          this.recordAction(receipt.kind, {
            ...receipt.data,
            shopStock: this.shopStock,
            shopVisit: this.shopVisit,
          });
      });
    },
    // Finishing a starter project grants its builder hammers, even past the chest limit;
    // building receipts carry `projectRewards: 1` so the server replay grants them too.
    rewardProjects(before, after) {
      const projects = finishedRewardProjects(before, after);
      const hammers = projects.reduce((sum, project) => sum + project.hammers, 0);
      this.lastProjectReward = hammers
        ? { projects: projects.map((project) => project.id), hammers }
        : null;
      return hammers;
    },
    resolveBandits() {
      if (!this.settleHeld()) return false;
      const at = Date.now();
      this.accrueSaloonIncome(at);
      const previous = this.town;
      const scheduled = scheduleRaid(previous);
      const next = banditEncounter(scheduled);
      if (!next && scheduled === previous) return false;
      return (
        this.commit(
          { town: next ?? scheduled },
          {
            kind: 'raid-encounter',
            data: {
              event: next?.events[BANDIT_EVENT] ?? null,
              nextRaidRun: (next ?? scheduled).nextRaidRun,
              at,
            },
          },
        ) && !!next
      );
    },
    ringTownBell(raidId) {
      if (!this.settleHeld()) return false;
      const at = Date.now();
      const next = ringTownBell(this.town, raidId);
      return !!next && this.commit({ town: next }, { kind: 'raid-bell', data: { raidId, at } });
    },
    markRaidSeen(id) {
      const at = Date.now();
      const event = this.town.events[BANDIT_EVENT];
      if (!event || event.id !== id || event.seen) return false;
      const town = this.town;
      const bounty = Math.min(raidBounty(event), Number.MAX_SAFE_INTEGER - town.coins);
      // Town Guardian counts each incident the town came through completely, in any era.
      return this.acknowledge(
        acknowledgementKey.raid(event),
        {
          town: {
            ...town,
            coins: town.coins + bounty,
            events: { ...town.events, [BANDIT_EVENT]: { ...event, seen: true, bounty } },
          },
          ...(protectedIncident(event) ? { honours: creditCounter(this.honours, 'guardian') } : {}),
        },
        { kind: 'raid-seen', data: { raidId: id, at } },
      );
    },
    ensureShopStock(refresh = false, track = true) {
      if (!this.town.buildings.shop) return;
      if (refresh || this.shopStock.length < shopSlots(this.town.buildings.shop)) {
        const at = Date.now();
        this.shopStock = rollShopStock(
          this.town.buildings.shop,
          Math.random,
          refresh ? [] : this.shopStock,
        );
        this.shopVisit++;
        if (track)
          this.recordAction('shop-stock', {
            stock: this.shopStock,
            visit: this.shopVisit,
            at,
          });
      }
    },
    buyShopItem(id, visit) {
      const at = Date.now();
      const offer = this.shopStock.find((entry) => entry.id === id);
      const item = SHOP_ITEMS.find((entry) => entry.id === id);
      if (
        !this.town.buildings.shop ||
        visit !== this.shopVisit ||
        !offer ||
        offer.sold ||
        !item ||
        shopSpace(this, item) < 1 ||
        this.town.coins < item.price
      )
        return false;
      this.town.coins -= item.price;
      grantReward(this, item);
      offer.sold = true;
      this.recordAction('shop-buy', { itemId: id, visit, at });
      this.save();
      return true;
    },
    markObstaclesSeen(ids) {
      this.seenObstacles = [...new Set([...this.seenObstacles, ...ids])];
      this.save();
    },
    finishTownTour() {
      this.town.tourSeen = true;
      this.save();
    },
    claimChest(id, selection) {
      const at = Date.now();
      const chest = this.pendingChests.find((entry) => entry.id === id);
      if (!chest) return null;
      // Purse tiers are only on the reel once every bonus is stored at capacity.
      const offered =
        !COIN_TIERS.some((tier) => tier.id === selection && tier.scale !== 1) ||
        availableChestDrops(this).some((drop) => drop.id === selection);
      const chosen = offered ? pendingChestReward(selection, chest) : null;
      const fallback = pendingChestReward(chest.items[0].id, chest);
      const selected = chosen ?? fallback;
      const granted = grantReward(this, selected);
      this.pendingChests = this.pendingChests.filter((entry) => entry.id !== id);
      this.recordAction('chest-claim', {
        chestId: chest.id,
        runId: chest.runId,
        source: chest.source,
        levelId: chest.levelId,
        economyVersion: chest.economyVersion ?? 1,
        selection: selected.id,
        at,
      });
      this.save();
      return granted;
    },
    settlePendingChests() {
      return this.pendingChests.map((chest) => ({
        id: chest.id,
        reward: this.claimChest(chest.id),
      }));
    },
    recordVictory({
      id,
      score,
      target,
      starTarget = target,
      combo,
      elapsedMs,
      speedTargetMs,
      runId,
      jewels = 0,
      bonusGems = 0,
      comboCounts = {},
      multiMatchCounts = {},
      chooseRewards = false,
      tally = null,
    }) {
      const at = Date.now();
      if (
        !this.isUnlocked(id) ||
        (this.continuousRun && (runId == null || this.continuousRun.runId === runId))
      )
        return [];
      // Older callers can settle a fresh run; the game always supplies its issued identity.
      if (runId == null) runId = ++this.issuedRun;
      if (runId !== this.issuedRun || runId <= this.settledRun) return [];
      const previous = this.records[id];
      const previousChapter = this.mineStage;
      this.records[id] = {
        score: Math.max(previous?.score ?? 0, score),
        stars: Math.max(previous?.stars ?? 0, getStars(score, starTarget, combo)),
      };
      const validTime = Number.isFinite(elapsedMs) && elapsedMs > 0;
      const bestTimeMs = Math.min(
        previous?.bestTimeMs ?? Infinity,
        validTime ? elapsedMs : Infinity,
      );
      if (Number.isFinite(bestTimeMs)) this.records[id].bestTimeMs = bestTimeMs;
      this.accrueSaloonIncome(at);
      this.town.completedRuns = Math.min(Number.MAX_SAFE_INTEGER, this.town.completedRuns + 1);
      const projects = Object.values(this.town.projects).filter(
        (project) => !constructionReady(project),
      );
      const monuments = Object.keys(this.town.personalisation?.construction ?? {}).filter(
        (id) => monumentWork(this.town, AREA_BY_ID[id])?.ready === false,
      );
      this.town = advanceConstruction(this.town);
      this.town = advanceMonumentWorks(this.town);
      this.town = advanceMoonstoneProduction(advanceForge(this.town));
      this.endRun(runId);
      this.ensureShopStock(true, false);
      this.lastConstruction = projects.map((project) => ({
        id: project.id,
        stage: project.stage,
        wins: Math.min(constructionRuns(project), project.wins + 1),
        required: constructionRuns(project),
        ready: constructionReady(this.town.projects[project.id]),
      }));
      // Monuments report the same progress shape, named by their design.
      for (const id of monuments) {
        const work = monumentWork(this.town, AREA_BY_ID[id]);
        if (work)
          this.lastConstruction.push({
            id,
            monument: areaChoice(this.town, AREA_BY_ID[id]),
            ...(commissionFor(id) ? { commission: true } : {}),
            stage: work.level,
            wins: work.wins,
            required: work.required,
            ready: work.ready,
          });
      }
      this.lastChapterReward =
        this.mineStage > previousChapter
          ? { chapter: this.mineStage, gift: grantChapterGift(this, this.mineStage) }
          : null;
      const rewards = [];
      const receiptChests = [];
      for (const { source, label } of runChests(score, target, elapsedMs, speedTargetMs)) {
        const rolled =
          this.chestsWithoutBuilderHammer >= 9
            ? CHEST_DROPS.find(
                (drop) =>
                  drop.id ===
                  (chestRewardFits(this, chestReward('builder-hammer'))
                    ? 'builder-hammer'
                    : 'coins'),
              )
            : rollChestReward(Math.random, this);
        this.chestsWithoutBuilderHammer =
          rolled.kind === 'builder-hammer' ? 0 : Math.min(9, this.chestsWithoutBuilderHammer + 1);
        const reward = chestReward(rolled.id, id, CHEST_ECONOMY_VERSION, this.town.era);
        receiptChests.push({ source, rewardId: reward.id });
        const drop = chooseRewards
          ? { id: reward.id, kind: reward.kind, label: reward.label, quantity: reward.quantity }
          : grantReward(this, reward);
        const chest = {
          id: `${runId}-${source}`,
          label,
          runId,
          levelId: id,
          economyVersion: CHEST_ECONOMY_VERSION,
          era: this.town.era,
          count: 1,
          source,
          items: [drop],
        };
        if (chooseRewards) this.pendingChests.push(chest);
        rewards.push(chest);
      }
      this.town.coins = Math.min(
        Number.MAX_SAFE_INTEGER,
        this.town.coins + miningPayout(jewels, bonusGems, comboCounts, multiMatchCounts, id),
      );
      this.settledRun = runId;
      // Gems, fusions and mine elements count once, with this settled normal victory.
      // The receipt carries the run's claim, so the server credits its own counters
      // when this victory syncs, including after offline play.
      if (tally) this.honours = creditRun(this.honours, tally);
      this.town = queueCampaignPresentations(this.town, this.records);
      this.recordAction('victory', {
        moonstoneVersion: MOONSTONE_VERSION,
        production: PRODUCTION_VERSION,
        runId,
        levelId: id,
        score,
        target,
        starTarget,
        combo,
        elapsedMs,
        speedTargetMs,
        jewels,
        bonusGems,
        comboCounts,
        multiMatchCounts,
        chooseRewards,
        chests: receiptChests,
        ...(tally ? { honours: runClaim(tally) } : {}),
        // Queued offline receipts keep the chest terms they were earned under.
        economyVersion: CHEST_ECONOMY_VERSION,
        shopStock: this.shopStock,
        shopVisit: this.shopVisit,
        at,
      });
      // Campaign, chest rewards, and town income move together before any reveal.
      this.save();
      return rewards;
    },
  },
});
