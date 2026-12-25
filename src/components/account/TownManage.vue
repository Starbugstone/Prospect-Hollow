<template>
  <div class="account-manage">
    <p v-if="locked" class="account-hint">
      {{ t('Waiting for the latest backup before details can change…') }}
    </p>
    <section ref="details" class="account-section">
      <h2>{{ t('Name') }}</h2>
      <form class="account-inline" @submit.prevent="act(() => saveSettings({ name: editName }))">
        <input
          v-model="editName"
          :aria-label="t('Town name')"
          minlength="3"
          maxlength="24"
          required
        />
        <button v-if="editName !== meta.name" class="account-primary" :disabled="busy || locked">
          {{ t('Save') }}
        </button>
      </form>
    </section>
    <section ref="sharingSection" class="account-section">
      <h2>{{ t('Sharing') }}</h2>
      <label class="account-toggle">
        <span>
          <strong>{{ t('Let other players visit') }}</strong>
          <small>{{ t("Visitors can look around but can't change anything.") }}</small>
        </span>
        <input
          type="checkbox"
          role="switch"
          :checked="meta.isPublic"
          :disabled="busy || locked"
          @change="act(() => saveSettings({ isPublic: $event.target.checked }))"
        />
      </label>
      <p v-if="meta.isPublic && meta.publicId" class="account-share">
        <GameIcon name="share" /><code>{{ shareUrl }}</code>
        <button type="button" @click="copyShareLink">
          <GameIcon :name="copied ? 'check' : 'copy'" />{{ t(copied ? 'Copied' : 'Copy link') }}
        </button>
      </p>
      <p v-else class="account-hint">
        {{ t('Shared town names are checked in English and French.') }}
      </p>
    </section>
    <HonourAccountSection :town="meta.name" :shared="meta.isPublic" @share="showSharing" />
    <section ref="historySection" class="account-section">
      <h2>{{ t('Save history') }}</h2>
      <ul class="account-timeline">
        <li>
          <i class="is-now"></i>
          <span
            ><strong>{{ when(meta.cloudAt * 1000) }}</strong
            ><small>{{ townSummary(active.profile) }}</small></span
          >
          <small>{{ t('Current') }}</small>
        </li>
        <li v-if="meta.recovery" class="is-kept">
          <i></i>
          <span
            ><strong>{{ t('Kept from this device') }}</strong
            ><small>{{
              [when(meta.recovery.updatedAt), townSummary(meta.recovery.profile)]
                .filter(Boolean)
                .join(' · ')
            }}</small></span
          >
          <span class="account-row">
            <button
              v-if="meta.recovery.id"
              :disabled="busy || game.sessionActive"
              @click="recovery()"
            >
              {{ t('Compare') }}
            </button>
            <button
              class="account-icon"
              :aria-label="t('Download this device’s save')"
              :title="t('Download this device’s save')"
              @click="downloadRecovery"
            >
              <GameIcon name="download" />
            </button>
          </span>
        </li>
        <li v-for="save in history" :key="save.revision">
          <i></i>
          <span
            ><strong>{{ when(save.updatedAt * 1000) }}</strong
            ><small>{{ townSummary(save.profile) }}</small></span
          >
          <button
            :disabled="busy || game.sessionActive"
            :aria-expanded="choice === save"
            @click="choice = choice === save ? null : save"
          >
            {{ t('Restore') }}
          </button>
          <div v-if="choice === save" class="account-confirm">
            <p>{{ t('Restore this save? Your current save will be preserved on this device.') }}</p>
            <button
              class="account-primary"
              :disabled="busy || game.sessionActive"
              @click="act(restoreHistory)"
            >
              {{ t('Restore this save') }}</button
            ><button @click="choice = null">{{ t('Cancel') }}</button>
          </div>
        </li>
      </ul>
      <p v-if="restoreError" ref="refusal" class="account-message" role="alert">
        {{ t(restoreError) }}
      </p>
      <p v-if="loadingHistory" class="account-hint">{{ t('Loading saves…') }}</p>
      <p v-else-if="!historyLoaded">
        <button :disabled="busy" @click="act(loadHistory)">{{ t('Load earlier saves') }}</button>
      </p>
      <p v-else-if="!history.length" class="account-hint">{{ t('No earlier saves yet.') }}</p>
      <p class="account-hint">
        {{ t('Your current save is preserved on this device before replacement.') }}
      </p>
    </section>
    <section class="account-section">
      <h2>{{ t('Backup file') }}</h2>
      <p class="account-hint">
        {{
          t('Keep a copy of {town} on your device, or load one of its backups.', {
            town: meta.name,
          })
        }}
      </p>
      <div class="account-row">
        <button :disabled="busy || game.sessionActive" @click="exportBackup">
          <GameIcon name="download" />{{ t('Save a backup file') }}
        </button>
        <button :disabled="busy || game.sessionActive || readingFile" @click="backupInput.click()">
          {{ t('Load a backup file') }}
        </button>
      </div>
      <input
        ref="backupInput"
        type="file"
        accept=".json,application/json"
        hidden
        :aria-label="t('Load a backup file')"
        @change="selectSave"
      />
      <div v-if="pendingSave" class="account-confirm">
        <p>
          <strong>{{ pendingSave.name }}</strong
          ><br />{{
            t(
              'Replace your current village with this backup? Save a backup first if you want to keep it.',
            )
          }}
        </p>
        <button
          class="account-primary"
          :disabled="busy || game.sessionActive"
          @click="importProgress"
        >
          {{ t('Replace and continue') }}</button
        ><button @click="cancel">{{ t('Cancel') }}</button>
      </div>
      <p v-if="saveError" role="alert" class="account-hint">{{ saveErrorText }}</p>
      <p v-if="saveStatus" role="status" class="account-hint">{{ t(saveStatus) }}</p>
    </section>
    <section ref="deleteSection" class="account-section account-danger">
      <h2>{{ t('Delete from the cloud…') }}</h2>
      <p class="account-hint">
        {{
          t('This frees an account slot and removes the public listing. The local copy is kept.')
        }}
      </p>
      <p>
        <button class="account-destructive" :disabled="busy" @click="deleting = true">
          <GameIcon name="trash" />{{ t('Delete {town} from the cloud…', { town: meta.name }) }}
        </button>
      </p>
    </section>
    <TownDeleteDialog
      v-if="deleting"
      :town="deleteTarget"
      @close="deleting = false"
      @deleted="deleted"
    />
  </div>
