<script setup lang="ts">
import { computed } from 'vue';
import { AppText, useRelativeTime, useText } from '#renderer/shared/i18n/index.ts';
import { BaseCard, BasePill } from '#renderer/shared/ui/index.ts';
import { text } from '#shared/i18n/text.ts';
import { describeConfidence } from '../domain/investigation-labels.ts';
import type { InvestigationStatus } from '../domain/investigation-status.ts';

// How sure the agent is of the root cause, why, and since when.
const { status } = defineProps<{ status: InvestigationStatus | null }>();

const render = useText();
const updatedAt = useRelativeTime(() => status?.updatedAt ?? null);
const confidence = computed(() => status?.confidence ?? null);
const level = computed(() => describeConfidence(confidence.value ?? 0));
</script>

<template>
  <BaseCard :title="text('bug.dashboard.confidence')" :title-level="2">
    <p v-if="confidence === null" class="muted"><AppText :text="text('bug.dashboard.noConfidenceYet')" /></p>
    <template v-else>
      <div class="confidence-value">
        <span class="confidence-number">{{ confidence }}%</span>
        <BasePill v-bind="level" />
      </div>
      <div
        class="meter"
        role="meter"
        :aria-label="render(text('bug.dashboard.confidenceLabel'))"
        aria-valuemin="0"
        aria-valuemax="100"
        :aria-valuenow="confidence"
      >
        <div :class="['meter-fill', `tone-${level.tone}`]" :style="{ width: `${confidence}%` }" />
      </div>
      <p v-if="status?.confidenceReason">{{ status.confidenceReason }}</p>
      <p v-if="updatedAt" class="muted"><AppText :text="text('bug.dashboard.updated', { time: updatedAt })" /></p>
    </template>
  </BaseCard>
</template>
