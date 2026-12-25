<template>
  <div class="mine-score-meter" :class="{ continuous }">
    <span
      v-if="!continuous"
      class="meter-stars"
      role="img"
      :aria-label="t('{count} stars earned', { count: stars })"
      :title="starHint"
    >
      <GameIcon
        v-for="i in 3"
        :key="i"
        name="star"
        class="meter-star"
        :class="{ earned: i <= stars, popped: i === popped }"
      />
    </span>
    <span class="meter-score" :title="starHint">
      <strong :key="stars" :class="{ bumped: popped }">{{ number(game.score) }}</strong>
      <span v-if="!continuous" class="meter-bar" aria-hidden="true">
        <i :style="{ width: `${fill * 100}%` }"></i>
        <b :style="{ left: `${(goals.score / goals.bonusScore) * 100}%` }"></b>
      </span>
    </span>
    <template v-if="!continuous">
      <span
        class="meter-chest"
        :class="[chests[0]?.source, tiered && scoreTier]"
        role="img"
        :aria-label="chestLabel"
        :title="chestLabel"
      >
        <GameIcon name="chest" /><b v-if="chests.length > 1">×{{ chests.length }}</b>
        <span v-if="tiered" class="meter-tier">
          <em v-if="scoreTier">{{ tierName(scoreTier) }}</em>
          <small v-if="nextScore">{{ tierName(nextScore.id) }} {{ number(nextScore.score) }}</small>
        </span>
      </span>
      <span
        v-if="speedLeft > 0"
        class="meter-speed"
        :class="[{ closing: speedTier === 'crystal' && speedLeft < 15000 }, tiered && speedTier]"
        :title="t('Time target: {time}', { time: formatTime(game.speedTargetMs) })"
      >
        <GameIcon name="clock" />
        <span class="meter-tier">
          <span>{{ formatTime(speedLeft) }}</span>
          <small v-if="tiered">{{ tierName(speedTier) }}</small>
        </span>
      </span>
    </template>
  </div>
</template>
<script setup>
import { computed, ref, watch } from 'vue';
import { t, number } from '../i18n';
import { useGameStore } from '../stores/gameStore';
import { formatTime, getStars, runChests } from '../data/campaign';
import { starGoals } from '../data/starRating';
import { CHEST_TIER_START_LEVEL, nextScoreTier, speedTierLimit } from '../data/chestTiers';
import { chestName, tierName } from '../composables/chestTierText';
import GameIcon from './GameIcon.vue';

