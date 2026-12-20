<script setup lang="ts">
import { computed } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import BaseSubsectionHeader from './BaseSubsectionHeader.vue';
import { useText } from '../i18n/index.ts';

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
    <BaseSubsectionHeader v-if="hasTitle" :title="title" :title-id="titleId" :count="count">
      <template v-if="slots.title" #title><slot name="title" /></template>
      <slot name="actions" />
    </BaseSubsectionHeader>
    <slot />
  </section>
</template>
