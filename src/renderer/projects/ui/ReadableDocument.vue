<script setup lang="ts">
import { BaseErrorMessage, BaseToolbar } from '#renderer/shared/ui/index.ts';
import type { Text } from '#shared/i18n/text.ts';
import DocumentPage from './DocumentPage.vue';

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
    <DocumentPage
      :markdown="markdown"
      :empty-text="emptyText"
      :read-at="readAt"
      :resolve-image-url="resolveImageUrl"
      @open-link="emit('openLink', $event)"
    />
  </div>
</template>
