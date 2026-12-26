<script setup lang="ts">
import { shallowRef } from 'vue';
import { BaseButton, BaseDialog, BaseErrorMessage, BaseField, BaseTextInput } from '#renderer/shared/ui/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';

// The dialog of the name of a folder, a new one or not, open while the screen draws it, and why the last save failed under
// its field. While it saves, it stays open, so that the user sees the answer. save and close report its buttons; close also
// reports Escape.
const { initialName } = defineProps<{
  title: Text;
  confirmLabel: Text;
  initialName: string;
  error: unknown;
  failures: number;
  isSaving: boolean;
}>();
const emit = defineEmits<{ save: [name: string]; close: [] }>();

const MAX_LENGTH = 60;
const name = shallowRef(initialName);
</script>

<template>
  <BaseDialog
    :open="true"
    :title="title"
    size="narrow"
    is-form
    :is-busy="isSaving"
    @update:open="emit('close')"
    @submit="emit('save', name)"
  >
    <BaseField :label="text('common.name')">
      <BaseTextInput v-model="name" autocomplete="off" required :maxlength="MAX_LENGTH" />
    </BaseField>
    <BaseErrorMessage :error="error" :announcement="failures" />
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" :is-busy="isSaving" @click="emit('close')" />
      <BaseButton :label="confirmLabel" variant="primary" size="regular" type="submit" :is-busy="isSaving" />
    </template>
  </BaseDialog>
</template>
