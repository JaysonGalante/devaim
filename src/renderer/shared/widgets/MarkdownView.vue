<script setup lang="ts">
import { onMounted, useTemplateRef, watch } from 'vue';
import type { MarkdownPlaceHandle } from './handles.ts';
import { readMarkdownPlace, showMarkdownPlace } from './markdown-place.ts';
import { interceptLinkClick, renderMarkdownFragment, replaceChangedNodes } from './markdown-render.ts';

// Markdown, read only: GitHub-flavoured, sanitised by DOMPurify, each table in a box that scrolls sideways. Its
// headings go down by headingOffset levels, to sit under the heading of the screen. resolveImageUrl gives the address
// to load each image from, and null drops it; it is read when the Markdown is drawn, so an inline function, new at each
// render of the screen, does not draw it again. A new imageVersion loads the local images again, as a file can hold
// another image under the same name. areImagesLinks gives a link in place of each image, for what an agent writes: it loads
// nothing by itself. It never follows a link: it reports the address of a web link with openLink, for the
// screen to open it in the browser. The sanitised nodes go in as they are, not through v-html, so the browser never
// parses the HTML again. When the Markdown changes, the blocks that stay the same stay in the page, with the focus and the
// selection they hold.
const {
  markdown,
  headingOffset = 0,
  resolveImageUrl,
  imageVersion,
  areImagesLinks,
} = defineProps<{
  markdown: string;
  headingOffset?: number;
  resolveImageUrl?: (source: string) => string | null;
  imageVersion?: number;
  areImagesLinks?: boolean;
}>();
const emit = defineEmits<{ openLink: [url: string] }>();

const article = useTemplateRef<HTMLElement>('article');

onMounted(draw);
watch([() => markdown, () => headingOffset, () => imageVersion], draw, { flush: 'post' });

function draw(): void {
  if (article.value)
    replaceChangedNodes(article.value, renderMarkdownFragment(markdown, { headingOffset, resolveImageUrl, imageVersion, areImagesLinks }));
}

function followLink(event: MouseEvent): void {
  const url = interceptLinkClick(event);
  if (url) emit('openLink', url);
}

const listBlocks = () => [...(article.value?.children ?? [])];

defineExpose({
  readPlace: () => readMarkdownPlace(listBlocks()),
  showPlace: (place) => {
    showMarkdownPlace(listBlocks(), place);
  },
} satisfies MarkdownPlaceHandle);
</script>

<template>
  <article ref="article" class="markdown-body" @click="followLink" />
</template>
