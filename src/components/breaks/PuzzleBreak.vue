<template>
  <section v-if="card" ref="cardElement" class="break-card" aria-labelledby="break-card-title">
    <h3 id="break-card-title">{{ t('Ads between puzzles') }}</h3>
    <template v-if="!answer">
      <p v-for="line in BREAK_NOTICE" :key="line">{{ t(line) }}</p>
      <p class="break-preview-note">{{ t(PREVIEW_NOTICE) }}</p>
      <div class="break-card-actions">
        <button type="button" @click="decide('off')">{{ t('Keep ads off') }}</button>
        <button type="button" @click="decide('timed')">{{ t('Allow ads') }}</button>
      </div>
    </template>
    <p v-else ref="answerText" tabindex="-1">{{ t(answer) }}</p>
  </section>
  <div
    v-if="session"
    ref="bar"
    class="break-notice"
    :class="{ 'is-idle': !notice, 'is-timed': timed }"
    role="status"
  >
    <template v-if="notice">
      <span v-if="state === 'notice' && timed"
        ><span aria-hidden="true">{{ t('Ad break in {seconds} s', { seconds }) }}</span
        ><span class="break-spoken">{{
          t('An ad break starts in a few seconds. Use Skip, or press any key, to skip it.')
        }}</span></span
      >
      <span v-else>{{ t(notice) }}</span>
      <span v-if="state !== 'done'" class="break-notice-actions">
        <button
          v-if="state === 'notice' && !timed"
          type="button"
          class="break-continue"
          @click="proceed"
        >
          {{ t('Continue to the ad') }}
        </button>
        <button ref="skipButton" type="button" @click="session.skip()">{{ t('Skip') }}</button>
      </span>
    </template>
  </div>
  <dialog
    v-if="session"
    ref="stage"
    class="break-stage"
    :aria-label="t('Ad break')"
    @cancel.prevent.stop="session.end()"
    @close.stop="session.end()"
  >
    <header>
      <span>{{ t('Ad break') }}</span>
      <button type="button" @click="session.end()">{{ t('Close') }}</button>
    </header>
    <div class="break-test-panel">
      <strong>{{ t('Test ad') }}</strong>
      <p>{{ t('A pretend ad for testers. Nothing was loaded and nobody was contacted.') }}</p>
    </div>
  </dialog>
</template>
<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { Howler } from 'howler';
import { t } from '../../i18n';
import { BREAK_NOTICE, PREVIEW_NOTICE } from '../../data/breakNotice';
import { preview as currentPreview } from '../../services/puzzleBreaks';
import { previewProvider } from '../../services/breakPreview';
import { breakRules, quietResult } from '../../services/breakRules';
import { NOTICE_SECONDS, createBreakSession } from '../../services/breakSession';
import { useCampaignStore } from '../../stores/campaignStore';

// One results screen's ad break: the one-time choice, or the notice and the ad itself.
// Whether it is this result's turn is settled here, before the screen first paints, so
// nothing on it moves later. Leaving the screen unmounts this and ends everything.
const props = defineProps({ suspended: Boolean });
// The stars land first; the notice follows once the screen is still.
const SETTLE_MS = 1500;

const rules = breakRules();
const preview = currentPreview.value;
const choice = rules.refresh();
const turn =
  !!preview &&
  !props.suspended &&
  navigator.onLine !== false &&
  quietResult(useCampaignStore()) &&
  (preview.everyPuzzle || (rules.countResult() && rules.paceAllows()));

const card = turn && choice === 'unset';
const cardElement = ref(null);
const answer = ref('');
const answerText = ref(null);
let cardSeen = false;
let observer;
function decide(next) {
  const kept = rules.choose(next);
  answer.value =
    next === 'off'
      ? 'Ads stay off. You can change this in Settings.'
      : kept
        ? 'Ads are on. One may appear after a later puzzle, and you can always skip it.'
        : 'This browser could not keep your choice, so ads stay off.';
  // The pressed button is gone, so the answer takes its focus and is read out.
  nextTick(() => answerText.value?.focus({ preventScroll: true }));
}

const bar = ref(null);
const skipButton = ref(null);
const stage = ref(null);
// The game is silent exactly while an ad is open; the player's volumes never change.
let muted = false;
const state = ref('idle');
const seconds = ref(NOTICE_SECONDS);
const skipped = ref(false);
const timed = choice === 'timed';
const mayOpen = () =>
  !document.hidden &&
  navigator.onLine !== false &&
  !props.suspended &&
  rules.refresh() === choice &&
  (preview.everyPuzzle || rules.paceAllows());
const session =
  turn && (choice === 'timed' || choice === 'ask')
    ? createBreakSession({
        timed,
        request: previewProvider(preview.outcome),
        mayOpen,
        onTick: (left) => (seconds.value = left),
        onSkip: () => {
          skipped.value = true;
          rules.snooze();
        },
        onOpen: () => {
          if (!rules.recordShown()) return false;
          stage.value.showModal();
          return true;
        },
        onState: (next) => {
          state.value = next;
          if (next === 'showing') Howler.mute((muted = true));
          if (next === 'done') finish();
        },
      })
    : null;
