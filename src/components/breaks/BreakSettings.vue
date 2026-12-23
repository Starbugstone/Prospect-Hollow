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
          @change="choose(option, $event.target)"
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
import { computed, onBeforeUnmount, ref } from 'vue';
import { t } from '../../i18n';
import { BREAK_NOTICE, PREVIEW_NOTICE } from '../../data/breakNotice';
import { BREAK_CHOICES, breakRules } from '../../services/breakRules';

const OPTIONS = {
  off: ['Off', 'No ads. The game is exactly the same.'],
  timed: ['On', 'A short notice comes first. Anything you do skips the ad.'],
  ask: ['Ask each time', 'An ad opens only when you choose to continue to it.'],
};
const rules = breakRules();
rules.refresh();
onBeforeUnmount(rules.watchOtherTabs(window));
// Not answered yet means no ads, exactly like Off.
const current = computed(() => (rules.choice.value === 'unset' ? 'off' : rules.choice.value));
const problem = ref('');
function choose(option, input) {
  problem.value = rules.choose(option)
    ? ''
    : option === 'off'
      ? 'Ads are off for now, but this browser could not keep your choice. Check again next time.'
      : 'This browser could not keep your choice, so ads stay off.';
  // The browser has already marked the pressed option; show the one that really applies.
  input.closest('.choice-options').querySelector(`[value="${current.value}"]`).checked = true;
}
</script>
