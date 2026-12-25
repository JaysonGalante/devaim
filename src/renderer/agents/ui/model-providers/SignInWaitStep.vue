<script setup lang="ts">
import { shallowRef, useTemplateRef } from 'vue';
import {
  BaseButton,
  BaseField,
  BaseHint,
  BaseStatusMessage,
  BaseTextInput,
  type ButtonHandle,
  type TextInputHandle,
} from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { SignInWait } from '../../domain/provider-sign-in.ts';
import type { SignInWaitHandle } from './handles.ts';

// The step of a sign-in that waits for the browser: the instructions of OpenCode, the code they give to type in the
// browser with a button that copies it, then the form of the code the page gives, when it gives one. The code typed
// stays until the step ends. copy and complete report Copy code and the code sent; Complete sign-in is busy while
// isSending. focusCode() and focusCopy() give the focus to the field of the code or to Copy code.
const { wait, isCopied, isSending } = defineProps<{ wait: SignInWait; isCopied: boolean; isSending: boolean }>();
const emit = defineEmits<{ copy: []; complete: [code: string] }>();

const code = shallowRef('');
const codeInput = useTemplateRef<TextInputHandle>('codeInput');
const copyButton = useTemplateRef<ButtonHandle>('copyButton');

defineExpose({
  focusCode: () => {
    codeInput.value?.focus();
  },
  focusCopy: () => {
    copyButton.value?.focus();
  },
} satisfies SignInWaitHandle);
</script>

<template>
  <BaseHint v-if="wait.instructions !== null" :message="wait.instructions" />
  <div v-if="wait.deviceCode !== null" class="provider-device-code">
    <code class="mono">{{ wait.deviceCode }}</code>
    <BaseButton
      ref="copyButton"
      :label="isCopied ? text('settings.providers.codeCopied') : text('settings.providers.copyCode')"
      variant="quiet"
      @click="emit('copy')"
    />
  </div>
  <BaseStatusMessage :message="text('settings.providers.waitingForBrowser')" />
  <form v-if="wait.hasCodeForm" class="provider-signin-fields" @submit.prevent="emit('complete', code)">
    <BaseField :label="text('settings.providers.authCodeLabel')">
      <div class="input-row">
        <BaseTextInput
          ref="codeInput"
          v-model="code"
          class="mono"
          autocomplete="off"
          spellcheck="false"
          required
          :placeholder="text('settings.providers.authCodePlaceholder')"
        />
        <BaseButton
          :label="text('settings.providers.completeSignIn')"
          variant="primary"
          size="regular"
          type="submit"
          :is-busy="isSending"
        />
      </div>
    </BaseField>
  </form>
</template>
