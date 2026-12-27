<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseDisclosure, BasePill } from '#renderer/shared/ui/index.ts';
import type { ToolCall } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeToolCalls } from '../domain/tool-calls.ts';
import ToolCallLine from './ToolCallLine.vue';

// The calls of tools in a row, on one line that unfolds to each of them. One alone is its own line.
const { calls, isWorking } = defineProps<{ calls: readonly ToolCall[]; isWorking: boolean }>();

const failedCount = computed(() => calls.filter(({ status }) => status === 'failed').length);
</script>

<template>
  <ToolCallLine v-if="calls.length === 1 && calls[0]" :call="calls[0]" :is-working="isWorking" />
  <BaseDisclosure v-else>
    <template #summary>
      <AppText :text="describeToolCalls(calls)" />
      <BasePill v-if="failedCount > 0" :label="text('conversations.tool.failed')" tone="danger" />
    </template>
    <ToolCallLine v-for="call in calls" :key="call.id" :call="call" :is-working="isWorking" />
  </BaseDisclosure>
</template>
