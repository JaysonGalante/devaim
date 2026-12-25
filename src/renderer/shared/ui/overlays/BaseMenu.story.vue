<script setup lang="ts">
import { logEvent } from 'histoire/client';
import { markRaw } from 'vue';
import { text } from '#shared/i18n/text.ts';
import BaseMenu from './BaseMenu.vue';
import type { MenuItem } from './overlays.ts';

const ITEMS = markRaw<MenuItem<'edit' | 'refresh' | 'delete'>[]>([
  { id: 'edit', label: text('common.edit') },
  { id: 'refresh', label: text('common.refresh') },
  { id: 'delete', label: text('common.delete'), isDanger: true },
]);
</script>

<template>
  <Story title="Overlays/BaseMenu">
    <Variant title="The actions of a row">
      <BaseMenu label="Actions of devaim" :items="ITEMS" @select="logEvent('select', $event)" />
    </Variant>
  </Story>
</template>
