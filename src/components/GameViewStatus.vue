<template>
  <component
    :is="cover ? 'dialog' : 'section'"
    ref="view"
    class="game-view-status"
    :class="{ 'is-cover': cover }"
    :role="cover ? (failed ? 'alertdialog' : 'dialog') : failed ? 'alert' : 'status'"
    :aria-label="cover ? title : undefined"
    :aria-busy="!failed"
    :tabindex="cover ? -1 : undefined"
    @cancel.prevent
    @close="open"
  >
    <img src="/art/amethyst.svg" alt="" />
    <h2>{{ title }}</h2>
    <p>
      {{
        t(
          notice ||
            (failed
              ? 'Your saved progress has been kept. Reload the page to try again.'
              : 'Your town is saved on this device.'),
        )
      }}
    </p>
    <button v-if="failed || slow" class="page-reload" :aria-disabled="checking" @click="reload">
      {{ t(reloadLabel) }}
    </button>
  </component>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { usePageReload } from '../composables/usePageReload';
import { t } from '../i18n';
const props = defineProps({
  label: { type: String, default: 'Loading your town…' },
  failed: Boolean,
  cover: Boolean,
});
const title = computed(() => t(props.failed ? 'This view could not load' : props.label));
const { reload, checking, notice, label: reloadLabel } = usePageReload();
// As a modal dialog the notice takes the focus, and nothing under it can be reached. It opens
// with the next frame, so a view that is already here replaces it without moving the focus.
const view = ref(null);
// Nothing else can be reached then, so a slow download offers the reload while it goes on.
const RELOAD_AFTER = 25000;
const slow = ref(false);
let frame, timer;
const open = () => {
  if (!view.value || view.value.open) return;
  view.value.showModal();
  // While it loads there is no button to focus.
  if (!props.failed) view.value.focus();
};
onMounted(() => {
  if (!props.cover) return;
  frame = requestAnimationFrame(open);
  timer = setTimeout(() => (slow.value = true), RELOAD_AFTER);
});
onBeforeUnmount(() => {
  if (!props.cover) return;
  cancelAnimationFrame(frame);
  clearTimeout(timer);
});
</script>
<style>
.game-view-status {
  min-height: 18rem;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 0.6rem;
  text-align: center;
  padding: 2rem;
  color: #294139;
  background: #f6f1e6;
}
.game-view-status.is-cover {
  box-sizing: border-box;
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  border: 0;
  outline: none;
  overflow: auto;
}
.game-view-status.is-cover:not([open]) {
  display: none;
}
.game-view-status img {
  width: 2.7rem;
  height: 2.7rem;
}
.game-view-status h2 {
  font:
    1.6rem Georgia,
    serif;
  margin: 0.4rem 0;
}
.game-view-status p {
  max-width: 28rem;
  font: 0.95rem/1.6 system-ui;
  margin: 0;
}
.game-view-status button {
  font: inherit;
  padding: 0.7rem 1rem;
  margin-top: 0.8rem;
  background: #315940;
  color: #fffdf6;
  border: 0;
  border-radius: 0.6rem;
  cursor: pointer;
}
</style>
