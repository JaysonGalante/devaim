<script setup lang="ts">
import { computed } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../i18n/index.ts';

// A box of related content. Its title, a count next to it and its actions make its header; the title slot holds a
// title with more than words, such as a pill. label names a card that has no title. titleId lets a list or a region
// of the card be named by the title.
const { title, titleId, count, label } = defineProps<{
  title?: Text | string;
  titleId?: string;
  count?: Text | string | number;
  label?: Text | string;
}>();
const slots = defineSlots<{ default?(): unknown; title?(): unknown; actions?(): unknown }>();

const render = useText();
const hasTitle = computed(() => (title !== undefined && title !== '') || slots.title !== undefined);
</script>

<template>
  <section class="card" :aria-label="label === undefined ? undefined : render(label)">
    <div v-if="hasTitle" class="card-header">
      <h3 :id="titleId" class="card-title">
        <slot name="title"><AppText v-if="title !== undefined" :text="title" /></slot>
        <span v-if="count !== undefined" class="card-count"><AppText :text="typeof count === 'number' ? String(count) : count" /></span>
      </h3>
      <slot name="actions" />
    </div>
    <slot />
  </section>
</template>
