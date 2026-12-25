<script setup lang="ts">
import { useTemplateRef, watch } from 'vue';
import { BaseButton, BaseDialog, BaseErrorMessage, BaseHint, BaseStatusMessage, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import type { ModelProvider, ProviderSignInMethod } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import type { SignInAnswers, SignInStep } from '../../domain/provider-sign-in.ts';
import type { ProviderSignInDialogHandle, SignInFormHandle, SignInWaitHandle } from './handles.ts';
import SignInForm from './SignInForm.vue';
import SignInWaitStep from './SignInWaitStep.vue';

// The dialog that signs in to a provider, open while the screen draws it: the step of the sign-in shown, why the last
// one failed above its buttons, as the user approved, and the buttons of the step. Each step takes the focus where the
// old dialog gave it as it shows. Save key, Continue and Complete sign-in stay busy while isSending, with the focus, as
// the user approved. Cancel of the form of a method reports back when there are several methods, close otherwise, as
// Close and Escape do. focusField() gives the focus to a field of the form.
const { provider, step, answers, error, failures, isSending, isCopied } = defineProps<{
  provider: ModelProvider;
  step: SignInStep;
  answers: SignInAnswers;
  error: unknown;
  failures: number;
  isSending: boolean;
  isCopied: boolean;
}>();
const emit = defineEmits<{
  answer: [fieldKey: string, value: string];
  choose: [method: ProviderSignInMethod];
  readAgain: [];
  tryAgain: [];
  send: [];
  complete: [code: string];
  openPage: [];
  copy: [];
  back: [];
  close: [];
}>();
const apiKey = defineModel<string>('apiKey', { required: true });

const form = useTemplateRef<SignInFormHandle>('form');
const wait = useTemplateRef<SignInWaitHandle>('wait');
const cancelButton = useTemplateRef<ButtonHandle>('cancelButton');
const closeButton = useTemplateRef<ButtonHandle>('closeButton');
const tryAgainButton = useTemplateRef<ButtonHandle>('tryAgainButton');
const pageButton = useTemplateRef<ButtonHandle>('pageButton');
let firstMethod: ButtonHandle | null = null;

watch(() => step, focusStep, { flush: 'post' });

function keepMethod(index: number, handle: unknown): void {
  if (index === 0) firstMethod = handle as ButtonHandle | null;
}

function focusStep(shown: SignInStep): void {
  switch (shown.kind) {
    case 'reading':
    case 'starting':
      return;
    case 'unread':
    case 'failed':
      tryAgainButton.value?.focus();
      return;
    case 'no-method':
      closeButton.value?.focus();
      return;
    case 'methods':
      firstMethod?.focus();
      return;
    case 'form':
      form.value?.focusFirst();
      return;
    case 'waiting':
      focusWait(shown.wait.focus);
      return;
    default:
      throw new UnreachableCaseError(shown);
  }
}

function focusWait(target: 'code' | 'copy' | 'page' | 'cancel'): void {
  switch (target) {
    case 'code':
      wait.value?.focusCode();
      return;
    case 'copy':
      wait.value?.focusCopy();
      return;
    case 'page':
      pageButton.value?.focus();
      return;
    case 'cancel':
      cancelButton.value?.focus();
      return;
    default:
      throw new UnreachableCaseError(target);
  }
}

function cancel(): void {
  if (step.kind === 'form' && step.isOneOfMethods) emit('back');
  else emit('close');
}

function retry(): void {
  if (step.kind === 'unread') emit('readAgain');
  else emit('tryAgain');
}

defineExpose({
  focusField: (fieldKey) => {
    form.value?.focusField(fieldKey);
  },
} satisfies ProviderSignInDialogHandle);
</script>

<template>
  <BaseDialog
    :open="true"
    :title="text('settings.providers.signInTitle', { provider: provider.label })"
    size="narrow"
    :is-form="step.kind === 'form'"
    @update:open="emit('close')"
    @submit="emit('send')"
  >
    <div v-if="step.kind === 'reading'" class="provider-signin-step">
      <BaseStatusMessage :message="text('settings.providers.loadingSignIn', { provider: provider.label })" />
    </div>
    <div v-else-if="step.kind === 'methods'" class="provider-signin-step">
      <BaseHint :message="text('settings.providers.chooseSignInMethod', { provider: provider.label })" />
      <div class="provider-signin-methods">
        <BaseButton
          v-for="(method, index) in step.methods"
          :key="index"
          :ref="(handle) => keepMethod(index, handle)"
          :label="method.label"
          :variant="index === 0 ? 'primary' : 'default'"
          size="regular"
          @click="emit('choose', method)"
        />
      </div>
    </div>
    <div v-else-if="step.kind === 'form'" class="provider-signin-step">
      <SignInForm
        ref="form"
        v-model:api-key="apiKey"
        :method="step.method"
        :answers="answers"
        @answer="(fieldKey, value) => emit('answer', fieldKey, value)"
      />
    </div>
    <div v-else-if="step.kind === 'starting'" class="provider-signin-step">
      <BaseStatusMessage :message="text('settings.providers.waitingForBrowser')" />
    </div>
    <div v-else-if="step.kind === 'waiting'" class="provider-signin-step">
      <SignInWaitStep
        ref="wait"
        :wait="step.wait"
        :is-copied="isCopied"
        :is-sending="isSending"
        @copy="emit('copy')"
        @complete="(code) => emit('complete', code)"
      />
    </div>
    <BaseErrorMessage :key="failures" :error="error" />
    <template #footer>
      <BaseButton
        v-if="step.kind === 'no-method'"
        ref="closeButton"
        :label="text('common.close')"
        variant="quiet"
        size="regular"
        @click="emit('close')"
      />
      <template v-else>
        <BaseButton ref="cancelButton" :label="text('common.cancel')" variant="quiet" size="regular" @click="cancel" />
        <BaseButton
          v-if="step.kind === 'unread' || step.kind === 'failed'"
          ref="tryAgainButton"
          :label="text('settings.providers.tryAgain')"
          variant="primary"
          size="regular"
          @click="retry"
        />
        <BaseButton
          v-else-if="step.kind === 'form'"
          :label="step.method.type === 'key' ? text('settings.providers.saveKey') : text('settings.providers.continue')"
          variant="primary"
          size="regular"
          type="submit"
          :is-busy="isSending"
        />
        <BaseButton
          v-else-if="step.kind === 'waiting' && step.wait.pageUrl !== null"
          ref="pageButton"
          :label="text('settings.providers.openSignInPage')"
          size="regular"
          @click="emit('openPage')"
        />
      </template>
    </template>
  </BaseDialog>
</template>
