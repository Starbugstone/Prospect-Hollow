<template>
  <aside
    v-if="ready && !handingOver && !game.sessionActive && cloud.sessionExpired"
    class="save-recovery-toast"
    role="status"
  >
    <GameIcon name="cloud" />
    <p>
      {{ t('Your session expired. Keep playing offline; sign in again to resume cloud saving.') }}
    </p>
    <button class="save-recovery-compare" @click="accountOpen = true">
      {{ t('Sign in again') }}
    </button>
  </aside>
  <aside
    v-else-if="ready && !handingOver && !game.sessionActive && blockedUpload"
    class="save-recovery-toast"
    role="alert"
  >
    <GameIcon name="cloud" />
    <p>
      {{ t('Cloud saving is paused. Your progress is saved on this device.') }}
      {{ t(activeMeta.uploadError.message) }}
    </p>
    <button
      class="save-recovery-compare"
      @click="syncNow({ retryRejected: true })"
      :disabled="cloud.busy"
    >
      {{ t('Retry cloud saving') }}
    </button>
  </aside>
  <aside
    v-else-if="ready && !handingOver && recoveryToast"
    class="save-recovery-toast"
    role="status"
  >
    <GameIcon name="devices" />
    <p>
      {{
        t(
          activeMeta.conflict
            ? 'You played {town} on another device. That save will load when you return to the village.'
            : activeMeta.desyncNotice === 'support'
              ? 'Support updated {town} in the cloud, so we loaded that save. Your previous progress is kept as a backup.'
              : activeMeta.desyncNotice === 'correction'
                ? 'Some recent progress in {town} could not be verified, so we loaded the corrected cloud save. Your previous copy is kept as a backup.'
                : activeMeta.winsKept
                  ? 'You played {town} on another device, so we loaded that save. What you won on this device was added to it.'
                  : 'You played {town} on another device, so we loaded that save.',
          { town: townName },
        )
      }}
    </p>
    <button
      v-if="!activeMeta.conflict && !UNCHOSEN_LOADS.includes(activeMeta.desyncNotice)"
      class="save-recovery-compare"
      @click="recoveryOpen = true"
    >
      {{ t('Compare saves') }}
    </button>
    <button
      v-if="!activeMeta.conflict"
      class="save-recovery-dismiss"
      :aria-label="t('Dismiss')"
      :title="t('Dismiss')"
      @click="dismissRecovery"
    >
      <GameIcon name="close" />
    </button>
  </aside>
  <main v-if="!ready" class="town-launch-screen">
    <section class="town-tab-notice" aria-live="polite" :aria-busy="opening">
      <img class="town-tab-gem" src="/art/amethyst.svg" alt="" />
      <p class="town-tab-brand">PROSPECT HOLLOW</p>
      <h1>
        {{
          opening
            ? t(takingOver ? 'Moving {town} here…' : 'Opening {town}…', { town: townName })
            : blocked
              ? t(moved ? 'Play moved to another window' : '{town} is open in another tab', {
                  town: townName,
                })
              : t('Unable to open this town')
        }}
      </h1>
      <template v-if="opening">
        <p>
          {{
            t(
              takingOver
                ? 'Waiting for the other window to finish its move and save your progress.'
                : 'Preparing your saved town on this device.',
            )
          }}
        </p>
      </template>
      <template v-else-if="blocked">
        <p>
          {{
            t(
              moved
                ? 'This window is paused while you play in the other one.'
                : 'Only one tab plays a town at a time, so no progress gets lost.',
            )
          }}
        </p>
        <p v-if="transferError" role="alert">{{ t(transferError) }}</p>
        <div class="town-tab-actions">
          <button class="town-tab-primary" @click="activate({ takeOver: true })">
            {{ t('Play here instead') }}
          </button>
          <button v-if="cloud.account" @click="accountOpen = true">
            {{ t('Play another town') }}
          </button>
        </div>
      </template>
      <template v-else>
        <p role="alert">{{ t(notice) }}</p>
        <p>{{ t('Your saved progress has been kept.') }}</p>
        <div class="town-tab-actions">
          <button class="town-tab-primary" @click="start">{{ t('Try again') }}</button>
          <button @click="accountOpen = true">
            {{ t(cloud.account ? 'My towns' : 'Protect my progress') }}
          </button>
        </div>
      </template>
    </section>
  </main>
  <div v-if="handingOver" class="town-handoff-overlay" role="status">
    {{ t('Saving your game for the other window…') }}
  </div>
  <App
    v-if="ready"
    :key="viewVersion"
    :suspended="handingOver || accountOpen || communityOpen || recoveryOpen"
    :resume-puzzle="resumePuzzle"
  />
  <SaveRecoveryDialog
    v-if="recoveryOpen && ready"
    @close="recoveryOpen = false"
    @keep="
      recoveryOpen = false;
      dismissRecovery();
    "
  />
  <AccountPanel
    v-if="accountOpen"
    :login-link="loginLink"
    :email-link="emailLink"
    :section="accountSection"
    :writable="ready"
    @close="accountOpen = false"
    @changed="reload"
    @signed-in="signedIn"
    @login-link-dropped="openedLink = null"
    @email-link-used="emailLink = ''"
    @recovery="
      accountOpen = false;
      recoveryOpen = true;
    "
    @community="
      communityOpen = true;
      accountOpen = false;
    "
  />
  <CommunityPanel
    v-if="communityOpen && cloud.account"
    :key="cloud.account.id"
    @close="communityOpen = false"
    @share="openSharing"
  />
