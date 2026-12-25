<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// An action that reads as a link, inside a sentence or a row of facts. With an href, it is a link: the main process
// keeps the window in place and opens a web address in the browser. Without, it is a button that reports its click.
const { label, href } = defineProps<{ label: Text | string; href?: string }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();
</script>

<template>
  <a v-if="href !== undefined" class="link-button" :href="href" @click="emit('click', $event)">
    <AppText :text="label" />
  </a>
  <button v-else class="link-button" type="button" @click="emit('click', $event)">
    <AppText :text="label" />
  </button>
</template>
