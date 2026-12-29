<template>
  <section class="visit-presence" :aria-label="t('Your visit')">
    <label v-if="profile && towns.length">
      <span>{{ t('Visiting as') }}</span>
      <select v-model="townId" :disabled="loading">
        <option v-for="town in towns" :key="town.townId" :value="town.townId">
          {{ town.name }}
        </option>
      </select>
    </label>
    <p v-if="loading" role="status">{{ t('Joining the visit…') }}</p>
    <p v-else-if="error" role="status">
      {{ t(error) }} <button @click="initialize">{{ t('Try again') }}</button>
    </p>
    <p v-else-if="ownTown">{{ t('You are viewing your own town.') }}</p>
    <p v-else>{{ t('You appear as {name} while visiting.', { name: visitorLabel(identity) }) }}</p>
    <small v-if="!ownTown && !loading && !error">{{
      t('Your visit is recorded in the mayor’s guestbook.')
    }}</small>
  </section>
</template>
<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { loadVisitorProfile, joinVillage, leaveVillage } from '../../services/visitorApi';
import { createVisitorPresence, visitorBrowserToken } from '../../services/visitorPresence';
import { activeTownId, ACCOUNT_KEY, townStorage } from '../../services/townStorage';
import { cloud } from '../../services/cloudProfile';
import { visitorLabel } from '../../data/liveVisitors';
import { t } from '../../i18n';

const props = defineProps({ villageId: { type: String, required: true } });
// `town` is the player's own town they visit as, which receives visit rewards, `{ own: true }`
// on one of their own towns, or null. `player` says that another one may be signed in now.
const emit = defineEmits(['presence', 'town', 'player']);
const profile = ref(null),
  towns = ref([]),
  townId = ref(null),
  loading = ref(true),
  error = ref('');
const ownTown = computed(() => towns.value.some((town) => town.publicId === props.villageId));
const townName = computed(() => towns.value.find((town) => town.townId === townId.value)?.name);
// A private visit is published without name or town, so the visitor reads it that way too;
// the chosen town still receives the visit's rewards.
const identity = computed(() =>
  profile.value?.anonymousVisits
    ? {}
    : { name: profile.value?.displayName ?? '', townName: townName.value },
);
// The open account the profile was loaded for (none on a share link), and the session stored
// for every tab at that time.
let account, session;
const storedSession = () => {
  try {
    return townStorage.auth().generation;
  } catch {
    return undefined; // Without readable storage there is no other tab's sign-in to notice.
  }
};
watch(
  () => [ownTown.value, townId.value, townName.value],
  ([own, id, name]) => emit('town', own ? { own } : id ? { townId: id, name, account } : null),
  { immediate: true },
);
const browserToken = visitorBrowserToken();
let presence,
  refused = false,
  generation = 0,
  startGeneration = 0,
  disposed = false;
async function start() {
  const current = ++startGeneration;
  await presence?.stop();
  if (current !== startGeneration) return;
  if (disposed || loading.value || ownTown.value) return;
  const id = props.villageId,
    sourceTown = townId.value;
  presence = createVisitorPresence({
    send: (visit) => joinVillage(id, { ...visit, browserToken, townId: sourceTown }, account),
    leave: (visit) => leaveVillage(id, visit),
    changed(active, result) {
      emit('presence', active ? (result?.visitId ?? null) : null);
      if (active) error.value = '';
      if (result) refused = false;
    },
    failed(problem) {
      error.value = 'Live visit unavailable. You can still look around.';
      // The session is another one: 409 when this tab names an account, and 403 on a share
      // link, whose token belongs to the session before. A second refusal is about no player.
      if (refused || ![403, 409].includes(problem.status)) return;
      refused = true;
      initialize({ replaced: true });
    },
  });
  presence.start();
}
// `replaced`: the server says so before this browser's storage does.
async function initialize({ replaced = false } = {}) {
  const current = ++generation;
  presence?.stop();
  loading.value = true;
  error.value = '';
  // Another player may be signed in by now: nothing of the previous one stays.
  profile.value = null;
  towns.value = [];
  townId.value = null;
  const before = [account, session];
  account = cloud.account?.id;
  session = storedSession();
  if (current > 1 && (replaced || before[0] !== account || before[1] !== session)) emit('player');
  try {
    const result = await loadVisitorProfile();
    if (disposed || generation !== current) return;
    profile.value = result.profile;
    towns.value = result.towns ?? [];
    const preferred = result.profile?.visitingTownId || activeTownId();
    townId.value =
      (towns.value.find((town) => town.townId === preferred) ?? towns.value[0])?.townId ?? null;
  } catch {
    if (disposed || generation !== current) return;
    error.value = 'Live visit unavailable. You can still look around.';
    return;
  } finally {
    if (!disposed && generation === current) loading.value = false;
  }
  start();
}
// Another tab's sign-in may have been missed, and a share link has no game that looks for it.
function resume() {
  if (!document.hidden && session !== storedSession()) initialize();
  else presence?.resume();
}
const leave = () => presence?.suspend();
watch(
  townId,
  () => {
    if (!loading.value) start();
  },
  { flush: 'sync' },
);
const accountChanged = (event) => {
  if ((event.key === ACCOUNT_KEY || event.key === null) && session !== storedSession())
    initialize();
};
watch(() => [props.villageId, cloud.account?.id, cloud.sessionExpired], initialize);
onMounted(() => {
  initialize();
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('pagehide', leave);
  window.addEventListener('pageshow', resume);
  window.addEventListener('online', resume);
  window.addEventListener('storage', accountChanged);
});
onBeforeUnmount(() => {
  disposed = true;
  generation++;
  startGeneration++;
  presence?.stop();
  document.removeEventListener('visibilitychange', resume);
  window.removeEventListener('pagehide', leave);
  window.removeEventListener('pageshow', resume);
  window.removeEventListener('online', resume);
  window.removeEventListener('storage', accountChanged);
});
</script>
<style scoped>
.visit-presence {
  margin: 0.75rem 0;
  padding: 0.8rem 1rem;
  background: #f0e9f1;
  border: 1px solid #dacbdc;
  border-radius: 12px;
  color: #48364d;
}
.visit-presence label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.65rem;
  font-weight: 600;
}
.visit-presence select {
  min-width: 0;
  max-width: 100%;
  padding: 0.45rem;
  font: inherit;
  border-radius: 7px;
  border: 1px solid #ab95af;
  background: #fffdf8;
  color: inherit;
}
.visit-presence p {
  margin: 0.35rem 0;
  overflow-wrap: anywhere;
}
.visit-presence small {
  display: block;
  line-height: 1.45;
}
.visit-presence button {
  font: inherit;
  color: inherit;
}
</style>
