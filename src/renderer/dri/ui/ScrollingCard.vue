<script setup lang="ts">
import { useId } from 'vue';
import { BaseCard } from '#renderer/shared/ui/index.ts';
import type { Text } from '#shared/i18n/text.ts';

// A card whose content scrolls on its own once it is long, with the mouse or the keyboard.
const { title, count } = defineProps<{ title: Text; count?: Text | number }>();
defineSlots<{ default(): unknown }>();

const titleId = useId();
</script>

<template>
  <BaseCard :title="title" :title-id="titleId" :title-level="2" :count="count">
    <div class="card-scroll" role="region" tabindex="0" :aria-labelledby="titleId"><slot /></div>
  </BaseCard>
</template>
