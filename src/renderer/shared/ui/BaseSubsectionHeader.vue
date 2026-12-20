<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../i18n/index.ts';

// The header of a part of a section, such as the memory open in Settings → Memories, or of a card: its title, a
// third-level heading with a count next to it, and the actions of its slot on its right. The title slot holds a title
// with more than words, such as a pill. titleId lets a list or a region be named by the title. A class, such as mono
// for a file name, goes on the header, whose title takes its font.
const { title, titleId, count } = defineProps<{ title?: Text | string; titleId?: string; count?: Text | string | number }>();
defineSlots<{ default?(): unknown; title?(): unknown }>();
</script>

<template>
  <div class="card-header">
    <h3 :id="titleId" class="card-title">
      <slot name="title"><AppText v-if="title !== undefined" :text="title" /></slot>
      <span v-if="count !== undefined" class="card-count"><AppText :text="typeof count === 'number' ? String(count) : count" /></span>
    </h3>
    <slot />
  </div>
</template>
