<script setup lang="ts">
import { nextTick, onMounted, useTemplateRef } from 'vue';
import { BaseButton, BaseDialog, BaseErrorMessage, BaseField, BaseTextInput, type TextInputHandle } from '#renderer/shared/ui/index.ts';
import type { ModelProvider } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// The dialog that takes the key of a provider, open while the screen draws it, with the focus in its field, as in the
// old dialog, and why the last save failed under it. Get a key shows when the provider has a page that gives one. Save
// key stays busy while isSaving, with the focus, as the user approved. save, openKeyPage and close report its buttons;
// close also reports Escape.
const { provider, error, failures, isSaving } = defineProps<{
  provider: ModelProvider;
  error: unknown;
  failures: number;
  isSaving: boolean;
}>();
const emit = defineEmits<{ save: []; openKeyPage: []; close: [] }>();
const apiKey = defineModel<string>('apiKey', { required: true });

const keyInput = useTemplateRef<TextInputHandle>('keyInput');

// Once the dialog is open: a field of a dialog that is not open yet cannot take the focus.
onMounted(async () => {
  await nextTick();
  keyInput.value?.focus();
});
</script>

<template>
  <BaseDialog
    :open="true"
    :title="text('settings.providers.enterKeyTitle', { provider: provider.label })"
    size="narrow"
    is-form
    @update:open="emit('close')"
    @submit="emit('save')"
  >
    <BaseField :label="text('settings.providers.apiKeyLabel')">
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
    <BaseErrorMessage :key="failures" :error="error" />
    <template #footer>
      <BaseButton
        v-if="provider.keyPageUrl"
        :label="text('settings.providers.getKey')"
        variant="quiet"
        size="regular"
        @click="emit('openKeyPage')"
      />
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" @click="emit('close')" />
      <BaseButton :label="text('settings.providers.saveKey')" variant="primary" size="regular" type="submit" :is-busy="isSaving" />
    </template>
  </BaseDialog>
</template>
