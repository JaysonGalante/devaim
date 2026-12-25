<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import {
  BaseAsyncContent,
  BaseBanner,
  BaseErrorMessage,
  BaseStatusMessage,
  BaseSwitch,
  type TitleHandle,
} from '#renderer/shared/ui/index.ts';
import type { ClaudeSubscriptionSetup, ModelProvider, ModelProviderList, VertexStatus } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import {
  CLAUDE_AGENT_PROVIDER_ID,
  type ProviderAction,
  type ProviderFailure,
  type RunningAction,
  VERTEX_PROVIDER_ID,
  describeProviderSwitch,
  listOtherProviders,
  listRunningActions,
} from '../../domain/model-providers.ts';
import ClaudeSubscriptionCard from './ClaudeSubscriptionCard.vue';
import type { ModelProvidersSectionHandle } from './handles.ts';
import ProviderCard from './ProviderCard.vue';
import VertexCard from './VertexCard.vue';

// Settings → Model providers: the switch of the free models of OpenCode, the cards of Vertex AI and of the Claude plan,
// each with the terminal of the programs it runs, from its slot, then the other providers. Each card shows "Loading…"
// until its first read answers. When a later read fails, the card stays, with the reason above it. It may show data that
// is no longer true, but it keeps the focus. Why a change failed shows under the card of Vertex AI, under the card of the
// Claude plan, or in the card of another provider. A status line says each change of Vertex AI and of the other providers
// that worked, to screen readers only: the cards show it.
const {
  vertex,
  vertexReadError,
  claude,
  claudeReadError,
  providers,
  providersReadError,
  turnedOff,
  switching,
  freeModelsError,
  freeModelsFailures,
  running,
  failures,
  status,
  statusCount,
  isSavingVertex,
  isConnecting,
  isDisconnecting,
  claudeError,
  hasClaudeFailed,
  claudeFailures,
  claudeStatus,
  claudeStatusCount,
} = defineProps<{
  vertex: VertexStatus | undefined;
  vertexReadError: Error | null;
  claude: ClaudeSubscriptionSetup | undefined;
  claudeReadError: Error | null;
  providers: ModelProviderList | undefined;
  providersReadError: Error | null;
  // The providers the settings turn off, and the value asked for each provider whose switch is saved.
  turnedOff: readonly string[];
  switching: ReadonlyMap<string, boolean>;
  freeModelsError: Error | null;
  freeModelsFailures: number;
  // The changes that the buttons of the cards run, and why the last change of each provider failed, by its id.
  running: readonly RunningAction[];
  failures: ReadonlyMap<string, ProviderFailure>;
  status: Text | null;
  statusCount: number;
  isSavingVertex: boolean;
  isConnecting: boolean;
  isDisconnecting: boolean;
  claudeError: unknown;
  hasClaudeFailed: boolean;
  claudeFailures: number;
  claudeStatus: Text | null;
  claudeStatusCount: number;
}>();
const emit = defineEmits<{
  setEnabled: [providerId: string, isOn: boolean];
  installGcloud: [];
  signInToGoogle: [];
  saveVertex: [];
  installClaude: [];
  signInToClaude: [];
  connect: [];
  disconnect: [];
  openAccounts: [];
  act: [action: ProviderAction, provider: ModelProvider];
}>();
defineSlots<{ vertexTerminal?(): unknown; claudeTerminal?(): unknown }>();
const freeModels = defineModel<boolean>('freeModels', { required: true });
const vertexProjectId = defineModel<string>('vertexProjectId', { required: true });
const vertexLocation = defineModel<string>('vertexLocation', { required: true });

const others = computed(() => (providers === undefined ? [] : listOtherProviders(providers)));
const claudeCard = useTemplateRef<TitleHandle>('claudeCard');
const othersTitle = useTemplateRef<HTMLHeadingElement>('othersTitle');

function switchOf(providerId: string) {
  return describeProviderSwitch(providerId, turnedOff, switching);
}

defineExpose({
  focusClaudeTitle: () => {
    claudeCard.value?.focusTitle();
  },
} satisfies ModelProvidersSectionHandle);
</script>

