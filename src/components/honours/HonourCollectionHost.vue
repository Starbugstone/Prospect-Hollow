<template>
  <HonourCollection
    v-if="!village && requests.collection"
    :family-id="requests.collection.familyId"
    @close="closeCollection"
  />
</template>
<script setup>
import { useHonourNavigation } from '../../composables/useHonourNavigation';
import { asyncGameDialog } from '../../services/asyncGameView';
// Opens the collection wherever the village cannot: from town management, the home
// page or a popup over a finished puzzle. Inside the village, TownView opens it with
// museum and building links instead.
defineProps({ village: Boolean });
const HonourCollection = asyncGameDialog(() => import('./HonourCollection.vue'), 'Town Honours');
const { requests, closeCollection } = useHonourNavigation();
</script>
