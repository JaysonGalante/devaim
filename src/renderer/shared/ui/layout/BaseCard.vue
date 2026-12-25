<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import type { TitleHandle, TitleLevel } from './layouts.ts';
import BaseSubsectionHeader from './BaseSubsectionHeader.vue';
import { useText } from '../../i18n/index.ts';

// A box of related content. Its title, a count next to it and its actions make its header; the title slot holds a
// title with more than words, such as a pill. label names a card that has no title. titleId lets a list or a region
// of the card be named by the title. titleLevel sets the level of its heading. isTitleFocusable lets a screen give the
// focus to it, with focusTitle() of its template ref, such as when what had the focus in the card goes.
const { title, titleId, titleLevel, count, isTitleFocusable, label } = defineProps<{
  title?: Text | string;
  titleId?: string;
  titleLevel?: TitleLevel;
  count?: Text | string | number;
  isTitleFocusable?: boolean;
  label?: Text | string;
}>();
const slots = defineSlots<{ default?(): unknown; title?(): unknown; actions?(): unknown }>();

const render = useText();
const hasTitle = computed(() => (title !== undefined && title !== '') || slots.title !== undefined);
const header = useTemplateRef<TitleHandle>('header');

defineExpose({
  focusTitle: () => {
    header.value?.focusTitle();
  },
} satisfies TitleHandle);
</script>

<template>
  <section class="card" :aria-label="label === undefined ? undefined : render(label)">
    <BaseSubsectionHeader
      v-if="hasTitle"
      ref="header"
      :title="title"
      :title-id="titleId"
      :title-level="titleLevel"
      :count="count"
      :is-title-focusable="isTitleFocusable"
    >
      <template v-if="slots.title" #title><slot name="title" /></template>
      <slot name="actions" />
    </BaseSubsectionHeader>
    <slot />
  </section>
</template>