// Live score, stars and chests so players can see bonuses as they earn them.
// Missing the speed chest only hides its countdown; the puzzle never ends on time.
const game = useGameStore();
const continuous = computed(() => game.playMode === 'continuous');
const goals = computed(() => starGoals(game.starScoreTarget));
const stars = computed(() => getStars(game.score, game.starScoreTarget, game.maxCascade));
const fill = computed(() => Math.min(1, game.score / Math.max(1, goals.value.bonusScore)));
const chestTarget = computed(
  () => game.objectives.find((objective) => objective.type === 'score')?.target ?? 0,
);
const chests = computed(() =>
  runChests(
    game.score,
    chestTarget.value,
    Math.max(1, game.elapsedMs),
    game.speedTargetMs,
    game.currentLevelId,
  ),
);
const tierOf = (source) => chests.value.find((chest) => chest.source === source)?.tier;
// Tiers show only where the level offers more than one.
const tiered = computed(() => game.currentLevelId >= CHEST_TIER_START_LEVEL);
const scoreTier = computed(() => tierOf('score'));
const nextScore = computed(() => nextScoreTier(game.score, chestTarget.value, game.currentLevelId));
const speedTier = computed(() => tierOf('speed'));
// Counts down to the end of the speed tier still in reach, then to the next one's.
const speedLeft = computed(() =>
  speedTier.value
    ? Math.max(0, speedTierLimit(speedTier.value, game.speedTargetMs) - game.elapsedMs)
    : 0,
);
const starHint = computed(() =>
  stars.value >= 3
    ? t('3 stars earned')
    : t('Next star at {score} points', {
        score: number(stars.value < 2 ? goals.value.score : goals.value.bonusScore),
      }),
);
// Leads with how many chests finishing now earns, then which ones, so a fast start does
// not read as a speed chest already won.
const chestLabel = computed(
  () =>
    `${t(chests.value.length > 1 ? 'Two chests if you finish now' : 'One chest if you finish now')} (${chests.value.map((chest) => (tiered.value ? chestName(chest) : t(chest.label))).join(' + ')})` +
    (chestTarget.value
      ? ` — ${t('Finish for one chest. Meet both the score and time targets for two.')} ${t('Score target: {score}', { score: number(chestTarget.value) })}`
      : '') +
    (tiered.value && nextScore.value
      ? ` ${t('Next score tier: {tier} at {score}', { tier: tierName(nextScore.value.id), score: number(nextScore.value.score) })}`
      : ''),
);
const popped = ref(0);
let popTimer;
watch(stars, (now, before) => {
  if (now <= before) return;
  popped.value = now;
  clearTimeout(popTimer);
  popTimer = setTimeout(() => (popped.value = 0), 900);
});
</script>
<style scoped>
.mine-score-meter {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  margin-right: auto;
  color: #fff0ce;
  font:
    800 13px/1 'Trebuchet MS',
    sans-serif;
}
.meter-stars {
  display: flex;
  gap: 1px;
}
.meter-star {
  width: 18px;
  height: 18px;
  color: #8f7fa3;
}
.meter-star.earned {
  color: #ffd66e;
  fill: #ffd66e;
  filter: drop-shadow(0 0 4px #ffcf5a88);
}
.meter-star.popped {
  animation: star-pop 0.9s cubic-bezier(0.2, 1.6, 0.4, 1);
}
.meter-score {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.meter-score strong {
  font-variant-numeric: tabular-nums;
}
.meter-score strong.bumped {
  animation: score-bump 0.6s ease-out;
}
.meter-bar {
  position: relative;
  width: clamp(56px, 16vw, 120px);
  height: 5px;
  border-radius: 3px;
  background: #ffffff26;
}
.meter-bar i {
  position: absolute;
  inset: 0 auto 0 0;
  border-radius: inherit;
  background: linear-gradient(90deg, #c9a24a, #ffd66e);
  transition: width 0.3s ease-out;
}
.meter-bar b {
  position: absolute;
  top: -2px;
  width: 2px;
  height: 9px;
  border-radius: 1px;
  background: #fff0ce;
}
.meter-chest,
.meter-speed {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
.meter-chest svg,
.meter-speed svg {
  width: 20px;
  height: 20px;
}
.meter-chest {
  color: #9fd4ea;
}
.meter-chest.score {
  color: #ffd66e;
}
.meter-chest b {
  font-size: 11px;
}
.meter-chest.radiant,
.meter-speed.radiant {
  color: #ffb27a;
}
.meter-chest.celestial,
.meter-speed.celestial {
  color: #b9d4ff;
}
.meter-tier {
  display: grid;
  gap: 2px;
  white-space: nowrap;
}
.meter-tier em,
.meter-tier small {
  font-size: 10px;
  font-style: normal;
}
.meter-tier small {
  font-weight: 600;
  opacity: 0.85;
}
.meter-speed {
  color: #cfe8c6;
  font-variant-numeric: tabular-nums;
}
.meter-speed.closing {
  color: #ffc58a;
}
@keyframes star-pop {
  0% {
    transform: scale(0.4) rotate(-40deg);
  }
  45% {
    transform: scale(1.6) rotate(12deg);
    filter: drop-shadow(0 0 10px #ffe39a);
  }
  100% {
    transform: scale(1);
  }
}
@keyframes score-bump {
  40% {
    color: #ffe39a;
    transform: scale(1.18);
  }
}
@media (max-width: 420px) {
  .mine-score-meter {
    gap: 7px;
  }
  .meter-star {
    width: 15px;
    height: 15px;
  }
  .meter-bar {
    width: 48px;
  }
}
/* No room for every part: the time needs no icon, and the next goal is in the menu. */
@media (max-width: 380px) {
  .mine-score-meter {
    gap: 5px;
  }
  .meter-star {
    width: 13px;
    height: 13px;
  }
  .meter-chest svg {
    width: 16px;
    height: 16px;
  }
  .meter-speed svg,
  .meter-tier em + small {
    display: none;
  }
}
</style>
