<script setup lang="ts">
import { computed } from 'vue';
import { useText } from '#renderer/shared/i18n/index.ts';
import type { UserMessage } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { showConversationMedia } from '../domain/shown-media.ts';
import AttachmentList from './AttachmentList.vue';
import MediaList from './MediaList.vue';

// A message of the user, on the side of the window that is theirs.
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
    <p v-if="message.text" class="user-text">{{ message.text }}</p>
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

.user-files {
  margin-top: var(--space-2);
}

.user-text {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
