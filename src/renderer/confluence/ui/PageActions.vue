<script setup lang="ts">
import { onBeforeUpdate, onUpdated, useTemplateRef } from 'vue';
import { BaseButton, BaseErrorText, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import type { PageLocalState } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';

// What the user can do with the page on screen. A page with no local change has nothing to push nor to discard. A page in
// conflict cannot be pushed: Confluence has a newer version of it. When the button that has the focus goes or turns off,
// such as Push once the page is pushed, the first button takes it.
const { localState, isEditing, isBusy } = defineProps<{ localState: PageLocalState; isEditing: boolean; isBusy: boolean }>();
const emit = defineEmits<{ edit: []; done: []; push: []; discard: []; open: [] }>();

const actions = useTemplateRef<HTMLElement>('actions');
const switchButton = useTemplateRef<ButtonHandle>('switchButton');
let hadFocus = false;

onBeforeUpdate(() => {
  hadFocus = actions.value?.contains(document.activeElement) ?? false;
});
onUpdated(() => {
  const isFocusLost = document.activeElement === document.body || document.activeElement?.matches(':disabled');
  if (hadFocus && isFocusLost) switchButton.value?.focus();
});

function switchMode(): void {
  if (isEditing) emit('done');
  else emit('edit');
}
</script>

<template>
  <div ref="actions" class="card-actions">
    <BaseButton ref="switchButton" :label="text(isEditing ? 'dri.confluencePages.doneEditing' : 'common.edit')" @click="switchMode" />
    <BaseButton
      :label="text('dri.confluencePages.pushToConfluence')"
      variant="primary"
      :title="localState === 'conflict' ? text('dri.confluencePages.conflictTitle') : undefined"
      :disabled="localState !== 'changed'"
      :is-busy="isBusy"
      @click="emit('push')"
    />
    <BaseButton
      v-if="localState !== 'synced'"
      :label="text('dri.confluencePages.discardLocalChanges')"
      variant="danger-quiet"
      :is-busy="isBusy"
      @click="emit('discard')"
    />
    <BaseButton :label="text('dri.confluencePages.openInConfluence')" variant="quiet" @click="emit('open')" />
    <BaseErrorText v-if="localState === 'conflict'" :message="text('dri.confluencePages.conflictHint')" />
  </div>
</template>
