<template>
  <fieldset class="break-preview">
    <legend>{{ t('Ad break preview') }}</legend>
    <p>
      {{
        t(
          'For testers, in this tab only. Shows pretend ads after quiet puzzles, past level 12. Nothing is loaded and nobody is contacted.',
        )
      }}
    </p>
    <label
      >{{ t('Pretend ad') }}
      <select :value="preview?.outcome ?? ''" @change="pick($event.target)">
        <option value="">{{ t('Off') }}</option>
        <option v-for="outcome in PREVIEW_OUTCOMES" :key="outcome" :value="outcome">
          {{ t(LABELS[outcome]) }}
        </option>
      </select></label
    >
    <label v-if="preview" class="break-preview-every"
      ><input
        type="checkbox"
        :checked="preview.everyPuzzle"
        @change="change(preview.outcome, $event.target.checked)"
      />{{ t('After every puzzle, without waiting') }}</label
    >
  </fieldset>
</template>
<script setup>
import { t } from '../../i18n';
import { PREVIEW_OUTCOMES, preview, setPreview } from '../../services/puzzleBreaks';

const LABELS = {
  shown: 'Shows until closed',
  slow: 'Too slow, so skipped',
  empty: 'No ad available',
  error: 'Fails to load',
};
const change = (outcome, everyPuzzle = preview.value?.everyPuzzle ?? false) =>
  setPreview(outcome ? { outcome, everyPuzzle } : null);
function pick(list) {
  change(list.value);
  // Without session storage the preview stays off, and the list says so.
  list.value = preview.value?.outcome ?? '';
}
</script>
<style scoped>
.break-preview {
  display: grid;
  gap: 12px;
  min-width: 0;
  margin: 24px 0;
  padding: 0;
  border: 0;
}
.break-preview legend {
  padding: 0;
  font-size: 13px;
  font-weight: 600;
}
.break-preview p {
  margin: 0;
  color: #d6c4db;
  font-size: 12px;
  line-height: 1.7;
}
.break-preview label {
  display: grid;
  gap: 8px;
  margin: 0;
  font-size: 13px;
}
.break-preview select {
  min-height: 44px;
  padding: 0 10px;
  border: 1px solid #93789c;
  border-radius: 6px;
  background: #2c1a3c;
  color: #fff5e1;
}
.break-preview .break-preview-every {
  display: flex;
  align-items: center;
  gap: 10px;
}
.break-preview input {
  width: 19px;
  height: 19px;
  flex-shrink: 0;
}
</style>
