<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import {
  BaseArticleCard,
  BaseButton,
  BaseErrorMessage,
  BaseHint,
  BaseLinkButton,
  BasePill,
  BaseWarningText,
  type TitleHandle,
} from '#renderer/shared/ui/index.ts';
import type { ClaudeSubscriptionSetup } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeClaudeState, describeClaudeSteps } from '../../domain/model-providers.ts';
import ProviderSwitch from '../ProviderSwitch.vue';
import SetupStep from './SetupStep.vue';

// The card of the Claude plan in Settings → Model providers: its state and its switch, then its three steps, to
// install Claude Code, to sign in, and to connect the agents, and why the last change failed. Connect says that it
// connects while it runs. Connect and Disconnect keep the focus while they run. While the plan is off, its steps wait.
// focusTitle() of its template ref gives the focus to its title, such as once the agents are connected.
const { setup, isOn, isSwitchSaving, isConnecting, isDisconnecting, error, hasFailed, failures } = defineProps<{
  setup: ClaudeSubscriptionSetup;
  // Whether the plan is on, as saved: its Off pill, and whether its steps can be used.
  isOn: boolean;
  isSwitchSaving: boolean;
  isConnecting: boolean;
  isDisconnecting: boolean;
  error: unknown;
  // Whether error is that of the last change, which comes into view, not the problem the plan records.
  hasFailed: boolean;
  failures: number;
}>();
const emit = defineEmits<{ install: []; signIn: []; connect: []; disconnect: []; openAccounts: [] }>();
// What the switch shows.
const shownIsOn = defineModel<boolean>('switch', { required: true });

// The integration origin shown on the card, the same in every language.
const PROVIDER_ORIGIN = 'OpenCode';

const state = computed(() => describeClaudeState(setup.state));
const steps = computed(() => describeClaudeSteps(setup));
const card = useTemplateRef<TitleHandle>('card');

defineExpose({
  focusTitle: () => {
    card.value?.focusTitle();
  },
} satisfies TitleHandle);
</script>

<template>
  <BaseArticleCard ref="card" :title="text('domain.providers.claudeAgent.label')" is-named-by-title is-title-focusable>
    <template #actions>
      <span class="muted">{{ PROVIDER_ORIGIN }}</span>
      <BasePill :label="state.label" :tone="state.tone" />
      <BasePill v-if="!isOn" :label="text('settings.providers.off')" tone="neutral" />
      <ProviderSwitch v-model="shownIsOn" :provider="text('domain.providers.claudeAgent.label')" :is-saving="isSwitchSaving" />
    </template>
    <BaseHint :message="text('settings.claudeSubscription.description')" />
    <BaseWarningText
      v-if="setup.planOverridingVariable !== null"
      :message="text('settings.claudeSubscription.apiKeyOverride', { variable: setup.planOverridingVariable })"
    />
    <ol class="setup-steps">
      <SetupStep
        v-for="step in steps"
        :key="step.kind"
        :title="step.title"
        :is-done="step.isDone"
        :done-label="text('settings.claudeSubscription.done')"
      >
        <span v-if="step.note !== null" class="muted"><AppText :text="step.note" /></span>
        <BaseButton
          v-if="step.button === 'install'"
          :label="text('settings.claudeSubscription.install')"
          :aria-label="text('settings.claudeSubscription.installLabel')"
          :disabled="!isOn"
          @click="emit('install')"
        />
        <BaseButton
          v-else-if="step.button === 'sign-in'"
          :label="text('settings.claudeSubscription.signIn')"
          :aria-label="text('settings.claudeSubscription.signInLabel')"
          :disabled="!isOn"
          @click="emit('signIn')"
        />
        <BaseButton
          v-else-if="step.button === 'connect'"
          :label="isConnecting ? text('settings.claudeSubscription.connecting') : text('settings.claudeSubscription.connect')"
          :aria-label="
            isConnecting ? text('settings.claudeSubscription.connectingLabel') : text('settings.claudeSubscription.connectLabel')
          "
          :is-busy="isConnecting"
          :disabled="!isOn"
          @click="emit('connect')"
        />
      </SetupStep>
    </ol>
    <BaseHint :message="isConnecting ? text('settings.claudeSubscription.connectingHint') : null" :hidden="!isConnecting" />
    <BaseErrorMessage :error="error" :announcement="failures" :is-scrolled-to="hasFailed" />
    <BaseHint :message="text('settings.claudeSubscription.tokenHint')">
      <BaseLinkButton :label="text('settings.claudeSubscription.logOutInAccounts')" @click="emit('openAccounts')" />
    </BaseHint>
    <div v-if="setup.canDisconnect && !setup.isConnecting" class="card-actions">
      <BaseButton
        :label="text('settings.claudeSubscription.disconnect')"
        :aria-label="text('settings.claudeSubscription.disconnectLabel')"
        variant="quiet"
        :is-busy="isDisconnecting"
        @click="emit('disconnect')"
      />
    </div>
  </BaseArticleCard>
</template>
