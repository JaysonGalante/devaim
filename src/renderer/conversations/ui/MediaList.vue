<script setup lang="ts">
import { useText } from '#renderer/shared/i18n/index.ts';
import { text } from '#shared/i18n/text.ts';
import type { ShownMedia } from '../domain/shown-media.ts';
import MediaItem from './MediaItem.vue';

// The pictures, the videos and the sounds that go together, such as those of a message.
const { media } = defineProps<{ media: readonly ShownMedia[] }>();

const render = useText();
</script>

<template>
  <ul v-if="media.length > 0" class="media-list" :aria-label="render(text('conversations.media.list'))">
    <li v-for="item in media" :key="item.id" class="media-list-item"><MediaItem :media="item" /></li>
  </ul>
</template>

<style scoped lang="scss">
.media-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.media-list-item {
  min-width: 0;
  max-width: 100%;
}
</style>