</template>
<script setup>
import { computed, ref, nextTick, onMounted, onBeforeUnmount, provide, reactive, watch } from 'vue';
import App from '../App.vue';
import { useCampaignStore } from '../stores/campaignStore';
import { useGameStore } from '../stores/gameStore';
import {
  cloud,
  configureSync,
  missedSession,
  refreshAccount,
  recheckMissingTown,
  freshSync,
  rescueWins,
  syncNow,
  cacheTown,
  updateSaveStatus,
} from '../services/cloudProfile';
import { townStorage, townKey, TOWN_CHANGED, ACCOUNT_KEY } from '../services/townStorage';
import { t } from '../i18n';
import { localProfile } from '../services/localProfile';
import { townCoordinator } from '../services/townCoordinator';
import { createTownHandoff } from '../services/townHandoff';
import { createPuzzleKeeper, restorePuzzle } from '../services/puzzleKeeper';
import { createSyncScheduler } from '../services/syncScheduler';
import { deferSync } from '../services/syncIdle';
import { describeSaveState } from '../services/saveStatus';
import {
  UNCHOSEN_LOADS,
  checksCloudOnReturn,
  storedInFull,
  uploadBlocked,
} from '../services/syncService';
import { isPlayRoute, navigate, syncTownParam } from '../services/appRoute';
import { receivedDistinctions } from '../data/playerDistinctions';
import { SAVE_SCHEMA_VERSION } from '../data/saveFormat';
import GameIcon from './GameIcon.vue';
import { asyncGameDialog } from '../services/asyncGameView';
import {
  BEFORE_RELOAD,
  KEEP_PROGRESS,
  UNSAVED,
  UNSAVED_SESSION,
  reloadForUpdate,
} from '../composables/usePageReload';
const AccountPanel = asyncGameDialog(() => import('./account/AccountPanel.vue'), 'Mayor’s Office');
const CommunityPanel = asyncGameDialog(
  () => import('./community/CommunityPanel.vue'),
  'Shared towns',
);
const SaveRecoveryDialog = asyncGameDialog(
  () => import('./account/SaveRecoveryDialog.vue'),
  'Save history',
);
townStorage.setWriteGuard(townCoordinator.owns);
const campaign = useCampaignStore(),
  game = useGameStore();