</template>
<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import {
  cloud,
  refreshAccount,
  request,
  restoreSave,
  townAction,
  getRecovery,
} from '../../services/cloudProfile';
import { townStorage } from '../../services/townStorage';
import { visitUrl } from '../../services/appRoute';
import { createSaveFile, downloadSaveFile, saveFileName } from '../../services/saveTransfer';
import { useSaveImport } from '../../composables/useSaveImport';
import { useCampaignStore } from '../../stores/campaignStore';
import { useGameStore } from '../../stores/gameStore';
import { useAccountContext, townSummary } from './accountContext';
import GameIcon from '../GameIcon.vue';
import HonourAccountSection from '../honours/HonourAccountSection.vue';
import TownDeleteDialog from './TownDeleteDialog.vue';
import { profileSummary } from '../../services/townSummary';
import { t, locale } from '../../i18n';
const props = defineProps({ active: { type: Object, required: true }, focus: String });
const { busy, message, act, recovery, changed } = useAccountContext();
const campaign = useCampaignStore(),
  game = useGameStore(),
  editName = ref(''),
  deleting = ref(false),
  history = ref([]),
  loadingHistory = ref(false),
  historyLoaded = ref(false),
  choice = ref(null),
  restoreError = ref(''),
  refusal = ref(null),
  copied = ref(false),
  details = ref(null),
  historySection = ref(null),
  sharingSection = ref(null),
  deleteSection = ref(null),
  backupInput = ref(null);
const meta = computed(() => props.active.meta);
const locked = computed(() => !!(meta.value.dirty || meta.value.conflict || meta.value.pending));
const shareUrl = computed(() => visitUrl(meta.value.publicId));
const when = (at) =>
  at
    ? new Date(at).toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
    : t('Not synced yet');
