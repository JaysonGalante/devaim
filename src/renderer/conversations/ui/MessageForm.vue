<script setup lang="ts">
import { computed, useTemplateRef, watch } from 'vue';
import { BaseButton, BaseFileButton, BaseIcon, BaseIconButton } from '#renderer/shared/ui/index.ts';
import type { AgentChoice, CommandChoice, FoundFile } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import AgentPicker from './AgentPicker.vue';
import AttachmentList from './AttachmentList.vue';
import MessageField from './MessageField.vue';
import type { MessageFieldHandle, MessageFormHandle } from './handles.ts';

// Where the user writes to the agent. Enter sends, and Shift+Enter starts a new line. Escape stops the agent, as the Stop button.
const { uploads, isBlank, isWorking, isSending, isStopping, isStarting } = defineProps<{
  uploads: ReadonlyArray<{ readonly id: string; readonly name: string; readonly isImage: boolean; readonly content: string | null }>;
  isBlank: boolean;
  agents: readonly AgentChoice[];
  agentId: string;
  commands: readonly CommandChoice[];
  // Those of the project that match what the user types after an "@".
  files: readonly FoundFile[];
  isSearching: boolean;
  isWorking: boolean;
  isSending: boolean;
  isStopping: boolean;
  isStarting: boolean;
  // How many actions failed: the agent that the user chose is then not the one that reads the next message.
  failures: number;
}>();
const emit = defineEmits<{
  send: [];
  stop: [];
  restart: [];
  startNew: [];
  switchAgent: [agentId: string];
  search: [query: string | null];
  mention: [path: string];
  attach: [files: File[]];
  detach: [uploadId: string];
}>();
const message = defineModel<string>({ required: true });

// Longer than the time between two presses in a row.
const SECOND_PRESS_MS = 500;

const form = useTemplateRef<HTMLFormElement>('form');
const field = useTemplateRef<MessageFieldHandle>('field');
const attachments = computed(() => uploads.map(({ content, ...file }) => ({ ...file, isReading: content === null })));
let sendableAt = 0;

watch(message, () => {
  sendableAt = 0;
});

// The next Enter is not for the message: the user has just pressed it on a button.
function focus(): void {
  sendableAt = performance.now() + SECOND_PRESS_MS;
  field.value?.focus();
}

function send(): void {
  if (!isBlank) emit('send');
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
  focus,
  hasFocus: () => form.value?.contains(document.activeElement) ?? false,
} satisfies MessageFormHandle);
</script>

<template>
  <form ref="form" class="message-form" @submit.prevent="send">
    <AttachmentList :files="attachments" can-remove @remove="emit('detach', $event)" @emptied="focus" />
    <MessageField
      ref="field"
      v-model="message"
      :commands="commands"
      :files="files"
      :is-searching="isSearching"
      @search="emit('search', $event)"
      @mention="emit('mention', $event)"
      @attach="emit('attach', $event)"
      @keydown="onKeydown"
    />
    <div class="message-actions">
      <AgentPicker
        v-if="agents.length > 0"
        :agents="agents"
        :agent-id="agentId"
        :failures="failures"
        @choose="emit('switchAgent', $event)"
      />
      <BaseButton
        :label="text('conversations.message.projectFile')"
        :aria-label="text('conversations.message.projectFileLabel')"
        variant="quiet"
        @click="field?.startFile()"
      >
        <template #before><BaseIcon name="at" /></template>
      </BaseButton>
      <BaseFileButton :label="text('conversations.message.attach')" icon="paperclip" variant="quiet" @pick="emit('attach', $event)" />
      <div class="message-actions agent-actions">
        <BaseIconButton
          icon="new-conversation"
          :label="text('conversations.tab.new')"
          :is-busy="isStarting || isSending"
          @click="emit('startNew')"
        />
        <BaseIconButton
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
        <BaseButton :label="text('conversations.message.send')" variant="primary" type="submit" :is-busy="isSending || isBlank">
          <template #before><BaseIcon name="send" /></template>
        </BaseButton>
      </div>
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
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1-5);
}

// What is about the message on the left, and what is about the agent on the right, on the same line or the next one.
.agent-actions {
  margin-left: auto;
}
</style>
