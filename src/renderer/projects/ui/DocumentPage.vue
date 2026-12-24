<script setup lang="ts">
import { useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { type MarkdownPlaceHandle, MarkdownView } from '#renderer/shared/widgets/index.ts';
import type { Text } from '#shared/i18n/text.ts';

// The page of a document that the user reads. While there is no document, the page says what it will hold.
const { markdown, emptyText, readAt, resolveImageUrl } = defineProps<{
  // Null when there is no document, undefined until it is read.
  markdown: string | null | undefined;
  emptyText: Text;
  readAt: number;
  resolveImageUrl: (source: string) => string | null;
}>();
const emit = defineEmits<{ openLink: [url: string] }>();

const document = useTemplateRef<MarkdownPlaceHandle>('document');

defineExpose({
  readPlace: () => document.value?.readPlace() ?? null,
  showPlace: (place) => document.value?.showPlace(place),
} satisfies MarkdownPlaceHandle);
</script>

<template>
  <div class="doc-scroll">
    <div class="doc-page">
      <p v-if="markdown === null" class="doc-empty muted"><AppText :text="emptyText" /></p>
      <MarkdownView
        v-else-if="markdown !== undefined"
        ref="document"
        :markdown="markdown"
        :resolve-image-url="resolveImageUrl"
        :image-version="readAt"
        @open-link="emit('openLink', $event)"
      />
    </div>
  </div>
</template>
