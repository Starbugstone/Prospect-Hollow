<template>
  <div
    class="app-shell"
    :style="{
      ...(game.sessionActive ? mineThemeAppearance(currentConfig?.theme).style : {}),
      '--mine-header-height': `${mineHeaderHeight}px`,
    }"
    :data-mine-theme="game.sessionActive ? currentConfig?.theme : undefined"
    :class="{
      'is-playing': game.sessionActive,
      'experienced-miner': game.currentLevelId > 12,
      'is-town': !game.sessionActive,
      'reduced-motion': settings.reducedMotion,
      'high-contrast': settings.highContrastMode,
    }"
  >
    <MineBackdrop
      v-if="game.sessionActive"
      :theme="currentConfig?.theme"
      :era="campaign.town.era"
    />
    <div
      v-if="
        game.arcadeImpact && game.sessionActive && !game.levelCleared && !settings.reducedMotion
      "
      :key="game.arcadeImpact.id"
      class="arcade-screen-impact"
      :class="{ 'is-fusion': game.arcadeImpact.type === 'bonus-fusion' }"
      :style="{ '--impact-color': game.arcadeImpact.color }"
      aria-hidden="true"
    >
      <i></i><i></i>
    </div>
    <div class="starlight" aria-hidden="true"></div>
    <header class="app-header">
      <button class="brand" :aria-label="t('Prospect Hollow home')" @click="showHome">
        <img src="/art/amethyst.svg" alt="" />
        <span>PROSPECT <b>HOLLOW</b></span>
      </button>
      <nav class="world-nav" :aria-label="t('Choose your adventure')">
        <button
          :aria-current="
            !game.sessionActive && view === 'town' && !returnToMuseum ? 'page' : undefined
          "
          @click="showVillage"
        >
          {{ t('Village') }}
        </button>
        <button :aria-current="game.sessionActive ? 'page' : undefined" @click="goToMine">
          {{ t('Mine') }}
        </button>
        <button
          v-if="campaign.hasMuseum"
          :aria-current="
            !game.sessionActive && view === 'town' && returnToMuseum ? 'page' : undefined
          "
          @click="showMuseum"
        >
          {{ t('Museum') }}
        </button>
      </nav>
      <div class="header-actions">
        <button
          class="icon-button"
          :aria-label="t(muted ? 'Unmute audio' : 'Mute audio')"
          :title="t(muted ? 'Unmute audio' : 'Mute audio')"
          :aria-pressed="muted"
          @click="toggleMute"
        >
          <GameIcon :name="muted ? 'muted' : 'sound'" />
        </button>
        <button
          class="icon-button"
          :aria-label="t('Settings')"
          :title="t('Settings')"
          @click="settings.toggleSettings(true)"
        >
          <GameIcon name="settings" />
        </button>
      </div>
    </header>
    <MineHeader
      v-if="game.sessionActive"
      v-model:open="mobileDetailsOpen"
      :muted="muted"
      :level-name="levelName"
      @height="mineHeaderHeight = $event"
      @toggle-mute="toggleMute"
      @town="showTown"
      @guide="openGuide"
    />

    <LandingView
      v-if="!game.sessionActive && view === 'landing'"
      @enter="showTown"
      @imported="resumeImportedVillage"
    />
    <TownView
      ref="townView"
      v-if="townVisited"
      v-show="townActive || puzzleEntry.between"
      :active="townActive && !props.suspended"
      :mine-entry-pending="!!pendingMineEntry"
      :key="townVisit"
      :open-museum="returnToMuseum"
      @museum-change="returnToMuseum = $event"
      @home="showHome"
      @mine="startNextLevel"
      @replay="startLevel"
      @continuous="startContinuousLevel"
    />

    <TownDialog
      v-if="pendingMineEntry"
      :title="t('Buildings are ready to finish')"
      :close-label="'Cancel mine entry'"
      @close="pendingMineEntry = null"
    >
      <p>
        {{
          t(
            'Some buildings are ready but still need a final tap to finish construction. Enter the mine anyway?',
          )
        }}
      </p>
      <div class="mine-entry-actions">
        <button class="town-primary" @click="returnToConstruction">{{ t('Back to town') }}</button>
        <button class="town-secondary" @click="confirmMineEntry">{{ t('Continue anyway') }}</button>
      </div>
    </TownDialog>

    <main v-if="game.sessionActive" class="game-layout">
      <section
        class="play-area"
        :class="{ 'expanded-board': game.boardRows > 8 }"
        :style="{
          '--board-ratio': game.boardCols / game.boardRows,
          '--fusion-color': game.arcadeImpact?.color,
        }"
      >
        <div v-if="game.playMode === 'continuous'" class="continuous-banner">
          <div>
            <strong>∞ {{ t('Continuous play') }}</strong
            ><span class="continuous-description">{{
              t('Keep matching after the objectives. No chests or construction steps.')
            }}</span>
            <span class="continuous-coins" role="status">{{
              t('{earned}/{cap} coins saved for this level', {
                earned: campaign.continuousRecords[game.currentLevelId]?.coins ?? 0,
                cap: CONTINUOUS_COIN_CAP,
              })
            }}</span>
            <span
              v-if="campaign.town.buildings.moonstoneWorkshop"
              class="continuous-gems"
              role="status"
              >{{
                t('{earned}/{cap} workshop gems for this level', {
                  earned: campaign.continuousRecords[game.currentLevelId]?.moonstoneGems ?? 0,
                  cap:
                    MOONSTONE_ECONOMY.continuousGemsPerPuzzle *
                    MOONSTONE_ECONOMY.continuousPuzzlesPerLevel,
                })
              }}</span
            >
          </div>
          <div class="continuous-actions">
            <button
              v-if="campaign.nextContinuousLevel(game.currentLevelId) !== null"
              class="continuous-exit"
              :disabled="game.animationInProgress"
              @click="startNextContinuousLevel"
            >
              {{ t('Next level') }}
            </button>
            <button
              class="continuous-exit"
              :disabled="game.animationInProgress"
              @click="showVillage"
            >
              <GameIcon name="home" /> {{ t('Exit mine') }}
            </button>
          </div>
        </div>
        <div v-else-if="game.playMode === 'prototype'" class="continuous-banner prototype-banner">
          <div>
            <strong>{{
              game.levelCleared
                ? t('Prototype cleared in {moves} moves', { moves: game.moves })
                : t('Prototype board')
            }}</strong
            ><span class="continuous-description">{{
              t('A board on trial. Nothing is saved: no rewards, records or powers.')
            }}</span>
          </div>
          <div class="continuous-actions">
            <button
              class="continuous-exit"
              :disabled="game.animationInProgress"
              @click="showVillage"
            >
              <GameIcon name="home" /> {{ t('Exit mine') }}
            </button>
          </div>
        </div>
        <div class="mine-feedback">
          <div v-show="!game.activeBonusMode && !game.arcadeBanner" class="mine-tip-slot">
            <MineTip />
          </div>
          <div v-if="game.activeBonusMode" class="board-caption" aria-live="polite">
            {{ t('Tap a tile to use') }} {{ t(powerName) }}
            <button class="text-button" @click="game.setBonusMode(null)">
              {{ t('Cancel') }}
            </button>
          </div>
          <template v-else-if="game.arcadeBanner">
            <ArcadeBanner :banner="game.arcadeBanner" />
            <strong
              v-if="game.arcadeBanner.kind === 'fusion'"
              class="fusion-reward"
              aria-live="polite"
            >
              {{ t(game.arcadeBanner.detail) }}
            </strong>
          </template>
        </div>
        <div class="board-topline">
          <MineScoreMeter />
          <div class="board-tools">
            <button
              class="icon-button"
              :aria-label="t('Show next move')"
              :title="t('Show next move')"
              :disabled="
                game.animationInProgress ||
                game.inputBlocked ||
                game.levelCleared ||
                !!game.activeBonusMode
              "
              @click="game.computeHintMove()"
            >
              <GameIcon name="hint" />
            </button>
            <button
              class="icon-button"
              :aria-label="t('Mining guide')"
              :title="t('Mining guide')"
              :aria-expanded="guideOpen"
              @click="openGuide"
            >
              <GameIcon name="info" />
            </button>
          </div>
        </div>
        <div
          class="board-frame"
          :class="{
            'power-active': game.activeBonusMode,
            'fusion-impact': game.arcadeImpact?.type === 'bonus-fusion',
            'shaped-board': game.tiles.some((tile) => tile.type === 'void'),
          }"
        >
          <div class="frame-corner corner-tl"></div>
          <div class="frame-corner corner-tr"></div>
          <div class="frame-corner corner-bl"></div>
          <div class="frame-corner corner-br"></div>
          <div id="board-canvas-target" style="display: contents"></div>
          <transition name="notice"
            ><div v-if="game.reshuffleNotice" class="board-notice" role="status">
              {{ t(game.reshuffleNotice.message) }}
            </div></transition
          >
        </div>
        <PowerUpBar v-if="game.playMode !== 'prototype'" />
      </section>
    </main>
    <BoardHost />
    <VictoryModal
      v-if="game.levelCleared && game.playMode !== 'prototype'"
      :level-id="game.currentLevelId"
      :rewards="game.levelRewards"
      :coins="game.coinReward"
      :jewels="game.collectedJewels"
      :bonus-gems="game.remainingBonusGems"
      :combo-counts="game.comboCounts"
      :multi-match-counts="game.multiMatchCounts"
      :construction="game.constructionReward"
      :elapsed-ms="game.elapsedMs"
      :speed-target-ms="game.speedTargetMs"
      :score="game.score"
      :moves="game.moves"
      :max-combo="game.maxCascade"
      :score-target="scoreTarget"
      :star-score-target="game.starScoreTarget"
      :can-replay="campaign.canReplay"
      :can-continue="campaign.nextMiningLevel !== null"
      :won-here="wonHere"
      :suspended="props.suspended"
      @next="startLevel(() => campaign.nextMiningLevel)"
      @claimed="game.levelRewards[$event.index].items = [$event.reward]"
      @menu="showTown"
      @town="showTown"
      @replay="startLevel(game.currentLevelId)"
    />
    <ObstacleGuide
      v-if="guideOpen && game.sessionActive"
      :obstacles="guideItems"
      :introduction="guideIntro"
      @close="closeGuide"
    />
    <SettingsDrawer
      :open="settings.isSettingsOpen"
      :allow-save-transfer="!game.sessionActive"
      :show-home="view === 'town'"
      @close="settings.toggleSettings(false)"
      @home="
        settings.toggleSettings(false);
        showHome();
      "
      @reset-progress="resetProgress"
      @import-progress="resumeImportedVillage"
    />
    <HonourCollectionHost :village="townActive && !props.suspended" />
    <HonourToast :active="townActive && !props.suspended" />
  </div>
