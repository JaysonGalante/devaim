<script setup lang="ts">
import { computed } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseDisclosure } from '#renderer/shared/ui/index.ts';
import type { UserMessage } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeRequestKind } from '../domain/devaim-requests.ts';
import { showConversationMedia } from '../domain/shown-media.ts';
import AttachmentList from './AttachmentList.vue';
import MediaList from './MediaList.vue';

// A message of the user, on the side of the window that is theirs. One that devaim wrote for them is a line, which unfolds to its text.
const { projectId, message } = defineProps<{ projectId: string; message: UserMessage }>();

const render = useText();
const files = computed(() =>
  message.attachments.flatMap((file, index) =>
    file.kind === 'file' ? [{ id: `file-${String(index)}`, name: file.name, isImage: false }] : [],
  ),
);
const media = computed(() => message.attachments.flatMap((file) => (file.kind === 'file' ? [] : [showConversationMedia(projectId, file)])));
</script>

<template>
  <article class="user-message" :aria-label="render(text('conversations.tab.you'))">
    <BaseDisclosure v-if="message.request">
      <template #summary>
        <span class="muted"><AppText :text="text('conversations.request.sent')" /></span>
        <strong><AppText :text="describeRequestKind(message.request)" /></strong>
        <span v-if="message.request.subject !== null" class="request-subject">· {{ message.request.subject }}</span>
      </template>
      <p class="user-text">{{ message.text }}</p>
    </BaseDisclosure>
    <p v-else-if="message.text" class="user-text">{{ message.text }}</p>
    <MediaList class="user-files" :media="media" />
    <AttachmentList class="user-files" :files="files" />
    <slot />
  </article>
</template>

<style scoped lang="scss">
.user-message {
  align-self: flex-end;
  max-width: 85%;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: var(--bg-elevated);
}

.request-subject {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-files {
  margin-top: var(--space-2);
}

.user-text {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
