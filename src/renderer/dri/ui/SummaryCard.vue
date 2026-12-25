<script setup lang="ts">
import { AppText, useRelativeTime } from '#renderer/shared/i18n/index.ts';
import { BaseCard } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';

// What the feature does and for whom, and when the agent last wrote its status.
const { summary, updatedAt } = defineProps<{ summary: string; updatedAt: string | null }>();

const updated = useRelativeTime(() => updatedAt);
</script>

<template>
  <BaseCard :title="text('dri.dashboard.featureSummary')" :title-level="2">
    <p v-if="summary">{{ summary }}</p>
    <p v-else class="muted"><AppText :text="text('dri.dashboard.noSummaryYet')" /></p>
    <p v-if="updated" class="muted"><AppText :text="text('dri.dashboard.updated', { time: updated })" /></p>
  </BaseCard>
</template>
