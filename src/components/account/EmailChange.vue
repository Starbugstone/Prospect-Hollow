<template>
  <section class="account-section" aria-labelledby="email-change-title">
    <h2 id="email-change-title">{{ t('Email address') }}</h2>
    <p>
      {{
        t(
          'Your address is hidden so it can’t appear on a stream. We use it only to sign you in and to tell you about your account.',
        )
      }}
    </p>
    <p v-if="pending" class="account-message" role="status">
      {{ t('Open the link we sent to your new address to finish the change.') }}
      {{
        t('No email? Send it again with the right address; the earlier link then stops working.')
      }}
    </p>
    <button v-if="!editing" type="button" :disabled="busy" @click="editing = true">
      <GameIcon name="mail" />{{ t('Change email') }}
    </button>
    <form v-else class="account-stack" @submit.prevent="act(send)">
      <label class="account-field"
        >{{ t('New email address')
        }}<input
          v-model="email"
          type="email"
          autocomplete="email"
          maxlength="254"
          required
          :readonly="busy"
      /></label>
      <p class="account-hint">
        {{ t('We email a link to the new address. Your email changes only once you open it.') }}
      </p>
      <div class="account-row">
        <button class="account-primary" :disabled="busy">
          {{ t('Send confirmation link') }}
        </button>
        <button type="button" :disabled="busy" @click="close">{{ t('Cancel') }}</button>
      </div>
    </form>
  </section>
</template>
<script setup>
import { ref } from 'vue';
import { requestEmailChange } from '../../services/playerData';
import { useAccountContext } from './accountContext';
import { t } from '../../i18n';
import GameIcon from '../GameIcon.vue';
const props = defineProps({
  account: { type: String, required: true },
  pending: Boolean,
});
const emit = defineEmits(['requested']);
const { busy, act } = useAccountContext();
const editing = ref(false),
  email = ref('');
// The typed address goes with the form, sent or not.
function close() {
  editing.value = false;
  email.value = '';
}
async function send() {
  await requestEmailChange(props.account, email.value);
  close();
  emit('requested');
}
</script>