<template>
  <div class="settings-section">
    <h2 class="settings-section-title"><AppText :text="text('settings.providers.title')" /></h2>
    <p class="muted"><AppText :text="text('settings.providers.description')" /></p>
    <BaseSwitch
      v-model="freeModels"
      :label="text('settings.providers.freeModels')"
      :hint="text('settings.providers.freeModelsHint')"
      :is-warning="freeModels"
    />
    <BaseErrorMessage :key="freeModelsFailures" :error="freeModelsError" />
    <BaseErrorMessage :error="vertexReadError" />
    <BaseAsyncContent v-if="vertex !== undefined || vertexReadError === null" :is-loading="vertex === undefined">
      <VertexCard
        v-if="vertex !== undefined"
        v-model:project-id="vertexProjectId"
        v-model:location="vertexLocation"
        :switch="switchOf(VERTEX_PROVIDER_ID).shownIsOn"
        :status="vertex"
        :is-on="switchOf(VERTEX_PROVIDER_ID).isOn"
        :is-switch-saving="switchOf(VERTEX_PROVIDER_ID).isSaving"
        :is-saving="isSavingVertex"
        @update:switch="(isOn) => emit('setEnabled', VERTEX_PROVIDER_ID, isOn)"
        @install="emit('installGcloud')"
        @sign-in="emit('signInToGoogle')"
        @save="emit('saveVertex')"
      />
    </BaseAsyncContent>
    <BaseErrorMessage
      :error="failures.get(VERTEX_PROVIDER_ID)?.error"
      :announcement="failures.get(VERTEX_PROVIDER_ID)?.count"
      is-scrolled-to
    />
    <slot name="vertexTerminal" />
    <BaseErrorMessage :error="claudeReadError" />
    <BaseAsyncContent v-if="claude !== undefined || claudeReadError === null" :is-loading="claude === undefined">
      <ClaudeSubscriptionCard
        v-if="claude !== undefined"
        ref="claudeCard"
        :switch="switchOf(CLAUDE_AGENT_PROVIDER_ID).shownIsOn"
        :setup="claude"
        :is-on="switchOf(CLAUDE_AGENT_PROVIDER_ID).isOn"
        :is-switch-saving="switchOf(CLAUDE_AGENT_PROVIDER_ID).isSaving"
        :is-connecting="isConnecting"
        :is-disconnecting="isDisconnecting"
        :error="claudeError"
        :has-failed="hasClaudeFailed"
        :failures="claudeFailures"
        @update:switch="(isOn) => emit('setEnabled', CLAUDE_AGENT_PROVIDER_ID, isOn)"
        @install="emit('installClaude')"
        @sign-in="emit('signInToClaude')"
        @connect="emit('connect')"
        @disconnect="emit('disconnect')"
        @open-accounts="emit('openAccounts')"
      />
    </BaseAsyncContent>
    <BaseErrorMessage
      :error="failures.get(CLAUDE_AGENT_PROVIDER_ID)?.error"
      :announcement="failures.get(CLAUDE_AGENT_PROVIDER_ID)?.count"
      is-scrolled-to
    />
    <BaseStatusMessage :message="claudeStatus" :announcement="claudeStatusCount" is-visually-hidden />
    <slot name="claudeTerminal" />
    <h3 ref="othersTitle" class="settings-subtitle" tabindex="-1"><AppText :text="text('settings.providers.otherProviders')" /></h3>
    <BaseBanner :message="providers?.warning ?? null" tone="warning" />
    <BaseErrorMessage :error="providersReadError" />
    <BaseAsyncContent
      v-if="providers !== undefined || providersReadError === null"
      class="provider-grid"
      :is-loading="providers === undefined"
    >
      <ProviderCard
        v-for="provider in others"
        :key="provider.id"
        :switch="switchOf(provider.id).shownIsOn"
        :provider="provider"
        :is-on="switchOf(provider.id).isOn"
        :is-switch-saving="switchOf(provider.id).isSaving"
        :running="listRunningActions(running, provider.id)"
        :failure="failures.get(provider.id)"
        @update:switch="(isOn) => emit('setEnabled', provider.id, isOn)"
        @act="(action) => emit('act', action, provider)"
        @lose-focus="othersTitle?.focus()"
      />
    </BaseAsyncContent>
    <BaseStatusMessage :message="status" :announcement="statusCount" is-visually-hidden />
  </div>
</template>
