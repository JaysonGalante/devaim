<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue';
import { BaseButton, BaseField, BaseTextarea } from '#renderer/shared/ui/index.ts';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';
import { type ReviewComment, isAdded } from '../domain/review-comments.ts';

// Where the user writes a comment. Ctrl+Enter, or Command+Enter, keeps it. Escape closes the editor, but only while that
// loses nothing. place is the line of the comment in words. The focus tells that the user writes here, as a key does: an
// editor left open in another view belongs to the one where the user goes on (findPlace()).
const { comment, place } = defineProps<{ comment: ReviewComment; place: Text }>();
const emit = defineEmits<{ write: [draft: string]; cancel: []; save: [] }>();

const form = useTemplateRef<HTMLFormElement>('form');
const isMissing = shallowRef(false);
const draft = computed({
  get: () => comment.draft ?? '',
  set: (nextDraft) => {
    isMissing.value = false;
    emit('write', nextDraft);
  },
});

function save(): void {
  if (draft.value.trim() !== '') {
    emit('save');
    return;
  }
  isMissing.value = true;
  form.value?.querySelector('textarea')?.focus();
}

function onKeydown(event: KeyboardEvent): void {
  // The keys of a composition choose a character, such as an accent.
  if (event.isComposing) return;
  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) save();
  if (event.key === 'Escape' && draft.value.trim() === comment.text) emit('cancel');
}
</script>

<template>
  <form ref="form" class="editor" novalidate @submit.prevent="save" @keydown="onKeydown" @focusin="emit('write', draft)">
    <BaseField
      is-label-muted
      :label="joinTexts([text('projects.changes.yourComment'), place], ' · ')"
      :error="isMissing ? text('projects.changes.commentMissing') : null"
    >
      <BaseTextarea v-model="draft" rows="3" />
    </BaseField>
    <div class="editor-actions">
      <BaseButton :label="text('common.cancel')" variant="quiet" @click="emit('cancel')" />
      <BaseButton :label="isAdded(comment) ? text('common.save') : text('projects.changes.commentAdd')" variant="primary" type="submit" />
    </div>
  </form>
</template>

<style scoped lang="scss">
.editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-2-5) var(--space-2-5);
}

.editor-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}

// In a narrow window, a label takes two lines rather than leave the comment.
.editor-actions > button {
  max-width: 100%;
  white-space: normal;
}
</style>
