<script setup lang="ts">
import { shallowRef } from 'vue';
import { BaseButton, BaseDialog, BaseErrorMessage, BaseField, BaseTextInput } from '#renderer/shared/ui/index.ts';
import { MAX_CODE_VIEWER_THEME_NAME_LENGTH } from '#shared/contract';
import { rawText, text } from '#shared/i18n/text.ts';

// The dialog of the name of a new theme, and why its last creation failed. While devaim creates it, the dialog stays open, so that the
// user sees the answer.
const { sourceName } = defineProps<{
  // The theme whose colors it starts with.
  sourceName: string;
  error: unknown;
  failures: number;
  isCreating: boolean;
}>();
const emit = defineEmits<{ create: [name: string] }>();
const isOpen = defineModel<boolean>('open', { required: true });

const name = shallowRef('');
</script>

<template>
  <BaseDialog
    v-model:open="isOpen"
    :title="text('settings.codeThemes.newTheme')"
    size="narrow"
    is-form
    :is-busy="isCreating"
    @submit="emit('create', name)"
    @closed="name = ''"
  >
    <BaseField :label="text('common.name')" :hint="text('settings.codeThemes.newThemeHint', { name: rawText(sourceName) })">
      <BaseTextInput v-model="name" autocomplete="off" required :maxlength="MAX_CODE_VIEWER_THEME_NAME_LENGTH" />
    </BaseField>
    <BaseErrorMessage :error="error" :announcement="failures" />
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" :is-busy="isCreating" @click="isOpen = false" />
      <BaseButton :label="text('settings.codeThemes.createTheme')" variant="primary" size="regular" type="submit" :is-busy="isCreating" />
    </template>
  </BaseDialog>
</template>
