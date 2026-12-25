<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { BaseField, BaseSelect, BaseTextInput, type SelectHandle, type TextInputHandle } from '#renderer/shared/ui/index.ts';
import type { ProviderSignInMethod } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { type SignInAnswers, describeFieldOptions, isFieldVisible } from '../../domain/provider-sign-in.ts';
import type { SignInFormHandle } from './handles.ts';

// The form of a sign-in method: the fields OpenCode asks for, each shown while its conditions hold, then the key when
// the method is a key. A field the form hides stays disabled, with its answer. answer reports what the user chose or
// typed in a field. focusFirst() gives the focus to the first field shown; focusField() to a field.
const { method, answers } = defineProps<{ method: ProviderSignInMethod; answers: SignInAnswers }>();
const emit = defineEmits<{ answer: [fieldKey: string, value: string] }>();
const apiKey = defineModel<string>('apiKey', { required: true });

const controls = new Map<string, SelectHandle | TextInputHandle>();
const keyInput = useTemplateRef<TextInputHandle>('keyInput');

function keepControl(fieldKey: string, handle: unknown): void {
  if (handle === null) controls.delete(fieldKey);
  else controls.set(fieldKey, handle as SelectHandle | TextInputHandle);
}

defineExpose({
  focusFirst: () => {
    const field = method.form.find((candidate) => isFieldVisible(candidate, answers));
    if (field) controls.get(field.key)?.focus();
    else keyInput.value?.focus();
  },
  focusField: (fieldKey) => {
    controls.get(fieldKey)?.focus();
  },
} satisfies SignInFormHandle);
</script>

<template>
  <div class="provider-signin-fields">
    <BaseField v-for="field in method.form" :key="field.key" :label="field.title" :hidden="!isFieldVisible(field, answers)">
      <BaseSelect
        v-if="field.options && field.options.length > 0"
        :ref="(handle) => keepControl(field.key, handle)"
        :model-value="answers[field.key] ?? ''"
        :options="describeFieldOptions(field)"
        :disabled="!isFieldVisible(field, answers)"
        @update:model-value="emit('answer', field.key, $event)"
      />
      <BaseTextInput
        v-else
        :ref="(handle) => keepControl(field.key, handle)"
        :model-value="answers[field.key] ?? ''"
        autocomplete="off"
        spellcheck="false"
        :required="field.required"
        :placeholder="field.placeholder ?? ''"
        :disabled="!isFieldVisible(field, answers)"
        @update:model-value="emit('answer', field.key, $event)"
      />
    </BaseField>
    <BaseField v-if="method.type === 'key'" :label="text('settings.providers.apiKeyLabel')">
      <BaseTextInput
        ref="keyInput"
        v-model="apiKey"
        type="password"
        class="mono"
        autocomplete="off"
        spellcheck="false"
        required
        :placeholder="text('settings.providers.apiKeyPlaceholder')"
      />
    </BaseField>
  </div>
</template>
