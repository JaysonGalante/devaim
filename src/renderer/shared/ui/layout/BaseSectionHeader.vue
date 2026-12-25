<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// The header of a section of a sectioned view, such as Settings → History and its Refresh button: the title of the
// section, its second-level heading, and the actions of its slot on its right, if it has any.
const { title } = defineProps<{ title: Text | string }>();
defineSlots<{ default?(): unknown }>();
</script>

<template>
  <div class="card-header">
    <h2 class="settings-section-title"><AppText :text="title" /></h2>
    <slot />
  </div>
</template>
