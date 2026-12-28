<script setup lang="ts">
import { useTemplateRef, watch } from 'vue';
import { BaseButton, BaseField, BaseIcon, BaseIconButton, BaseTextarea, type TextareaHandle } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { MessageFormHandle } from './handles.ts';

// Where the user writes to the agent. Enter sends, and Shift+Enter starts a new line. Escape stops the agent, as the Stop button.
const { isWorking, isSending, isStopping, isStarting } = defineProps<{
  isWorking: boolean;
  isSending: boolean;
  isStopping: boolean;
  isStarting: boolean;
}>();
const emit = defineEmits<{ send: [message: string]; stop: []; restart: [] }>();
const draft = defineModel<string>({ required: true });

// Longer than the time between two presses in a row.
const SECOND_PRESS_MS = 500;

const form = useTemplateRef<HTMLFormElement>('form');
const field = useTemplateRef<TextareaHandle>('field');
let sendableAt = 0;

watch(draft, () => {
  sendableAt = 0;
});

function send(): void {
  const message = draft.value.trim();
  if (message !== '') emit('send', message);
}

function onKeydown(event: KeyboardEvent): void {
  // The keys of a composition choose a character, such as an accent.
  if (event.isComposing) return;
  if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
    event.preventDefault();
    // An Enter held on the button of a card, or pressed twice, goes on in the field, which gets the focus back: it is not for the
    // message, unless the user has written in it since.
    if (!event.repeat && performance.now() > sendableAt) send();
  }
  if (event.key === 'Escape' && isWorking) emit('stop');
}

defineExpose({
  focus: () => {
    sendableAt = performance.now() + SECOND_PRESS_MS;
    field.value?.focus();
  },
  hasFocus: () => form.value?.contains(document.activeElement) ?? false,
} satisfies MessageFormHandle);
</script>

<template>
  <form ref="form" class="message-form" @submit.prevent="send">
    <BaseField :label="text('conversations.message.label')" is-label-muted>
      <BaseTextarea
        ref="field"
        v-model="draft"
        rows="2"
        is-growing
        :placeholder="text('conversations.message.placeholder')"
        @keydown="onKeydown"
      />
    </BaseField>
    <div class="message-actions">
      <BaseIconButton
        class="message-restart"
        icon="refresh"
        :label="text('conversations.message.restart')"
        :is-busy="isStarting || isSending"
        @click="emit('restart')"
      />
      <BaseButton
        v-if="isWorking"
        :label="text('conversations.message.stop')"
        variant="danger-quiet"
        :is-busy="isStopping"
        @click="emit('stop')"
      >
        <template #before><BaseIcon name="stop" /></template>
      </BaseButton>
      <BaseButton :label="text('conversations.message.send')" variant="primary" type="submit" :is-busy="isSending || draft.trim() === ''">
        <template #before><BaseIcon name="send" /></template>
      </BaseButton>
    </div>
  </form>
</template>

<style scoped lang="scss">
.message-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border-top: 1px solid var(--border);
}

.message-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2);
}

// Away from the buttons that the user presses all the time.
.message-restart {
  margin-right: auto;
}
</style>
