<script setup lang="ts">
import { computed, useId } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import BaseSubsectionHeader from './BaseSubsectionHeader.vue';

// A card that is an item on its own, an article, such as a repository in Settings → Repositories or the form that edits
// it. Its title makes its header, with a title that holds more than words, such as a pill, in the title slot. The
// buttons slot groups the buttons on the right of the header. isNamedByTitle names the article by its title, so that a
// list of cards reads as a list of names.
const { title, isNamedByTitle } = defineProps<{ title?: Text | string; isNamedByTitle?: boolean }>();
const slots = defineSlots<{ default?(): unknown; title?(): unknown; buttons?(): unknown }>();

const titleId = useId();
const hasTitle = computed(() => (title !== undefined && title !== '') || slots.title !== undefined);
const namedBy = computed(() => (isNamedByTitle && hasTitle.value ? titleId : undefined));
</script>

<template>
  <article class="card" :aria-labelledby="namedBy">
    <BaseSubsectionHeader v-if="hasTitle" :title="title" :title-id="namedBy">
      <template v-if="slots.title" #title><slot name="title" /></template>
      <div v-if="slots.buttons" class="toolbar-actions"><slot name="buttons" /></div>
    </BaseSubsectionHeader>
    <slot />
  </article>
</template>
