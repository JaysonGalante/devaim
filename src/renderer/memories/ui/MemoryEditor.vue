<script setup lang="ts">
import { computed } from 'vue';
import { formatRelativeTime, useLanguage } from '#renderer/shared/i18n/index.ts';
import {
  BaseButton,
  BaseEmptyState,
  BaseErrorMessage,
  BaseFormActions,
  BaseStatusMessage,
  BaseSubsectionHeader,
  BaseTextarea,
} from '#renderer/shared/ui/index.ts';
import type { NewMemory } from '#shared/contract';
import { describeError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { MemoryEditorState } from '../domain/memories.ts';
import NewMemoryForm from './NewMemoryForm.vue';

// The editor of Settings → Memories: what to do while no memory is open, the memory open under its file name, with its
// content to edit, Save, Delete and a status line, why a memory could not be opened, or the form of a new memory. The
// status line says when the memory changed, as it was when it opened, until a save or a deletion ends. Each memory
// opened draws its text and its status line afresh, as the old section did: the text starts with no undo history,
// and a screen reader hears a new status only when a save or a deletion ends, each time, even in the same words. A memory
// that cannot be opened says why again each time the user opens it.
const { editor, isSaving, isDeleting, isCreating } = defineProps<{
  editor: MemoryEditorState;
  isSaving: boolean;
  isDeleting: boolean;
  isCreating: boolean;
}>();
const emit = defineEmits<{ save: []; delete: []; create: [memory: NewMemory] }>();
const content = defineModel<string>('content', { required: true });
const language = useLanguage();
const status = computed<Text | null>(() => {
  if (editor.kind !== 'open') return null;
  if (editor.outcome === null) {
    return text('settings.memories.changed', { time: formatRelativeTime(editor.memory.modifiedAt, language, editor.readAt) });
  }
  return editor.outcome === 'saved' ? text('settings.memories.saved') : describeError(editor.outcome);
});
</script>

<template>
  <div class="memory-editor">
    <BaseEmptyState
      v-if="editor.kind === 'empty'"
      :message="text(editor.isDeleted ? 'settings.memories.deleted' : 'settings.memories.pickMemory')"
    />
    <template v-else-if="editor.kind === 'open'">
      <BaseSubsectionHeader class="mono" :title="editor.memory.fileName" />
      <BaseTextarea
        :key="editor.id"
        v-model="content"
        class="memory-textarea mono"
        :label="text('settings.memories.contentLabel', { file: editor.memory.fileName })"
        spellcheck="false"
      />
      <BaseFormActions :key="editor.id">
        <BaseButton :label="text('common.save')" variant="primary" size="regular" :is-busy="isSaving" @click="emit('save')" />
        <BaseButton :label="text('common.delete')" variant="danger-quiet" size="regular" :is-busy="isDeleting" @click="emit('delete')" />
        <BaseStatusMessage :message="status" :announcement="editor.outcomes" is-small />
      </BaseFormActions>
    </template>
    <template v-else-if="editor.kind === 'unreadable'">
      <BaseSubsectionHeader class="mono" :title="editor.memory.fileName" />
      <BaseErrorMessage :key="editor.id" :error="editor.error" />
    </template>
    <NewMemoryForm
      v-else
      :key="editor.id"
      :create-error="editor.createError"
      :failures="editor.failures"
      :is-creating="isCreating"
      @create="emit('create', $event)"
    />
  </div>
</template>
