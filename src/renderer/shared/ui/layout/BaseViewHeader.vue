<script setup lang="ts">
import { useTemplateRef } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';
import type { TitleHandle } from './layouts.ts';

// The header of a view: its title, the main heading of the window, a description, and the actions of the view. The before
// slot draws a mark before the title, such as the type of a project, and the details slot a line of facts and links under
// it. titleId lets the view be named by its title. isTitleFocusable lets a screen give the focus to the title, through
// focusTitle() of its template ref, such as once a message that held it is closed. The window is dragged by the header, but
// not by its controls.
const { title, titleId, description, isTitleFocusable } = defineProps<{
  title: Text | string;
  titleId?: string;
  description?: Text | string;
  isTitleFocusable?: boolean;
}>();
defineSlots<{ before?(): unknown; details?(): unknown; actions?(): unknown }>();

const heading = useTemplateRef<HTMLHeadingElement>('heading');

defineExpose({
  focusTitle: () => {
    if (isTitleFocusable) heading.value?.focus();
  },
} satisfies TitleHandle);
</script>

<template>
  <header class="workspace-header">
    <div class="workspace-heading">
      <div class="workspace-title-row">
        <slot name="before" />
        <h1 :id="titleId" ref="heading" class="workspace-title" :tabindex="isTitleFocusable ? -1 : undefined"><AppText :text="title" /></h1>
      </div>
      <p v-if="description !== undefined && description !== ''" class="muted"><AppText :text="description" /></p>
      <div v-if="$slots.details" class="workspace-meta"><slot name="details" /></div>
    </div>
    <div class="workspace-actions"><slot name="actions" /></div>
  </header>
</template>