const accountOpen = ref(false),
  // The town section the account panel opens on, such as 'sharing'; cleared on close.
  accountSection = ref(''),
  recoveryOpen = ref(false),
  communityOpen = ref(false),
  viewVersion = ref(0),
  openedLink = ref(null),
  emailLink = ref(''),
  ready = ref(false),
  opening = ref(true),
  blocked = ref(false),
  moved = ref(false),
  takingOver = ref(false),
  handingOver = ref(false),
  transferError = ref(''),
  notice = ref('This town is open in another tab.');
// Whoever signs in or out next must not be offered the link of the player before.
const loginLink = computed(() =>
  openedLink.value?.session === cloud.session ? openedLink.value.login : '',
);
// Metadata only, parsed once per stored save (see townStorage.activeMeta).
const activeMeta = computed(() => {
  void cloud.storageVersion;
  return townStorage.activeMeta();
});
const blockedUpload = computed(() => uploadBlocked(activeMeta.value));
const accountTown = computed(() => !!cloud.account && activeMeta.value?.owner === cloud.account.id);
const townName = computed(() => activeMeta.value?.name || t('Your town'));
const shared = computed(() => accountTown.value && !!activeMeta.value?.isPublic);
watch(accountOpen, (open) => {
  if (!open) accountSection.value = '';
});
// Every "Share my town" button opens the sharing switch of the town being played.
function openSharing() {
  communityOpen.value = false;
  accountSection.value = 'sharing';
  accountOpen.value = true;
}
function openCommunity() {
  if (!cloud.account || cloud.sessionExpired) {
    accountSection.value = 'community';
    accountOpen.value = true;
  } else communityOpen.value = true;
}
function signedIn() {
  if (accountSection.value === 'community') {
    communityOpen.value = true;
    accountOpen.value = false;
  }
}
const saveState = computed(() =>
  describeSaveState({
    signedIn: !!cloud.account,
    sessionExpired: cloud.sessionExpired,
    accountTown: accountTown.value,
    status: cloud.status,
    meta: activeMeta.value,
  }),
);
// Never cover an active puzzle; the notice waits for the village.
const recoveryToast = computed(
  () =>
    accountTown.value &&
    !game.sessionActive &&
    (activeMeta.value.conflict || activeMeta.value.desyncNotice) &&
    !recoveryOpen.value,
);
// Before a reload: stores the open town and its unfinished puzzle, and says what would still be
// lost. A town from a newer version, or one that could not be read, never stores what is played.
provide(KEEP_PROGRESS, () => {
  if (!ready.value) return '';
  if (campaign.readOnly) return UNSAVED_SESSION;
  const stored = !campaign.saveWarning || campaign.save();
  return stored && puzzleKeeper.keptForReload() ? '' : UNSAVED;
});
// The address gives up an emailed link at once, for it signs in whoever has it. A reload that
// fetches the missing panel gets it back, and takes it out again.
provide(BEFORE_RELOAD, () => {
  const link = new URLSearchParams();
  if (loginLink.value) link.set('login', loginLink.value);
  if (emailLink.value) link.set('email', emailLink.value);
  if (`${link}`) setAddress(`#${link}`);
});
// Account controls live in the village save pill and the settings drawer.
provide('cloudAccount', {
  townName,
  accountTown,
  // Whether the town being played is backed up and open to visitors.
  shared,
  saveState,
  cloudAt: computed(() => (activeMeta.value?.cloudAt ?? 0) * 1000),
  signedIn: computed(() => !!cloud.account),
  accountId: computed(() => cloud.account?.id ?? null),
  // The player's own distinctions, kept with the account record for offline play.
  distinctions: computed(() => receivedDistinctions(cloud.account)),
  canSync: computed(
    () =>
      accountTown.value &&
      ready.value &&
      !handingOver.value &&
      !cloud.busy &&
      !cloud.sessionExpired,
  ),
  canOpen: computed(() => !campaign.readOnly),
  canReview: computed(() => ready.value && !handingOver.value && !game.sessionActive),
  sync: () => syncNow({ retryRejected: true }),
  open: () => {
    accountOpen.value = true;
  },
  // The player's profile, data, devices and account deletion.
  openOffice: () => {
    accountSection.value = 'office';
    accountOpen.value = true;
  },
  openRecovery: () => {
    if (!game.sessionActive) recoveryOpen.value = true;
  },
  openCommunity,
  openSharing,
});
watch(
  townName,
  (name) => {
    document.title = `${name} · Prospect Hollow`;
  },
  { immediate: true },
);
let stopMetadataObserver,
  handoff,
  loadedKey,
  activation = Promise.resolve(),
  lastResume = 0;
