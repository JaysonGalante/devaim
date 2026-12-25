<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// A pill that is a button, such as a model suggested under the field of Settings → Local models, which fills the field
// with its name. Its label shows in the font of code.
const { label } = defineProps<{ label: Text | string }>();
const emit = defineEmits<{ click: [event: MouseEvent] }>();
</script>

<template>
  <button class="pill pill-button" type="button" @click="emit('click', $event)"><AppText :text="label" /></button>
</template>
