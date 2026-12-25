<script setup lang="ts">
import { computed } from 'vue';
import { BaseArticleCard, BaseButton, BaseHint, BasePill } from '#renderer/shared/ui/index.ts';
import type { ModelProvider } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type ProviderAction, describeProviderCard } from '../../domain/model-providers.ts';
import ProviderSwitch from '../ProviderSwitch.vue';

// The card of a provider under Other providers in Settings → Model providers: its company and its switch after its
// name, how it is connected, and its buttons. While the provider is off, its buttons wait, but Disconnect. The sign-in
// to OpenRouter says that it waits for the browser while it runs.
const { provider, isOn, isSwitchSaving, isSigningInToOpenRouter } = defineProps<{
  provider: ModelProvider;
  // Whether the provider is on, as saved: its Off pill, and whether its buttons can be used.
  isOn: boolean;
  isSwitchSaving: boolean;
  isSigningInToOpenRouter: boolean;
}>();
const emit = defineEmits<{ act: [action: ProviderAction] }>();
// What the switch shows.
const shownIsOn = defineModel<boolean>('switch', { required: true });

const card = computed(() => describeProviderCard(provider, isSigningInToOpenRouter));
</script>

<template>
  <BaseArticleCard class="provider-card" :title="provider.label" is-named-by-title>
    <template #actions>
      <span v-if="card.company !== null" class="muted provider-company">{{ card.company }}</span>
      <ProviderSwitch v-model="shownIsOn" :provider="provider.label" :is-saving="isSwitchSaving" />
    </template>
    <div class="label-row">
      <BasePill :label="card.connection.label" :tone="card.connection.tone" />
      <BasePill v-if="!isOn" :label="text('settings.providers.off')" tone="neutral" />
    </div>
    <BaseHint v-if="provider.hint !== null" :message="text(provider.hint)" />
    <div class="card-actions">
      <BaseButton
        v-for="button in card.buttons"
        :key="button.action"
        :label="button.label"
        :aria-label="button.name"
        :variant="button.isQuiet ? 'quiet' : 'default'"
        :is-busy="button.action === 'openrouter-sign-in' && isSigningInToOpenRouter"
        :disabled="!isOn && button.action !== 'disconnect'"
        @click="emit('act', button.action)"
      />
    </div>
  </BaseArticleCard>
</template>
