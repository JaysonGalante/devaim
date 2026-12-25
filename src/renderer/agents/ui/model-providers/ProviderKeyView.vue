<script setup lang="ts">
import type { ModelProvider } from '#shared/contract';
import { useProviderKey } from '../../application/use-provider-key.ts';
import ProviderKeyDialog from './ProviderKeyDialog.vue';

// The key of a provider of Settings → Model providers, in its dialog, while the screen draws it. saved reports the key
// saved; close reports Cancel or Escape.
const { provider } = defineProps<{ provider: ModelProvider }>();
const emit = defineEmits<{ saved: []; close: [] }>();

const { apiKey, error, failures, isSaving, save, openKeyPage } = useProviderKey(provider, {
  onSaved: () => {
    emit('saved');
  },
});
</script>

<template>
  <ProviderKeyDialog
    v-model:api-key="apiKey"
    :provider="provider"
    :error="error"
    :failures="failures"
    :is-saving="isSaving"
    @save="save"
    @open-key-page="openKeyPage"
    @close="emit('close')"
  />
</template>
