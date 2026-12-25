<script setup lang="ts">
import { nextTick, shallowRef, useTemplateRef, watch } from 'vue';
import { useSetting } from '#renderer/settings/index.ts';
import { type InlineTerminalHandle, InlineTerminalView } from '#renderer/terminals/index.ts';
import type { ModelProvider } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import { useClaudeSubscription } from '../../application/use-claude-subscription.ts';
import { useModelProviders } from '../../application/use-model-providers.ts';
import type { ProviderAction } from '../../domain/model-providers.ts';
import type { ModelProvidersSectionHandle } from './handles.ts';
import ModelProvidersSection from './ModelProvidersSection.vue';
import ProviderKeyView from './ProviderKeyView.vue';
import ProviderSignInView from './ProviderSignInView.vue';

// Settings → Model providers, live from the settings, Vertex AI, the Claude plan and the providers, which the settings
// view reads again each time it shows the section. The terminals run the installs and the sign-ins of the Google Cloud
// CLI and of Claude Code; each end of a program reads everything again, as the old section did. Sign in and Enter key
// open the dialogs that sign in to a provider or take its key, which write the providers they change: a sign-in reads
// everything again, as the old section did, and a key tells the models changed. modelsChange reports each change of
// the models, such as a provider turned off, and openAccounts the link to Settings → Accounts. The focus stays where it
// is through the reads, as the user approved, and goes to the title of the Claude plan once the agents are connected or
// disconnected, as the old section did.
const emit = defineEmits<{ modelsChange: []; openAccounts: [] }>();

const tellModelsChange = () => {
  emit('modelsChange');
};
const {
  value: freeModels,
  error: freeModelsError,
  change: changeFreeModels,
} = useSetting('areFreeModelsEnabled', { onSaved: tellModelsChange });
const {
  vertex,
  vertexReadError,
  providers,
  providersReadError,
  turnedOff,
  switching,
  errors,
  failures,
  isSigningInToOpenRouter,
  vertexProjectId,
  vertexLocation,
  isSavingVertex,
  setEnabled,
  logOut,
  pasteKey,
  signInToOpenRouter,
  openKeyPage,
  saveVertex,
  forgetOthersError,
  readAgain,
} = useModelProviders({ onModelsChange: tellModelsChange });
const section = useTemplateRef<ModelProvidersSectionHandle>('section');
const {
  setup: claude,
  readError: claudeReadError,
  isConnecting,
  error: claudeError,
  failures: claudeFailures,
  status: claudeStatus,
  statusCount: claudeStatusCount,
  connect,
  disconnect,
} = useClaudeSubscription({
  onChanged: () => {
    tellModelsChange();
    void nextTick(() => section.value?.focusClaudeTitle());
  },
});
const vertexTerminal = useTemplateRef<InlineTerminalHandle>('vertexTerminal');
const claudeTerminal = useTemplateRef<InlineTerminalHandle>('claudeTerminal');
// Each failure of the free models, so that a screen reader says it again, even in the same words.
const freeModelsFailures = shallowRef(0);
// The provider whose dialog is open, to sign in or to take its key.
const signingInTo = shallowRef<ModelProvider | null>(null);
const takingKeyOf = shallowRef<ModelProvider | null>(null);

watch(freeModelsError, (error) => {
  if (error) freeModelsFailures.value += 1;
});

function readEverythingAgain(): void {
  readAgain();
  tellModelsChange();
}

function installGcloud(): void {
  void vertexTerminal.value?.run('gcloud-install', text('settings.providers.installingGoogleCloudCli'));
}

function signInToGoogle(): void {
  void vertexTerminal.value?.run('gcloud-login', text('settings.providers.googleSignInSteps'));
}

function installClaude(): void {
  void claudeTerminal.value?.run('claude-install', text('settings.providers.installingClaudeCode'));
}

function signInToClaude(): void {
  void claudeTerminal.value?.run('claude-login', text('settings.providers.claudeSignInSteps'));
}

function endSignIn(): void {
  signingInTo.value = null;
  forgetOthersError();
  readEverythingAgain();
}

function endKey(): void {
  takingKeyOf.value = null;
  forgetOthersError();
  tellModelsChange();
}

async function act(action: ProviderAction, providerId: string): Promise<void> {
  const provider = providers.value?.providers.find((candidate) => candidate.id === providerId);
  if (!provider) return;
  switch (action) {
    case 'sign-in':
      signingInTo.value = provider;
      return;
    case 'enter-key':
      takingKeyOf.value = provider;
      return;
    case 'openrouter-sign-in':
      await signInToOpenRouter();
      return;
    case 'get-key':
      openKeyPage(provider);
      return;
    case 'paste-key':
      await pasteKey(providerId);
      return;
    case 'disconnect':
      await logOut(providerId);
      return;
    default:
      throw new UnreachableCaseError(action);
  }
}
</script>

<template>
  <ModelProvidersSection
    v-if="freeModels !== undefined && turnedOff !== undefined && vertexProjectId !== undefined && vertexLocation !== undefined"
    ref="section"
    v-model:vertex-project-id="vertexProjectId"
    v-model:vertex-location="vertexLocation"
    :free-models="freeModels"
    :vertex="vertex"
    :vertex-read-error="vertexReadError"
    :claude="claude"
    :claude-read-error="claudeReadError"
    :providers="providers"
    :providers-read-error="providersReadError"
    :turned-off="turnedOff"
    :switching="switching"
    :free-models-error="freeModelsError"
    :free-models-failures="freeModelsFailures"
    :errors="errors"
    :failures="failures"
    :is-saving-vertex="isSavingVertex"
    :is-connecting="isConnecting"
    :claude-error="claudeError"
    :claude-failures="claudeFailures"
    :claude-status="claudeStatus"
    :claude-status-count="claudeStatusCount"
    :is-signing-in-to-open-router="isSigningInToOpenRouter"
    @update:free-models="changeFreeModels"
    @set-enabled="setEnabled"
    @install-gcloud="installGcloud"
    @sign-in-to-google="signInToGoogle"
    @save-vertex="saveVertex"
    @install-claude="installClaude"
    @sign-in-to-claude="signInToClaude"
    @connect="connect"
    @disconnect="disconnect"
    @open-accounts="emit('openAccounts')"
    @act="act"
  >
    <template #vertexTerminal>
      <InlineTerminalView ref="vertexTerminal" @exit="readEverythingAgain" />
    </template>
    <template #claudeTerminal>
      <InlineTerminalView ref="claudeTerminal" @exit="readEverythingAgain" />
    </template>
  </ModelProvidersSection>
  <ProviderSignInView v-if="signingInTo" :key="signingInTo.id" :provider="signingInTo" @connected="endSignIn" @close="signingInTo = null" />
  <ProviderKeyView v-if="takingKeyOf" :key="takingKeyOf.id" :provider="takingKeyOf" @saved="endKey" @close="takingKeyOf = null" />
</template>
