<script setup lang="ts">
import { computed } from 'vue';
import type { Text } from '#shared/i18n/text.ts';
import { AppText, useText } from '../../i18n/index.ts';

// An action that reads as a link, inside a sentence or a row of facts. With an href, it is a link: the main process
// keeps the window in place and opens a web address in the browser. Without, it is a button that reports its click.
// ariaLabel is a longer name, when the label alone is ambiguous in a list. As for BaseButton, it holds the label.
const { label, href, ariaLabel } = defineProps<{ label: Text | string; href?: string; ariaLabel?: Text | string }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const render = useText();
const name = computed(() => (ariaLabel === undefined ? undefined : render(ariaLabel)));
</script>

<template>
  <a v-if="href !== undefined" class="link-button" :href="href" :aria-label="name" @click="emit('click', $event)">
    <AppText :text="label" />
  </a>
  <button v-else class="link-button" type="button" :aria-label="name" @click="emit('click', $event)">
    <AppText :text="label" />
  </button>
</template>
