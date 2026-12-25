<script setup lang="ts">
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import type { CheckItem } from '../domain/check-items.ts';

// The specs, or the questions, each after a mark that says its state.
const { items } = defineProps<{ items: readonly CheckItem[] }>();

const render = useText();
</script>

<template>
  <ul class="check-list">
    <li v-for="{ key, mark, title, detail } in items" :key="key" class="check-item">
      <span
        :class="['check-marker', `tone-${mark.tone}`]"
        v-bind="mark.meaning ? { role: 'img', 'aria-label': render(mark.meaning), title: render(mark.meaning) } : { 'aria-hidden': true }"
        >{{ mark.symbol }}</span
      >
      <span class="check-text">
        <span><AppText :text="title" /></span>
        <span v-if="detail" class="muted"><AppText :text="detail" /></span>
      </span>
    </li>
  </ul>
</template>
