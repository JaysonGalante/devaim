<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, useTemplateRef, watch } from 'vue';
import { BaseArticleCard, BaseButton, BaseErrorMessage, BaseHint, BasePill, type TitleHandle } from '#renderer/shared/ui/index.ts';
import type { ModelProvider } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type ProviderAction, type ProviderFailure, describeProviderCard } from '../../domain/model-providers.ts';
import ProviderSwitch from '../ProviderSwitch.vue';

// The card of a provider under Other providers in Settings → Model providers: its company and its switch after its
// name, how it is connected, its buttons, and why its last change failed. While the provider is off, its buttons wait,
// but Disconnect. A button keeps the focus while its change runs, and the sign-in to OpenRouter then says that it waits
// for the browser.
const { provider, isOn, isSwitchSaving, running, failure } = defineProps<{
  provider: ModelProvider;
  // Whether the provider is on, as saved: its Off pill, and whether its buttons can be used.
  isOn: boolean;
  isSwitchSaving: boolean;
  // The buttons whose change runs.
  running: readonly ProviderAction[];
  failure: ProviderFailure | undefined;
}>();
// loseFocus tells that the card goes with the focus, as once a provider that only OpenCode knows is disconnected.
const emit = defineEmits<{ act: [action: ProviderAction]; loseFocus: [] }>();
// What the switch shows.
const shownIsOn = defineModel<boolean>('switch', { required: true });

const card = computed(() => describeProviderCard(provider, running.includes('openrouter-sign-in')));
const article = useTemplateRef<TitleHandle>('article');
const actions = useTemplateRef<HTMLElement>('actions');

function hasFocusOnButtons(): boolean {
  return actions.value?.contains(document.activeElement) === true;
}

// Disconnect goes once the provider is disconnected: the title of the card takes its focus.
watch(
  () => provider.canLogOut,
  async () => {
    const hadFocus = hasFocusOnButtons();
    await nextTick();
    if (hadFocus && !hasFocusOnButtons()) article.value?.focusTitle();
  },
);
onBeforeUnmount(() => {
  if (actions.value?.closest('article')?.contains(document.activeElement)) emit('loseFocus');
});
</script>

<template>
  <BaseArticleCard ref="article" class="provider-card" :title="provider.label" is-named-by-title is-title-focusable>
    <template #actions>
      <span v-if="card.company !== null" class="muted provider-company">{{ card.company }}</span>
      <ProviderSwitch v-model="shownIsOn" :provider="provider.label" :is-saving="isSwitchSaving" />
    </template>
    <div class="label-row">
      <BasePill :label="card.connection.label" :tone="card.connection.tone" />
      <BasePill v-if="!isOn" :label="text('settings.providers.off')" tone="neutral" />
    </div>
    <BaseHint v-if="provider.hint !== null" :message="text(provider.hint)" />
    <div ref="actions" class="card-actions">
      <BaseButton
        v-for="button in card.buttons"
        :key="button.action"
        :label="button.label"
        :aria-label="button.name"
        :variant="button.isQuiet ? 'quiet' : 'default'"
        :is-busy="running.includes(button.action)"
        :disabled="!isOn && button.action !== 'disconnect'"
        @click="emit('act', button.action)"
      />
    </div>
    <BaseErrorMessage :error="failure?.error" :announcement="failure?.count" is-scrolled-to />
  </BaseArticleCard>
</template>
