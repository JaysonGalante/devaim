<script setup lang="ts">
import { shallowRef } from 'vue';
import { BaseButton, BaseDialog, BaseErrorMessage, BaseField, BaseSelect } from '#renderer/shared/ui/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { FolderOption } from '../../domain/project-tree.ts';

// The dialog that moves a project or a folder to another folder, open while the screen draws it, and why the last move failed
// under its field. While it moves, it stays open, so that the user sees the answer. save and close report its buttons; close
// also reports Escape.
const { currentFolderId } = defineProps<{
  title: Text;
  options: readonly FolderOption[];
  currentFolderId: string;
  error: unknown;
  failures: number;
  isSaving: boolean;
}>();
const emit = defineEmits<{ save: [folderId: string]; close: [] }>();

const folderId = shallowRef(currentFolderId);
</script>

<template>
  <BaseDialog
    :open="true"
    :title="title"
    size="narrow"
    is-form
    :is-busy="isSaving"
    @update:open="emit('close')"
    @submit="emit('save', folderId)"
  >
    <BaseField :label="text('common.folder')"><BaseSelect v-model="folderId" :options="options" /></BaseField>
    <BaseErrorMessage :error="error" :announcement="failures" />
    <template #footer>
      <BaseButton :label="text('common.cancel')" variant="quiet" size="regular" :is-busy="isSaving" @click="emit('close')" />
      <BaseButton :label="text('projects.folders.move')" variant="primary" size="regular" type="submit" :is-busy="isSaving" />
    </template>
  </BaseDialog>
</template>
