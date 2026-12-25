<template>
  <Teleport v-if="shown" defer to="#board-canvas-target">
    <BoardCanvas :key="epoch" />
  </Teleport>
</template>
<script setup>
import { ref, onBeforeUnmount, watch } from 'vue';
import { useCampaignStore } from '../stores/campaignStore';
import { useGameStore } from '../stores/gameStore';
import { loadBoard } from '../game/phaser/loadBoard';
import { asyncGameView, MINE_TIMEOUT } from '../services/asyncGameView';
const game = useGameStore();
const BoardCanvas = asyncGameView(loadBoard, 'Loading your mine…', { timeout: MINE_TIMEOUT });
// A puzzle can arrive from another window already won: its results need no board. The first
// puzzle to play mounts it, and it stays until the session ends.
const shown = ref(false);
watch(
  () => [game.sessionActive, game.levelCleared],
  ([active, cleared]) => (shown.value = active && (shown.value || !cleared)),
  { immediate: true },
);
const epoch = ref(0);
const stop = useCampaignStore().$onAction(({ name, after }) => {
  if (['resetProgress', 'importSave'].includes(name))
    after(() => {
      epoch.value++;
    });
});
onBeforeUnmount(stop);
</script>
