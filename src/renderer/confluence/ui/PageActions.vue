<script setup lang="ts">
import { computed, onBeforeUpdate, onUpdated, useTemplateRef } from 'vue';
import { BaseButton, BaseWarningCard, type ButtonHandle } from '#renderer/shared/ui/index.ts';
import type { PageLocalState } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// What the user can do with the page on screen. A page with no local change has nothing to push nor to discard. When the
// button that has the focus goes or turns off, such as Push once the page is pushed, the first button takes it.
const { localState, isEditing, isBusy, hasAddress } = defineProps<{
  localState: PageLocalState;
  isEditing: boolean;
  isBusy: boolean;
  // Whether devaim knows where the page is on Confluence.
  hasAddress: boolean;
}>();
const emit = defineEmits<{ edit: []; done: []; push: []; discard: []; open: [] }>();

// Why a page with local changes cannot be pushed, and what the user can do. Nothing failed: these are warnings.
const PUSH_REFUSALS: Partial<Record<PageLocalState, { reason: Text; hint: Text }>> = {
  conflict: { reason: text('dri.confluencePages.conflictTitle'), hint: text('dri.confluencePages.conflictHint') },
  left: { reason: text('dri.confluencePages.leftTitle'), hint: text('dri.confluencePages.leftHint') },
};
const pushRefusal = computed(() => PUSH_REFUSALS[localState]);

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
      :title="pushRefusal?.reason"
      :disabled="localState !== 'changed'"
      :is-busy="isBusy"
      @click="emit('push')"
    />
    <BaseButton
      v-if="localState === 'changed'"
      :label="text('dri.confluencePages.discardLocalChanges')"
      variant="danger-quiet"
      :is-busy="isBusy"
      @click="emit('discard')"
    />
    <BaseButton v-if="hasAddress" :label="text('dri.confluencePages.openInConfluence')" variant="quiet" @click="emit('open')" />
    <BaseWarningCard v-if="pushRefusal" :title="pushRefusal.reason" :message="pushRefusal.hint">
      <template #actions>
        <BaseButton
          :label="text('dri.confluencePages.discardLocalChanges')"
          variant="danger-quiet"
          :is-busy="isBusy"
          @click="emit('discard')"
        />
      </template>
    </BaseWarningCard>
  </div>
</template>
