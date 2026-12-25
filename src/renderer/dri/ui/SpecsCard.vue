<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { text } from '#shared/i18n/text.ts';
import { describeSpec } from '../domain/check-items.ts';
import type { Spec } from '../domain/dri-status.ts';
import CheckList from './CheckList.vue';
import ScrollingCard from './ScrollingCard.vue';

// The specs of the feature, and how many of them are filled.
const { specs } = defineProps<{ specs: readonly Spec[] }>();

const count = computed(() => {
  const filled = specs.filter(({ status }) => status === 'filled').length;
  return specs.length === 0 ? undefined : text('dri.dashboard.filledCount', { filled, total: specs.length });
});
</script>

<template>
  <ScrollingCard :title="text('dri.dashboard.specs')" :count="count">
    <p v-if="specs.length === 0" class="muted"><AppText :text="text('dri.dashboard.noSpecYet')" /></p>
    <CheckList v-else :items="specs.map(describeSpec)" />
  </ScrollingCard>
</template>
