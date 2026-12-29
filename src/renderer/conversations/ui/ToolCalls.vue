<script setup lang="ts">
import { computed, shallowRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseDisclosure, BasePill } from '#renderer/shared/ui/index.ts';
import type { ToolCall } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeToolCalls, isRunning } from '../domain/tool-calls.ts';
import ToolCallLine from './ToolCallLine.vue';

// The calls of tools in a row, on one line that unfolds to each of them. One alone is its own line. Once the user has reached it,
// it stays, with what they read and the keyboard in it: the next calls fold under it.
const { calls, isWorking } = defineProps<{ calls: readonly ToolCall[]; isWorking: boolean }>();

const isReached = shallowRef(false);
const failedCount = computed(() => calls.filter(({ status }) => status === 'failed').length);
</script>

<template>
  <div v-if="calls[0] && (calls.length === 1 || isReached)" @focusin="isReached = true">
    <ToolCallLine :call="calls[0]" :is-running="isRunning(calls[0], isWorking)" />
    <ToolCalls v-if="calls.length > 1" :calls="calls.slice(1)" :is-working="isWorking" />
  </div>
  <BaseDisclosure v-else>
    <template #summary>
      <AppText :text="describeToolCalls(calls)" />
      <BasePill v-if="failedCount > 0" :label="text('conversations.tool.failed')" tone="danger" />
    </template>
    <ToolCallLine v-for="call in calls" :key="call.id" :call="call" :is-running="isRunning(call, isWorking)" />
  </BaseDisclosure>
</template>
