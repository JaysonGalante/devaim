<script setup lang="ts">
import { computed, useId, useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import type { TitleHandle } from './layouts.ts';
import BaseSubsectionHeader from './BaseSubsectionHeader.vue';

// A card that is an item on its own, an article, such as a repository in Settings → Repositories or the form that edits
// it. Its title makes its header, with a title that holds more than words, such as a pill, in the title slot. The
// actions slot holds what follows the title in the header, one by one, such as the company of a model provider and
// its switch. The buttons slot groups the buttons on the right of the header. isNamedByTitle names the article by its
// title, so that a list of cards reads as a list of names. isTitleFocusable lets a screen give the focus to the title,
// through focusTitle() of its template ref, such as once the Claude plan is connected.
const { title, isNamedByTitle, isTitleFocusable } = defineProps<{
  title?: Text | string;
  isNamedByTitle?: boolean;
  isTitleFocusable?: boolean;
}>();
const slots = defineSlots<{ default?(): unknown; title?(): unknown; actions?(): unknown; buttons?(): unknown }>();

const titleId = useId();
const hasTitle = computed(() => (title !== undefined && title !== '') || slots.title !== undefined);
const namedBy = computed(() => (isNamedByTitle && hasTitle.value ? titleId : undefined));
const header = useTemplateRef<TitleHandle>('header');

defineExpose({
  focusTitle: () => {
    header.value?.focusTitle();
  },
} satisfies TitleHandle);
</script>

<template>
  <article class="card" :aria-labelledby="namedBy">
    <BaseSubsectionHeader v-if="hasTitle" ref="header" :title="title" :title-id="namedBy" :is-title-focusable="isTitleFocusable">
      <template v-if="slots.title" #title><slot name="title" /></template>
      <slot name="actions" />
      <div v-if="slots.buttons" class="toolbar-actions"><slot name="buttons" /></div>
    </BaseSubsectionHeader>
    <slot />
  </article>
</template>
