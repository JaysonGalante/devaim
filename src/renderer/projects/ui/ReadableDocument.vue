<script setup lang="ts">
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseErrorMessage, BaseToolbar } from '#renderer/shared/ui/index.ts';
import { MarkdownView } from '#renderer/shared/widgets/index.ts';
import type { Text } from '#shared/i18n/text.ts';

// A document of a project that the user reads, such as its issue, on a page under a bar with its actions. Why something
// failed shows above the page, which keeps the document. While there is none, the page says what it will hold.
const { title, markdown, emptyText, error, failures, readAt, resolveImageUrl } = defineProps<{
  title: Text;
  // Null when there is no document, undefined until it is read.
  markdown: string | null | undefined;
  emptyText: Text;
  error: unknown;
  failures: number;
  readAt: number;
  resolveImageUrl: (source: string) => string | null;
}>();
const emit = defineEmits<{ openLink: [url: string] }>();
defineSlots<{ actions?(): unknown }>();
</script>

<template>
  <div class="doc-panel">
    <BaseToolbar :title="title"><slot name="actions" /></BaseToolbar>
    <BaseErrorMessage :key="failures" :error="error" />
    <div class="doc-scroll">
      <div class="doc-page">
        <p v-if="markdown === null" class="doc-empty muted"><AppText :text="emptyText" /></p>
        <MarkdownView
          v-else-if="markdown !== undefined"
          :markdown="markdown"
          :resolve-image-url="resolveImageUrl"
          :image-version="readAt"
          @open-link="emit('openLink', $event)"
        />
      </div>
    </div>
  </div>
</template>
