<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { ModelProvider } from '#shared/contract';
import { useProviderSignIn } from '../../application/use-provider-sign-in.ts';
import type { ProviderSignInDialogHandle } from './handles.ts';
import ProviderSignInDialog from './ProviderSignInDialog.vue';

// The sign-in to a provider of Settings → Model providers, in its dialog, while the screen draws it: closing the
// dialog ends the sign-in. A form that misses a field gives it the focus. connected reports the provider connected;
// close reports Cancel, Close or Escape.
const { provider } = defineProps<{ provider: ModelProvider }>();
const emit = defineEmits<{ connected: []; close: [] }>();

const {
  step,
  answers,
  apiKey,
  error,
  failures,
  isSending,
  isCopied,
  answer,
  readAgain,
  choose,
  backToMethods,
  send,
  complete,
  tryAgain,
  openPage,
  copyCode,
} = useProviderSignIn(provider, {
  onConnected: () => {
    emit('connected');
  },
});
const dialog = useTemplateRef<ProviderSignInDialogHandle>('dialog');

async function sendForm(): Promise<void> {
  const missing = await send();
  if (missing !== null) dialog.value?.focusField(missing);
}
</script>

<template>
  <ProviderSignInDialog
    ref="dialog"
    v-model:api-key="apiKey"
    :provider="provider"
    :step="step"
    :answers="answers"
    :error="error"
    :failures="failures"
    :is-sending="isSending"
    :is-copied="isCopied"
    @answer="answer"
    @choose="choose"
    @read-again="readAgain"
    @try-again="tryAgain"
    @send="sendForm"
    @complete="complete"
    @open-page="openPage"
    @copy="copyCode"
    @back="backToMethods"
    @close="emit('close')"
  />
</template>
