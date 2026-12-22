<script setup lang="ts">
import { MarkdownView } from '#renderer/shared/widgets/index.ts';

// A page of the help, as a sheet of paper: its Markdown, whose first heading is its title. openLink reports a web link.
const { markdown, resolveImageUrl } = defineProps<{ markdown: string; resolveImageUrl: (source: string) => string }>();
const emit = defineEmits<{ openLink: [url: string] }>();
</script>

<template>
  <div class="help-page">
    <div class="doc-page">
      <MarkdownView :markdown="markdown" :resolve-image-url="resolveImageUrl" @open-link="(url) => emit('openLink', url)" />
    </div>
  </div>
</template>
