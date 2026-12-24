<template>
  <fieldset class="choice-row" aria-describedby="break-choice-hint break-choice-notice">
    <legend>{{ t('Ads between puzzles') }}</legend>
    <div class="choice-options">
      <label v-for="option in BREAK_CHOICES" :key="option"
        ><input
          type="radio"
          name="puzzle-breaks"
          :value="option"
          :checked="current === option"
          @click="choose(option, $event.target)"
          @keydown.space="option === 'off' && choose(option, $event.target)"
        /><span>{{ t(OPTIONS[option][0]) }}</span></label
      >
    </div>
    <small id="break-choice-hint" role="status">{{ t(problem || OPTIONS[current][1]) }}</small>
    <div id="break-choice-notice">
      <small v-for="line in [...BREAK_NOTICE, PREVIEW_NOTICE]" :key="line">{{ t(line) }}</small>
    </div>
  </fieldset>
</template>
<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { t } from '../../i18n';
import { BREAK_NOTICE, PREVIEW_NOTICE } from '../../data/breakNotice';
import { permit, refuse } from '../../services/breakConsent';
import { previewBreaks } from '../../services/breakPreview';
import { BREAK_CHOICES, breakRules } from '../../services/breakRules';

const OPTIONS = {
  off: ['Off', 'No ads. The game is exactly the same.'],
  timed: ['On', 'A short notice comes first. Anything you do skips the ad.'],
  ask: ['Ask each time', 'An ad opens only when you choose to continue to it.'],
};
const rules = breakRules();
rules.refresh();
const breaks = previewBreaks();
const leaving = new AbortController();
const stopWatchingTabs = rules.watchOtherTabs(window);
onBeforeUnmount(() => {
  leaving.abort();
  stopWatchingTabs();
});
// Not answered yet means no ads, exactly like Off.
const current = computed(() => (rules.choice.value === 'unset' ? 'off' : rules.choice.value));
const problem = ref('');
// A change made in another tab makes the message out of date.
watch(rules.choice, () => (problem.value = ''), { flush: 'sync' });
// On click, and Space for Off, because pressing Off again also refuses a consent window open
// in another tab, and browsers report no change for it.
async function choose(option, input) {
  if (option !== 'off' && option === current.value) return;
  problem.value = '';
  if (option === 'off') {
    if (!refuse(rules, breaks))
      problem.value =
        'Ads are off for now, but this browser could not keep your choice. Check again next time.';
  } else if (!(await permit(rules, breaks, option, leaving.signal)) && current.value === 'off')
    problem.value = 'Ads stay off, because the answer was no or could not be kept.';
  // The browser has already marked the pressed option; show the one that really applies.
  input.closest('.choice-options').querySelector(`[value="${current.value}"]`).checked = true;
}
</script>
