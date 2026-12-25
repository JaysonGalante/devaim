<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// The header of a view: its title, the main heading of the window, a description, and the actions of the view.
// titleId lets the view be named by its title. The window is dragged by the header, but not by its controls.
const { title, titleId, description } = defineProps<{ title: Text | string; titleId?: string; description?: Text | string }>();
defineSlots<{ actions?(): unknown }>();
</script>

<template>
  <header class="workspace-header">
    <div class="workspace-heading">
      <h1 :id="titleId" class="workspace-title"><AppText :text="title" /></h1>
      <p v-if="description !== undefined && description !== ''" class="muted"><AppText :text="description" /></p>
    </div>
    <div class="workspace-actions"><slot name="actions" /></div>
  </header>
</template>
