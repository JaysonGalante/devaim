<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue';
import { interceptLinkClick, renderMarkdownFragment } from './markdown-render.ts';

// Markdown, read only: GitHub-flavoured, sanitised by DOMPurify, each table in a box that scrolls sideways. Its
// headings go down by headingOffset levels, to sit under the heading of the screen. resolveImageUrl gives the address
// to load each image from, and null drops it; it is read when the Markdown is drawn, so an inline function, new at each
// render of the screen, does not draw it again. It never follows a link: it reports the address of a web link with
// openLink, for the screen to open it in the browser. The sanitised nodes go in as they are, not through v-html, so
// the browser never parses the HTML again.
const {
  markdown,
  headingOffset = 0,
  resolveImageUrl,
} = defineProps<{
  markdown: string;
  headingOffset?: number;
  resolveImageUrl?: (source: string) => string | null;
}>();
const emit = defineEmits<{ openLink: [url: string] }>();

const article = useTemplateRef<HTMLElement>('article');

onMounted(draw);
watch([() => markdown, () => headingOffset], draw, { flush: 'post' });

function draw(): void {
  article.value?.replaceChildren(renderMarkdownFragment(markdown, { headingOffset, resolveImageUrl }));
}

function followLink(event: MouseEvent): void {
  const url = interceptLinkClick(event);
  if (url) emit('openLink', url);
}
</script>

<template>
  <article ref="article" class="markdown-body" @click="followLink" />
</template>