</template>

<script setup>
const props = defineProps({ suspended: Boolean, resumePuzzle: Function });
import MineTip from './components/MineTip.vue';
import { t } from './i18n';
import { computed, inject, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue';
import { asyncGameView, MINE_TIMEOUT } from './services/asyncGameView';
import { loadTown } from './services/loadTown';
const TownView = asyncGameView(loadTown, 'Loading your village…');
import { loadVictory, prefetchBoard } from './game/phaser/loadBoard';
const VictoryModal = asyncGameView(loadVictory, 'Loading your mine…', {
  cover: true,
  timeout: MINE_TIMEOUT,
});
import BoardHost from './components/BoardHost.vue';
import { performanceMark } from './game/PresentationWork';
import TownDialog from './components/town/TownDialog.vue';
import { constructionReady } from './game/town/TownRules';
import MineBackdrop from './components/MineBackdrop.vue';
import ArcadeBanner from './components/ArcadeBanner.vue';
import MineHeader from './components/MineHeader.vue';
import MineScoreMeter from './components/MineScoreMeter.vue';
import PowerUpBar from './components/PowerUpBar.vue';
import LandingView from './components/LandingView.vue';
import './styles/town.css';
import { CONTINUOUS_COIN_CAP } from './data/rewards';
import { MOONSTONE_ECONOMY } from './data/moonstones';
import { POWERS } from './data/campaign';
import SettingsDrawer from './components/SettingsDrawer.vue';
import HonourCollectionHost from './components/honours/HonourCollectionHost.vue';
import HonourToast from './components/honours/HonourToast.vue';
import GameIcon from './components/GameIcon.vue';
import { useGameStore } from './stores/gameStore';
import { useCampaignStore } from './stores/campaignStore';
import { useSettingsStore } from './stores/settingsStore';
import { useAudio } from './composables/useAudio';
import { LEVEL_NAMES } from './data/levelNames';
import { prototypeName } from './data/prototypeBoards';
import { obstacleSeenKey, obstaclesInLevel, unseenObstacles } from './data/obstacles';
import { mineThemeAppearance } from './data/mineThemes';
import ObstacleGuide from './components/ObstacleGuide.vue';
import { prepareBreaks } from './services/puzzleBreaks';
import { isPlayRoute, navigate, syncTownParam } from './services/appRoute';
import { PLAYER_PLACE } from './composables/usePageReload';

const game = useGameStore();
const campaign = useCampaignStore();
const view = ref(isPlayRoute() ? 'town' : 'landing');
const townView = ref(null);
const pendingMineEntry = ref(null);
const townVisit = ref(0);
const townVisited = ref(view.value === 'town');
if (townVisited.value) campaign.visitVillage();
// The shell checks the cloud before a puzzle starts; going elsewhere meanwhile calls it off.
// From one puzzle to the next the village keeps its raids, income and letters for a visit.
const beforePuzzle = inject('beforePuzzle', null);
const cancelPuzzle = inject('cancelPuzzle', () => {});
const puzzleEntry = inject('puzzleEntry', { asked: false, between: false });
const townActive = computed(
  () => !game.sessionActive && !puzzleEntry.between && view.value === 'town',
);
const returnToMuseum = ref(false);
// Entering from the home page goes on with the puzzle that waits there, if any (CloudRoot).
const resumedPuzzle = () => {
  if (view.value !== 'landing' || !props.resumePuzzle?.()) return false;
  view.value = 'town';
  updateInputPause();
  return true;
};
const showTown = () => {
  cancelPuzzle();
  performanceMark('village-intent');
  if (resumedPuzzle()) return;
  returnToMuseum.value = game.playMode === 'continuous';
  game.exitLevel();
  view.value = 'town';
  townVisited.value = true;
  campaign.visitVillage();
};
const showVillage = () => {
  cancelPuzzle();
  if (game.sessionActive || view.value !== 'town') showTown();
  returnToMuseum.value = false;
};
const showHome = () => {
  cancelPuzzle();
  game.exitLevel();
  pendingMineEntry.value = null;
  view.value = 'landing';
};
// The address follows the view; back and forward move between home and game.
watch(view, (next) => navigate(next === 'town'));
const followRoute = () => {
  if (!isPlayRoute()) showHome();
  else if (view.value !== 'town') showTown();
  else syncTownParam();
};
const showMuseum = () => {
  cancelPuzzle();
  if (game.sessionActive || view.value !== 'town') showTown();
  // A puzzle that waited on the home page opens first.
  returnToMuseum.value = !game.sessionActive;
};
const goToMine = () => {
  if (game.sessionActive || resumedPuzzle()) return;
  if (!campaign.newLevelsLeft) {
    showMuseum();
  } else startNextLevel();
};
// Remount the village on a replaced or restarted save.
const resumeImportedVillage = () => {
  cancelPuzzle();
  game.exitLevel();
  returnToMuseum.value = false;
  townVisit.value++;
  townVisited.value = true;
  view.value = 'town';
};
const resetProgress = () => {
  game.exitLevel();
  if (campaign.resetProgress()) resumeImportedVillage();
};
const settings = useSettingsStore();
provide(PLAYER_PLACE, () => [
  view.value,
  game.sessionActive,
  game.sessionVersion,
  props.suspended,
  settings.isSettingsOpen,
  pendingMineEntry.value,
]);
const audio = useAudio();
const mobileDetailsOpen = ref(false);
const mineHeaderHeight = ref(64);
const guideOpen = ref(false),
  guideIntro = ref(false),
  levelObstacles = ref([]),
  guideItems = ref([]);
const openGuide = () => {
  guideItems.value = levelObstacles.value;
  guideIntro.value = false;
  guideOpen.value = true;
};
const closeGuide = () => {
  if (guideIntro.value && game.playMode !== 'prototype')
    campaign.markObstaclesSeen(guideItems.value.map(obstacleSeenKey));
  guideOpen.value = false;
};
const introduceLevel = () => {
  guideOpen.value = false;
  if (!game.sessionActive) return;
  levelObstacles.value = obstaclesInLevel(game.tiles, currentConfig.value?.theme);
  const unseen = unseenObstacles(levelObstacles.value, campaign.seenObstacles).filter(
    (item) => !(game.currentLevelId === 1 && item.id === 'ice'),
  );
  if (unseen.length) {
    guideItems.value = unseen;
    guideIntro.value = true;
    guideOpen.value = true;
  }
};
watch(() => [game.sessionVersion, game.sessionActive], introduceLevel);
// A puzzle finished in another window arrives already cleared, so it never sets this.
// Nor does a replay: whether the level was already completed is read as each run starts,
// before a victory records it.
const wonHere = ref(false);
let replaying = false;
watch(
  () => `${game.runId}:${game.currentLevelId}`,
  () => (replaying = !!campaign.records[game.currentLevelId]),
  { flush: 'sync', immediate: true },
);
watch(
  () => game.levelCleared,
  (cleared) => (wonHere.value = cleared && game.playMode === 'normal' && !replaying),
  { flush: 'sync' },
);
let clockInterval, incomeInterval;
const muted = computed(() => settings.musicVolume === 0 && settings.sfxVolume === 0);
const toggleMute = () => settings.toggleMute();
const currentConfig = computed(() => game.currentLevel?.config);
const levelName = computed(() =>
  game.prototypeKey ? prototypeName(game.prototypeKey) : LEVEL_NAMES[game.currentLevelId - 1],
);
const powerName = computed(
  () => POWERS.find((power) => power.id === game.activeBonusMode)?.label ?? '',
);
const scoreTarget = computed(() => game.objectives.find((o) => o.type === 'score')?.target ?? 0);
const buildingsReady = () => Object.values(campaign.town.projects).some(constructionReady);
// A newer save in the cloud closes the mine until it is loaded, which the way in tries first.
const mayAsk = (id, mode) => campaign.newerInCloud || campaign.canPlay(id, mode);
// `choice`: the level the player picked, or a function for "the next one", which the save
// that the cloud check loads may have moved on.
const levelOf = (choice) => (typeof choice === 'function' ? choice() : choice);
const startLevel = (choice, mode = 'normal') => {
  const id = levelOf(choice);
  if (puzzleEntry.asked || !mayAsk(id, mode)) return;
  if (!game.sessionActive && buildingsReady()) {
    pendingMineEntry.value = { choice, mode };
    return;
  }
  enterMine(choice, mode);
};
const startNextLevel = () => {
  const left = campaign.newLevelsLeft;
  startLevel(() => (left && !campaign.newLevelsLeft ? null : campaign.nextLevel));
};
// The museum asks for one level, or with null for the next unfinished one.
const startContinuousLevel = (id) =>
  startLevel(id ?? (() => campaign.nextContinuousLevel()), 'continuous');
const startNextContinuousLevel = () => {
  if (!game.sessionActive || game.playMode !== 'continuous' || game.animationInProgress) return;
  const after = game.currentLevelId;
  const next = () => campaign.nextContinuousLevel(after);
  if (next() === null) return;
  if (!buildingsReady()) return enterMine(next, 'continuous');
  // Exit settles the last committed move and ends its run before the village asks.
  showVillage();
  startLevel(next, 'continuous');
};
const confirmMineEntry = () => {
  const entry = pendingMineEntry.value;
  pendingMineEntry.value = null;
  if (entry) enterMine(entry.choice, entry.mode);
};
const returnToConstruction = () => {
  pendingMineEntry.value = null;
  showVillage();
  nextTick(() => townView.value?.showConstructionSites());
};
const enterMine = async (choice, mode) => {
  let id = levelOf(choice);
  if (puzzleEntry.asked || !mayAsk(id, mode)) return;
  // The last puzzle is left first, so a newer cloud save can load before the next one. In the
  // museum that also settles its last move.
  if (game.sessionActive && (game.levelCleared || game.playMode === 'continuous')) {
    puzzleEntry.between = true;
    game.exitLevel();
  }
  try {
    if (beforePuzzle && !(await beforePuzzle())) return;
    id = levelOf(choice);
    if (!campaign.canPlay(id, mode)) return;
    view.value = 'town';
    returnToMuseum.value = false;
    mobileDetailsOpen.value = false;
    game.startLevel(id, mode);
    prefetchBoard();
    campaign.markTipSeen('mine');
    window.scrollTo({ top: 0, behavior: 'instant' });
  } finally {
    puzzleEntry.between = false;
  }
};
watch(
  () => [
    game.sessionActive,
    game.levelCleared,
    game.animationInProgress,
    game.inputBlocked,
    !!game.renderer,
  ],
  () => game.syncRunClock(),
  { flush: 'sync' },
);
const updateInputPause = () => {
  game.inputPaused =
    props.suspended ||
    document.hidden ||
    settings.isSettingsOpen ||
    mobileDetailsOpen.value ||
    guideOpen.value;
  game.renderer?.input?.reset();
  if (game.inputPaused) game.cancelHint(true);
  else if (game.sessionActive && !game.levelCleared) {
    game.processQueuedInput();
    game.scheduleHint();
  }
};
watch(() => props.suspended, updateInputPause);
const visibilityChanged = () => {
  updateInputPause();
  if (!props.suspended) campaign.accrueSaloonIncome();
  if (document.hidden) audio.stopAmbientLoop({ fadeMs: 0 });
  else if (game.sessionActive) audio.playAmbientLoop();
};
onMounted(() => {
  game.bootstrap();
  // A resumed puzzle is already running, so no new session announces its obstacles.
  introduceLevel();
  prepareBreaks();
  updateInputPause();
  campaign.accrueSaloonIncome();
  incomeInterval = setInterval(() => {
    if (!document.hidden && !props.suspended) campaign.accrueSaloonIncome();
  }, 30000);
  clockInterval = setInterval(() => game.syncRunClock(), 100);
  game.setAudioManager(audio);
  document.addEventListener('visibilitychange', visibilityChanged);
  window.addEventListener('popstate', followRoute);
});
watch(
  () => game.sessionActive,
  (active) => {
    if (!active) {
      audio.stopAmbientLoop({ fadeMs: 200 });
    }
  },
);
watch([() => settings.isSettingsOpen, mobileDetailsOpen, guideOpen], updateInputPause, {
  flush: 'sync',
});
watch(() => settings.isSettingsOpen, cancelPuzzle, { flush: 'sync' });
onBeforeUnmount(() => {
  clearInterval(clockInterval);
  clearInterval(incomeInterval);
  campaign.accrueSaloonIncome();
  document.removeEventListener('visibilitychange', visibilityChanged);
  window.removeEventListener('popstate', followRoute);
  game.exitLevel();
  game.setAudioManager(null);
});
</script>
