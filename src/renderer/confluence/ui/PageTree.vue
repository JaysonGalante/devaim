<script setup lang="ts">
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import type { ConfluenceTree, PageNode } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import PageTreeItem from './PageTreeItem.vue';

// The list of the pages copied from Confluence, each over its subpages.
const { tree, currentPageId } = defineProps<{
  // Null before the first copy, undefined until read.
  tree: ConfluenceTree | null | undefined;
  currentPageId: string | null;
}>();
const emit = defineEmits<{ choose: [page: PageNode] }>();

const render = useText();
</script>

<template>
  <nav class="page-tree" :aria-label="render(text('dri.confluencePages.title'))">
    <p v-if="tree === null" class="muted"><AppText :text="text('dri.confluencePages.noPageYet')" /></p>
    <ul v-else-if="tree" class="page-tree-list">
      <PageTreeItem :page="tree.root" :current-page-id="currentPageId" @choose="emit('choose', $event)" />
    </ul>
  </nav>
</template>
