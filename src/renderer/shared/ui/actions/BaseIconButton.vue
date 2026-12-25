<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { useText } from '../../i18n/index.ts';
import BaseIcon from '../layout/BaseIcon.vue';
import type { IconName } from '../icons.ts';

// The label names the button for screen readers, and shows as its tooltip: the icon alone says nothing.
const { icon, label } = defineProps<{ icon: IconName; label: Text | string }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();

const render = useText();
</script>

<template>
  <button class="icon-button" type="button" :aria-label="render(label)" :title="render(label)" @click="emit('click', $event)">
    <BaseIcon :name="icon" />
  </button>
</template>
