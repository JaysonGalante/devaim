<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import type { TitleHandle, TitleLevel } from './layouts.ts';
import { AppText } from '../../i18n/index.ts';

// The header of a part of a section, such as the memory open in Settings → Memories, or of a card: its title, a
// third-level heading with a count next to it, and the actions of its slot on its right. The title slot holds a title
// with more than words, such as a pill. titleId lets a list or a region be named by the title. titleLevel makes the title
// a heading of another level, in the same look. A class, such as mono for a file name, goes on the header, whose title
// takes its font. isTitleFocusable lets a screen give the focus to the title, through focusTitle() of its template ref,
// such as once the card it heads was drawn again.
const {
  title,
  titleId,
  titleLevel = 3,
  count,
  isTitleFocusable,
} = defineProps<{
  title?: Text | string;
  titleId?: string;
  titleLevel?: TitleLevel;
  count?: Text | string | number;
  isTitleFocusable?: boolean;
}>();
defineSlots<{ default?(): unknown; title?(): unknown }>();

const heading = useTemplateRef<HTMLHeadingElement>('heading');

defineExpose({
  focusTitle: () => {
    if (isTitleFocusable) heading.value?.focus();
  },
} satisfies TitleHandle);
</script>

<template>
  <div class="card-header">
    <component :is="`h${titleLevel}`" :id="titleId" ref="heading" class="card-title" :tabindex="isTitleFocusable ? -1 : undefined">
      <slot name="title"><AppText v-if="title !== undefined" :text="title" /></slot>
      <span v-if="count !== undefined" class="card-count"><AppText :text="typeof count === 'number' ? String(count) : count" /></span>
    </component>
    <slot />
  </div>
</template>
