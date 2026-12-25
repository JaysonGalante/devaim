<script setup lang="ts">
import type { Text } from '#shared/i18n/text.ts';
import { AppText } from '../../i18n/index.ts';

// The bar on top of a panel: its title, such as a file name, and the actions of the panel. titleId lets the panel be
// named by its title.
const { title, titleId } = defineProps<{ title: Text | string; titleId?: string }>();
defineSlots<{ default?(): unknown }>();
</script>

<template>
  <div class="panel-toolbar">
    <span :id="titleId" class="panel-toolbar-title"><AppText :text="title" /></span>
    <div class="toolbar-actions"><slot /></div>
  </div>
</template>