const notice = computed(() => {
  if (state.value === 'notice') return 'Ad break';
  if (state.value === 'loading') return 'Opening the ad break…';
  return skipped.value ? 'Ad break skipped.' : '';
});
function proceed() {
  // This button goes away while the ad is fetched, so Skip takes its focus.
  skipButton.value.focus({ preventScroll: true });
  session.proceed();
}
function finish() {
  // The notice's buttons go away: focus on one of them, or in the ad, returns to the results.
  const held = [bar, stage].some(({ value }) => value?.contains(document.activeElement));
  if (muted) Howler.mute((muted = false));
  if (stage.value?.open) stage.value.close();
  if (held)
    nextTick(() => document.getElementById('victory-title')?.focus({ preventScroll: true }));
}

// Doing anything else on the screen skips a break that would open by itself, or drops it
// before its notice: someone reading or scrolling is not interrupted. The press still
// reaches its button, and Escape is left to the results screen (dismiss).
const act = (event) => {
  if (event.key === 'Escape') return;
  if (state.value === 'idle' && timed) session.end();
  if (state.value === 'loading' || (state.value === 'notice' && timed)) session.skip();
};
const ACTIONS = ['pointerdown', 'keydown', 'wheel'];
const hide = () => {
  if (document.hidden) session.end();
};
let settle;
const stopWatchingTabs = rules.watchOtherTabs(window);
onMounted(() => {
  if (card && typeof IntersectionObserver === 'function') {
    observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) cardSeen = true;
      },
      { threshold: 0.5 },
    );
    observer.observe(cardElement.value);
  }
  if (!session) return;
  for (const type of ACTIONS) window.addEventListener(type, act, { capture: true, passive: true });
  document.addEventListener('visibilitychange', hide);
  settle = setTimeout(session.start, SETTLE_MS);
});
watch([rules.choice, () => props.suspended], () => {
  if (props.suspended || rules.choice.value !== choice) session?.end();
});
onBeforeUnmount(() => {
  clearTimeout(settle);
  observer?.disconnect();
  stopWatchingTabs();
  // Leaving without answering is a refusal, once the question was really on screen and
  // unless it was answered in another tab.
  if (card && !answer.value && cardSeen && rules.refresh() === 'unset') rules.choose('off');
  if (!session) return;
  for (const type of ACTIONS) window.removeEventListener(type, act, { capture: true });
  document.removeEventListener('visibilitychange', hide);
  session.end();
});
defineExpose({
  // Whether there was a break to skip instead of leaving the results.
  dismiss() {
    if (state.value !== 'notice' && state.value !== 'loading') return false;
    session.skip();
    return true;
  },
});
</script>
<style scoped>
.break-card {
  margin-top: 22px;
  padding: 16px 18px;
  border: 1px solid #725189;
  border-radius: 10px;
  background: #281438;
  text-align: left;
}
.break-card h3 {
  margin: 0 0 10px;
  font-size: 14px;
}
.break-card p {
  margin: 0 0 10px;
  color: #d6c4db;
  font-size: 13px;
  line-height: 1.6;
}
.break-card p:last-child {
  margin-bottom: 0;
}
.break-card .break-preview-note {
  color: #ffdc7d;
}
.break-card-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  margin-top: 14px;
}
.break-card button,
.break-notice button,
.break-stage button {
  min-height: 44px;
  padding: 10px 16px;
  border: 1px solid #b89cc9;
  border-radius: 8px;
  background: #3d2550;
  color: #fff2dc;
  font-size: 13px;
  font-weight: 600;
}
.break-card button:focus-visible,
.break-notice button:focus-visible,
.break-stage button:focus-visible {
  outline: 3px solid #fff2bc;
  outline-offset: 2px;
}
/* Its space is kept from the first paint, so the one-line countdown moves no button. */
.break-notice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  min-height: 62px;
  margin-top: 16px;
  padding: 8px 8px 8px 16px;
  border: 1px solid #725189;
  border-radius: 10px;
  background: #281438;
  font-size: 13px;
  text-align: left;
}
/* Only the countdown stays in sight. The taller question waits below the results, where it
   covers nothing: no ad follows if it is never seen. */
.break-notice.is-timed {
  position: sticky;
  bottom: 0;
}
.break-notice.is-idle {
  visibility: hidden;
}
.break-notice-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
  margin-left: auto;
}
.break-spoken {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.break-stage {
  width: 100%;
  height: 100dvh;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 0;
  border: 0;
  background: #11081e;
  color: #fff2dc;
}
.break-stage[open] {
  display: flex;
  flex-direction: column;
}
.break-stage header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: max(10px, env(safe-area-inset-top)) 16px 10px;
  border-bottom: 1px solid #725189;
}
.break-test-panel {
  display: grid;
  flex: 1;
  place-content: center;
  gap: 10px;
  padding: 24px;
  text-align: center;
}
.break-test-panel strong {
  color: #ffdc7d;
  font-size: 28px;
}
</style>
