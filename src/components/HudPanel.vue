<template>
  <section class="hud-panel" :aria-label="t('Level progress')">
    <dl class="mine-stats">
      <div>
        <dt>{{ t('Score') }}</dt>
        <dd>{{ number(game.score) }}</dd>
      </div>
      <div>
        <dt>{{ t('Time') }}</dt>
        <dd>{{ formatTime(game.elapsedMs) }}</dd>
      </div>
    </dl>
    <template v-if="game.playMode !== 'continuous'">
      <p>{{ t('Finish for one chest. Meet both the score and time targets for two.') }}</p>
      <p :class="{ qualified: game.score >= target }">
        {{ t('Score target: {score}', { score: number(target) }) }}
        <span v-if="game.score >= target">✓</span>
      </p>
      <p>
        {{ t('Time target: {time}', { time: formatTime(game.speedTargetMs) }) }}
      </p>
      <table v-if="tiers.length" class="chest-tiers">
        <caption>
          {{
            t('Chest tiers')
          }}
        </caption>
        <thead>
          <tr>
            <td></td>
            <th scope="col">{{ t('Score') }}</th>
            <th scope="col">{{ t('Time') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="tier in tiers" :key="tier.id">
            <th scope="row">
              {{ tierName(tier.id) }}<small v-if="tier.perk">{{ tier.perk }}</small>
            </th>
            <td>{{ number(tier.score) }}<span v-if="game.score >= tier.score"> ✓</span></td>
            <td>{{ formatTime(tier.time) }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="game.elapsedMs > game.speedTargetMs">
        {{ t('Time target missed. You can still finish for one chest.') }}
      </p>
      <StarRatingGuide :target="game.starScoreTarget" />
    </template>
    <p v-else>{{ t('Keep matching after the objectives. No chests or construction steps.') }}</p>
  </section>
</template>
<script setup>
import { computed } from 'vue';
import { t, number } from '../i18n';
import { useGameStore } from '../stores/gameStore';
import { useCampaignStore } from '../stores/campaignStore';
import { formatTime } from '../data/campaign';
import { CHEST_ECONOMY_VERSION } from '../data/economy';
import { CHEST_TIERS, CHEST_TIER_START_LEVEL, speedTierLimit } from '../data/chestTiers';
import { tierName, tierPerk } from '../composables/chestTierText';
import StarRatingGuide from './StarRatingGuide.vue';
const game = useGameStore();
const target = computed(() => game.objectives.find((o) => o.type === 'score')?.target ?? 1);
const campaign = useCampaignStore();
// Every tier's goals and what it adds, on levels that offer more than one tier.
const tiers = computed(() =>
  game.currentLevelId >= CHEST_TIER_START_LEVEL && game.speedTargetMs > 0
    ? CHEST_TIERS.map(({ id, scoreTimes }) => ({
        id,
        score: Math.ceil(target.value * scoreTimes),
        time: speedTierLimit(id, game.speedTargetMs),
        perk: tierPerk({
          levelId: game.currentLevelId,
          economyVersion: CHEST_ECONOMY_VERSION,
          era: campaign.town.era,
          tier: id,
        }),
      }))
    : [],
);
</script>
<style scoped>
.chest-tiers {
  width: 100%;
  margin: 12px 0;
  border-collapse: collapse;
  font-size: 0.875rem;
  text-align: left;
  font-variant-numeric: tabular-nums;
}
.chest-tiers caption {
  margin-bottom: 4px;
  font-weight: 700;
  text-align: left;
}
.chest-tiers th,
.chest-tiers td {
  padding: 5px 10px 5px 0;
  vertical-align: top;
}
.chest-tiers td {
  white-space: nowrap;
}
.chest-tiers tbody tr {
  border-top: 1px solid #ffffff1f;
}
.chest-tiers small {
  display: block;
  margin-top: 2px;
  font-weight: 400;
  opacity: 0.85;
}
</style>
