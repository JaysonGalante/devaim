<script setup lang="ts">
import { computed } from 'vue';
import { BasePill, type Tone } from '#renderer/shared/ui/index.ts';
import type { PageLocalState, PageNode } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// A page of the list, with what became of its copy, over its subpages.
const { page, currentPageId } = defineProps<{ page: PageNode; currentPageId: string | null }>();
const emit = defineEmits<{ choose: [page: PageNode] }>();

const STATE_PILLS: Record<PageLocalState, { label: Text; tone: Tone } | null> = {
  synced: null,
  changed: { label: text('dri.confluencePages.changed'), tone: 'accent' },
  conflict: { label: text('dri.confluencePages.conflict'), tone: 'warning' },
  left: { label: text('dri.confluencePages.left'), tone: 'warning' },
};
const pill = computed(() => STATE_PILLS[page.localState ?? 'synced']);
const isCurrent = computed(() => page.id === currentPageId);
</script>

<template>
  <li>
    <button
      :class="['page-link', { 'is-selected': isCurrent }]"
      type="button"
      :aria-current="isCurrent ? 'page' : undefined"
      @click="emit('choose', page)"
    >
      <span class="page-link-title">{{ page.title }}</span>
      <BasePill v-if="pill" :label="pill.label" :tone="pill.tone" />
    </button>
    <ul v-if="page.children.length > 0">
      <PageTreeItem
        v-for="child in page.children"
        :key="child.id"
        :page="child"
        :current-page-id="currentPageId"
        @choose="emit('choose', $event)"
      />
    </ul>
  </li>
</template>