// A kept puzzle waits on the home page until the player enters the game or starts another.
let puzzleWaiting = false;
watch(
  () => game.sessionActive,
  (active) => active && (puzzleWaiting = false),
  { flush: 'sync' },
);
const puzzleKeeper = createPuzzleKeeper({
  game,
  playing: () => ready.value && !handingOver.value && !campaign.readOnly && !puzzleWaiting,
});
function resumePuzzle() {
  if (!puzzleWaiting) return false;
  puzzleWaiting = false;
  restorePuzzle(game);
  puzzleKeeper.sync();
  return game.sessionActive;
}
const canSync = () => ready.value && !handingOver.value && !campaign.readOnly;
const scheduler = createSyncScheduler({
  pending: () => {
    if (
      !canSync() ||
      !cloud.account ||
      cloud.sessionExpired ||
      blockedUpload.value ||
      !townStorage.canWrite()
    )
      return false;
    const meta = townStorage.activeMeta();
    return (
      meta?.owner === cloud.account.id &&
      !meta.missing &&
      (meta.pending || (meta.conflict ? storedInFull(game, campaign) : meta.dirty))
    );
  },
  sync: syncNow,
});
const RESCUE_WAIT = 4000;
let rescuing = false;
// Whether the campaign holds the selected town. Until it does, a sync result must not reach the
// town that was open before: its progress would be stored as the next town's.
let townOpen = false;
function activate({ takeOver = false } = {}) {
  activation = activation
    .catch(() => {})
    .then(async () => {
      if (ready.value && loadedKey === townStorage.selectedKey()) return;
      opening.value = true;
      takingOver.value = takeOver;
      transferError.value = '';
      blocked.value = false;
      ready.value = false;
      townOpen = false;
      puzzleWaiting = false;
      const release = localProfile.suspendWrites();
      try {
        // Dispose renderers before releasing ownership. Cleanup cannot write a stale save.
        await nextTick();
        await townCoordinator.release();
        loadedKey = townStorage.selectedKey();
        const acquired =
          takeOver && handoff
            ? await handoff.openHere(loadedKey)
            : await townCoordinator.acquire(loadedKey);
        if (!acquired) {
          blocked.value = true;
          if (takeOver && !handoff)
            transferError.value =
              'This browser cannot transfer between windows. Close the other window, then try again.';
          return;
        }
        // Before anything is played or bought here, which a changed cloud save would replace.
        rescuing = true;
        await rescueWins(RESCUE_WAIT);
        rescuing = false;
        if (loadedKey !== townStorage.selectedKey()) {
          activate();
          return;
        }
        release();
        openTown();
        if (await updateGame()) return;
        if (!campaign.readOnly) {
          townStorage.ensure(campaign.profile());
          puzzleWaiting = !restorePuzzle(game, { inGame: isPlayRoute() });
          // A puzzle is played at the game's address, where a reload finds it again.
          if (game.sessionActive) navigate(true);
        }
        moved.value = false;
        ready.value = true;
        puzzleKeeper.sync();
        syncTownParam();
        // The renderer gets the first boot/switch frames before cloud work starts.
        deferSync();
        if (cloud.account && canSync()) {
          void syncNow();
          recheckMissingTown().catch(() => {});
        }
      } catch (error) {
        notice.value = error.message;
        if (takeOver) {
          blocked.value = true;
          transferError.value = error.message;
        }
      } finally {
        release();
        opening.value = false;
        takingOver.value = false;
        schedule();
      }
    });
  return activation;
}
// What a player earns, spends or builds; income that grows by itself is not theirs to lose yet.
const playedHere = () => {
  const { records, powers, builderHammers, pendingChests, settledRun, town } = campaign.profile();
  const { coins, moonstones, completedRuns, buildings, buildingEras, landmarks } = town;
  return JSON.stringify([
    [records, powers, builderHammers, pendingChests, settledRun],
    [coins, moonstones, completedRuns, buildings, buildingEras, landmarks, town.era],
  ]);
};
// How a read-only town looked when it was opened, or when a newer cloud copy replaced it here.
let openedWith = '';
function openTown() {
  campaign.reloadLocal();
  townOpen = true;
  noteNewerSave();
  openedWith = campaign.readOnly ? playedHere() : '';
}
function noteNewerSave() {
  // Another tab may have found the cloud town deleted.
  if (loadedKey === townStorage.selectedKey() && townStorage.activeMeta()?.missing)
    cloudCopies.delete(loadedKey);
  campaign.newerInCloud = !!cloudCopies.get(loadedKey)?.newer;
}
async function prepareHandoff(key, checkDeadline) {
  const check = () => {
    checkDeadline();
    if (!ready.value || key !== townStorage.selectedKey() || !townCoordinator.owns(key))
      throw new Error('The selected town changed. Try opening it again.');
  };
  check();
  handingOver.value = true;
  accountOpen.value = false;
  recoveryOpen.value = false;
  communityOpen.value = false;
  scheduler.schedule();
  try {
    await nextTick(); // Pause inputs; a move already accepted may finish normally.
    if (game.animationInProgress || game.pendingBoardState) {
      await new Promise((resolve, reject) => {
        const stop = watch(
          () => game.animationInProgress || !!game.pendingBoardState,
          (busy) => {
            if (!busy) {
              clearTimeout(timer);
              stop();
              resolve();
            }
          },
          { flush: 'post' },
        );
        const timer = setTimeout(() => {
          stop();
          reject(new Error('The current move is still finishing. Try again shortly.'));
        }, 5000);
      });
    }
    await townCoordinator.drain(key);
    check();
    // A read-only town is given up untouched, so the window that can save it gets it. Anything
    // played here lives in this window only: then the player closes it when they are done.
    if (campaign.readOnly) {
      if (game.sessionActive || playedHere() !== openedWith)
        throw new Error(
          'The other window has progress that cannot be saved. Finish there and close it, then try again.',
        );
    } else {
      game.syncContinuous();
      campaign.accrueSaloonIncome();
      const puzzle = game.captureHandoff();
      if (!campaign.save())
        throw new Error('Your progress could not be saved. Keep playing in the original window.');
      // One still waiting is stored already, with the rules it was made by.
      if (!puzzleWaiting) townStorage.handoff(puzzle);
    }
    const resumeWrites = localProfile.suspendWrites();
    try {
      ready.value = false;
      townOpen = false;
      puzzleWaiting = false;
      blocked.value = true;
      moved.value = true;
      transferError.value = '';
      await nextTick(); // Dispose renderers and invalidate old asynchronous moves before unlock.
    } finally {
      resumeWrites();
    }
  } finally {
    handingOver.value = false;
    schedule();
  }
}
// A town saved by a newer version: reload the page once, which loads that version. When this
// same version comes back (the host still serves it, or was rolled back), a second try would
// change nothing, so the town stays open to look at.
const UPDATE_TRIED = 'prospect-update-tried';
async function updateGame() {
  try {
    if (!campaign.needsUpdate) sessionStorage.removeItem(UPDATE_TRIED);
    else if (!sessionStorage.getItem(UPDATE_TRIED))
      return await reloadForUpdate(() => {
        if (!campaign.needsUpdate || game.sessionActive || sessionStorage.getItem(UPDATE_TRIED))
          return false;
        sessionStorage.setItem(UPDATE_TRIED, '1');
        // The reload opens the town its address names.
        syncTownParam();
        return true;
      });
  } catch {
    // Without session storage a reload could repeat for ever, so there is none.
  }
  return false;
}
// The newest cloud copy seen of each account town, and whether this version cannot read it. It
// outlives a switch to another town and back while that copy still waits.
const cloudCopies = new Map();
// Before a puzzle: another device may have saved this town, perhaps with a newer version, and
// what is won on an old copy cannot join it. Offline or slow, the puzzle starts anyway. False
// when it must not: the player went elsewhere, or this window no longer plays that town.
const PUZZLE_WAIT = 3000;
// Kept here, as a town the check refreshed gets a new App while the puzzle still waits.
// `between`: from one puzzle to the next, without a visit to the village.
const puzzleEntry = reactive({ asked: false, between: false });
let puzzleAsked = null;
const endAsking = () => {
  puzzleAsked = null;
  puzzleEntry.asked = false;
};
provide('puzzleEntry', puzzleEntry);
provide('beforePuzzle', async () => {
  if (puzzleAsked) return false;
  const asked = (puzzleAsked = {}),
    key = townStorage.selectedKey();
  puzzleEntry.asked = true;
  try {
    if (!game.sessionActive && accountTown.value && canSync() && navigator.onLine)
      await freshSync(PUZZLE_WAIT);
    await nextTick(); // The App of a replaced town ends its puzzle as it goes.
    return (
      puzzleAsked === asked &&
      ready.value &&
      !handingOver.value &&
      key === townStorage.selectedKey() &&
      townStorage.canWrite() &&
      !(accountOpen.value || recoveryOpen.value || communityOpen.value)
    );
  } finally {
    if (puzzleAsked === asked) endAsking();
  }
});
provide('cancelPuzzle', () => {
  endAsking();
  puzzleEntry.between = false;
});
function reload() {
  if (loadedKey !== townStorage.selectedKey() || !ready.value) {
    activate();
    return;
  }
  const release = localProfile.suspendWrites();
  try {
    game.exitLevel();
    openTown();
    void updateGame();
    viewVersion.value++;
  } finally {
    // Vue unmounts the old view and mounts the replacement on its next flush.
    // Their income/cleanup hooks must not echo a stale snapshot into another tab.
    nextTick(release);
  }
}
function dismissRecovery() {
  const meta = activeMeta.value;
  if (meta?.owner && ready.value)
    townStorage.mutate(meta.id, meta.owner, (entry) => {
      entry.meta.desyncNotice = false;
    });
}
function retrySave() {
  if (!campaign.saveWarning || game.sessionActive || !canSync()) return;
  if (loadedKey === townStorage.selectedKey()) campaign.save();
}
function configureTownSync() {
  configureSync({
    retrySave,
    targets: (owner) => {
      const meta = townStorage.activeMeta();
      return meta?.owner === owner ? [{ meta }] : [];
    },
    eligible: (id, owner) =>
      (rescuing || canSync()) && townStorage.selectedKey() === townKey(id, owner),
    run: (id, owner, operation) => townCoordinator.run(townKey(id, owner), operation),
    canApply: (id) =>
      !townOpen || townStorage.activeMeta().id !== id || storedInFull(game, campaign),
    cloudRead: (id, owner, profile, revision) => {
      const key = townKey(id, owner);
      if (!profile) cloudCopies.delete(key);
      // A slow answer may be older than what is known already.
      else if (!(revision < cloudCopies.get(key)?.revision))
        cloudCopies.set(key, { revision, newer: profile.schemaVersion > SAVE_SCHEMA_VERSION });
      if (key === loadedKey) noteNewerSave();
    },
    integrityApplied: (id) => {
      if (townOpen && townStorage.activeMeta()?.id === id)
        campaign.reloadLocal({ integrityOnly: true });
    },
    applied: (id) => {
      if (townStorage.activeMeta().id === id) reload();
    },
  });
}
try {
  configureTownSync();
} catch (error) {
  cloud.error = error.message;
}
function schedule() {
  cloud.storageVersion++;
  if (!cloud.busy) updateSaveStatus();
  if (loadedKey && loadedKey !== townStorage.selectedKey()) {
    handoff?.cancel();
    activate();
  }
  scheduler.schedule();
}
// Follow the account stored for every tab.
function followStoredAccount() {
  configureTownSync();
  if (loadedKey !== townStorage.selectedKey()) activate();
  scheduler.schedule();
  if (cloud.account)
    refreshAccount().catch((error) => {
      cloud.error = error.message;
    });
}
function resume() {
  if (document.hidden) return;
  // A frozen or suspended tab may have missed the storage event of another tab's sign-in.
  if (missedSession()) followStoredAccount();
  if (!cloud.account || cloud.sessionExpired || !canSync()) return;
  retrySave();
  scheduler.resume();
  // Check only on return, at most once per minute, never on every local checkpoint or
  // storage event.
  const meta = townStorage.activeMeta();
  if (checksCloudOnReturn(meta) && Date.now() - lastResume > 60000) {
    lastResume = Date.now();
    syncNow();
  }
}
function fromOtherTab(event) {
  // A tab that left the stored account only follows another sign-in.
  if ((event.key === ACCOUNT_KEY || event.key === null) && (cloud.account || missedSession()))
    followStoredAccount();
  if (loadedKey === townStorage.selectedKey()) noteNewerSave();
  // Another town's writes never reload this renderer or schedule its uploads.
  cloud.storageVersion++;
  if (!cloud.busy) updateSaveStatus();
}
async function openRequestedTown(initial = false) {
  let id = new URL(location.href).searchParams.get('play');
  if (!id && initial && cloud.account && !townStorage.hasSelection())
    id = townStorage.preferredTown(cloud.account.id)?.meta.id;
  if (id && cloud.account && townStorage.selectedKey() !== townKey(id, cloud.account.id)) {
    await cacheTown({ townId: id });
    townStorage.select(id, cloud.account.id);
  }
  townStorage.pinSelection();
}
function start() {
  opening.value = true;
  blocked.value = false;
  // A cached selection (including a URL opened in another tab) is entirely local.
  openRequestedTown(true)
    .then(activate)
    .catch((error) => {
      opening.value = false;
      notice.value = error.message;
    });
  if (cloud.account)
    refreshAccount().catch((error) => {
      cloud.error = error.message;
      if (cloud.sessionExpired) updateSaveStatus();
      else cloud.status = 'offline';
    });
}
// Sign-in (#login=) and email change (#email=) links open the account panel.
function readLink() {
  const hash = new URLSearchParams(location.hash.slice(1));
  const login = hash.get('login'),
    email = hash.get('email');
  if (!login && !email) return;
  if (login) openedLink.value = { login, session: cloud.session };
  if (email) emailLink.value = email;
  accountOpen.value = true;
  setAddress('');
}
function setAddress(hash) {
  history.replaceState(null, '', location.pathname + location.search + hash);
}
watch(
  () => cloud.account?.id,
  (next, previous) => {
    if (previous && !next) communityOpen.value = false;
    openRequestedTown()
      .then(activate)
      .catch((error) => {
        cloud.error = error.message;
      });
  },
);
// A cloud copy waits for both (storedInFull). The save event of a recovered save comes
// before its warning clears, so it cannot start that sync itself.
watch([() => game.sessionActive, () => !!campaign.saveWarning], ([active], [wasActive]) => {
  deferSync();
  if (wasActive) retrySave();
  if (!active) schedule();
  // A newer save that could not load during the puzzle: nothing else asks for it again when the
  // town has no changes of its own.
  if (wasActive && !active && campaign.newerInCloud) void freshSync(PUZZLE_WAIT);
});
onMounted(() => {
  stopMetadataObserver = townStorage.observeMetadata();
  if (typeof BroadcastChannel === 'function')
    handoff = createTownHandoff({ coordinator: townCoordinator, prepare: prepareHandoff });
  window.addEventListener(TOWN_CHANGED, schedule);
  window.addEventListener('storage', fromOtherTab);
  window.addEventListener('online', resume);
  window.addEventListener('pageshow', resume);
  window.addEventListener('hashchange', readLink);
  document.addEventListener('visibilitychange', resume);
  readLink();
  start();
});
onBeforeUnmount(() => {
  stopMetadataObserver?.();
  puzzleKeeper.dispose();
  handoff?.dispose();
  scheduler.dispose();
  townCoordinator.release();
  window.removeEventListener(TOWN_CHANGED, schedule);
  window.removeEventListener('storage', fromOtherTab);
  window.removeEventListener('online', resume);
  window.removeEventListener('pageshow', resume);
  window.removeEventListener('hashchange', readLink);
  document.removeEventListener('visibilitychange', resume);
});
</script>
<style>
.save-recovery-toast {
  position: fixed;
  top: max(12px, env(safe-area-inset-top));
  left: 50%;
  z-index: 150;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: max-content;
  max-width: calc(100vw - max(24px, 2 * env(safe-area-inset-left), 2 * env(safe-area-inset-right)));
  box-sizing: border-box;
  padding: 0.55rem 0.6rem 0.55rem 1rem;
  color: #fff7df;
  background: #183832;
  border-radius: 14px;
  box-shadow: 0 10px 30px #0005;
  font: 0.9rem/1.4 system-ui;
}
.save-recovery-toast > svg {
  width: 20px;
  height: 20px;
}
.save-recovery-toast p {
  margin: 0;
}
.save-recovery-toast button {
  flex-shrink: 0;
  display: grid;
  place-items: center;
  min-height: 36px;
  padding: 0.4rem 0.9rem;
  font: 600 0.85rem system-ui;
  border: 0;
  border-radius: 999px;
  cursor: pointer;
}
.save-recovery-compare {
  background: #e9c46a;
  color: #183832;
}
.save-recovery-dismiss {
  width: 36px;
  padding: 0;
  background: #ffffff1a;
  color: #fff7df;
}
.save-recovery-dismiss svg {
  width: 16px;
  height: 16px;
}
.save-recovery-toast button:disabled {
  opacity: 0.6;
  cursor: default;
}
.save-recovery-toast button:focus-visible {
  outline: 3px solid #e9c46a;
  outline-offset: 2px;
}
@media (max-width: 560px) {
  .save-recovery-toast {
    flex-wrap: wrap;
    width: calc(100vw - 24px);
  }
  .save-recovery-toast p {
    flex: 1 1 12rem;
  }
}
.town-handoff-overlay {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: grid;
  place-items: center;
  padding: 2rem;
  background: #fffdf6e8;
  color: #294139;
  text-align: center;
  font: 1.2rem/1.5 system-ui;
}
.town-launch-screen {
  min-height: 100dvh;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  padding: clamp(1rem, 4vw, 3rem);
  background: radial-gradient(ellipse at top, #e9eddc, #f6f1e6 65%);
  color: #294139;
}
.town-tab-notice {
  width: min(100%, 36rem);
  box-sizing: border-box;
  padding: clamp(1.4rem, 4vw, 3rem);
  text-align: center;
  font: 1rem/1.65 system-ui;
  background: #fffdf6;
  border: 1px solid #d9d6c1;
  border-radius: 1.5rem;
  box-shadow: 0 1rem 3rem #1838320d;
}
.town-tab-gem {
  width: 3.5rem;
  height: 3.5rem;
}
.town-tab-brand {
  color: #896b38;
  letter-spacing: 0.2em;
  font-size: 0.75rem;
}
.town-tab-notice h1 {
  font:
    clamp(1.6rem, 4vw, 2.1rem)/1.25 Georgia,
    serif;
  margin: 1rem 0;
}
.town-tab-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 0.6rem;
  margin-top: 1.5rem;
}
.town-tab-actions button {
  padding: 0.8rem 1rem;
  cursor: pointer;
  font: inherit;
  background: #fffdf6;
  color: #294139;
  border: 1px solid #bdc6b4;
  border-radius: 0.65rem;
}
.town-tab-actions .town-tab-primary {
  background: #315940;
  color: #fffdf6;
  border-color: #315940;
}
.town-tab-actions button:focus-visible {
  outline: 3px solid #ab813e;
  outline-offset: 3px;
}
</style>
