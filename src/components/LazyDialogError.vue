<template>
  <TownDialog :title="t(label)" close-label="Close" @close="$emit('close')">
    <GameViewStatus failed />
  </TownDialog>
</template>
<script setup>
import GameViewStatus from './GameViewStatus.vue';
import TownDialog from './town/TownDialog.vue';
import { t } from '../i18n';
// Stands in for a dialog whose code could not be downloaded. The failed dialog's own
// props and events arrive here too; only closing means anything.
defineOptions({ inheritAttrs: false });
defineProps({ label: String });
defineEmits(['close']);
</script>