watch(
  () => [meta.value.id, meta.value.baseRevision, meta.value.name, meta.value.isPublic].join(':'),
  () => {
    editName.value = meta.value.name;
  },
  { immediate: true },
);
// Metadata changes run in the same per-town queue as uploads and resolutions. Only the
// changed detail is sent: this device's copy of the other one may be out of date.
function saveSettings(change) {
  const local = props.active;
  return townAction(local.meta.id, async () => {
    if (locked.value) throw new Error('Sync or resolve this town before changing its details.');
    const town = await request(
      `towns/${local.meta.id}/settings`,
      { baseRevision: local.meta.baseRevision, ...change },
      'PATCH',
    );
    townStorage.mutate(local.meta.id, cloud.account.id, (r) => {
      if (town.revision < r.meta.baseRevision) return false;
      r.meta.name = town.name;
      r.meta.baseRevision = town.revision;
      r.meta.cloudAt = town.updatedAt;
      r.meta.isPublic = town.isPublic;
      r.meta.publicId = town.publicId;
    });
    await refreshAccount();
  });
}
async function loadHistory() {
  loadingHistory.value = true;
  try {
    history.value = (await request(`towns/${meta.value.id}/history`)).revisions;
    historyLoaded.value = true;
  } finally {
    loadingHistory.value = false;
  }
}
async function restoreHistory() {
  const { id, sequence, baseRevision } = meta.value;
  restoreError.value = '';
  try {
    await restoreSave(id, choice.value.profile, { sequence, baseRevision });
  } catch (error) {
    // The panel's own message is above the visible part of a phone by now.
    restoreError.value = error.message;
    await nextTick();
    refusal.value?.scrollIntoView({ block: 'nearest' });
    return;
  }
  choice.value = null;
  await loadHistory();
}
// The delete dialog takes the same town card as the town list.
const deleteTarget = computed(() => ({
  townId: meta.value.id,
  name: meta.value.name,
  revision: meta.value.baseRevision,
  card: profileSummary(props.active.profile),
}));
function deleted() {
  message.value = t('“{town}” was deleted from your account.', { town: deleteTarget.value.name });
  deleting.value = false;
}
// The sharing switch, scrolled into view and focused, for every "Share my town" link.
function showSharing() {
  const section = sharingSection.value;
  section?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  section?.querySelector('input')?.focus({ preventScroll: true });
}
async function copyShareLink() {
  await navigator.clipboard?.writeText(shareUrl.value);
  copied.value = true;
  setTimeout(() => (copied.value = false), 2000);
}
// The panel only manages the town being played, so its live progress is this town's backup.
const {
  pendingSave,
  readingFile,
  saveError,
  saveErrorText,
  saveStatus,
  selectSave,
  importProgress,
  cancel,
} = useSaveImport(changed);
function exportBackup() {
  saveError.value = '';
  saveStatus.value = '';
  try {
    downloadSaveFile(campaign.exportSave(), saveFileName(meta.value.name));
    saveStatus.value = 'Save file download started.';
  } catch {
    saveError.value = 'Your save could not be exported. Please try again.';
  }
}
async function downloadRecovery() {
  await act(async () => {
    const saved = await getRecovery(meta.value.id, meta.value.recovery.id);
    const profile = saved?.profile ?? meta.value.recovery.profile;
    if (!profile) throw new Error('This preserved save is unavailable.');
    downloadSaveFile(createSaveFile(profile), saveFileName(`${meta.value.name} recovery`));
  });
}
// History keeps only a few snapshots, so it is shown as soon as the page opens
// and refreshed whenever this town gets a new cloud revision.
watch(
  () => meta.value.baseRevision,
  () => {
    if (historyLoaded.value && !loadingHistory.value) loadHistory().catch(() => {});
  },
);
onMounted(() => {
  act(loadHistory);
  const target =
    { sharing: sharingSection, history: historySection, delete: deleteSection }[props.focus] ??
    details;
  target.value?.scrollIntoView({ block: 'nearest' });
  if (props.focus === 'sharing') showSharing();
});
</script>
