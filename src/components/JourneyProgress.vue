<template>
  <div
    v-if="journey"
    class="journey-trail"
    :aria-label="t('Chapter gift in {count} puzzles', { count: journey.remaining })"
  >
    <div class="journey-promise">
      <span>{{
        journey.remaining === 1
          ? t('Chapter reward in 1 puzzle')
          : t('Chapter reward in {count} puzzles', { count: journey.remaining })
      }}</span>
    </div>
    <div class="journey-stamps" aria-hidden="true">
      <i v-for="level in journey.levels" :key="level.id" :class="{ complete: level.complete }"></i>
    </div>
    <img :src="rewardArt(journey.gift)" :alt="t(journey.gift.label)" />
  </div>
</template>
<script setup>
import { computed } from 'vue';
import { t } from '../i18n';
import { useCampaignStore } from '../stores/campaignStore';
import { journeyProgress } from '../data/journey';
import { rewardArt } from '../data/rewards';
const campaign = useCampaignStore();
const journey = computed(() => journeyProgress(campaign.records));
</script>
