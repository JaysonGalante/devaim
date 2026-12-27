<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseDisclosure, BasePill } from '#renderer/shared/ui/index.ts';
import type { ToolCall } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { describeToolCalls, describeToolTarget } from '../domain/tool-calls.ts';

// One call of a tool: what it did and on what, over what the agent asked and what the tool gave.
const { call, isWorking } = defineProps<{ call: ToolCall; isWorking: boolean }>();

const target = computed(() => describeToolTarget(call));
// After a crash of the agent, a call keeps its last status.
const isRunning = computed(() => isWorking && (call.status === 'running' || call.status === 'being-written'));
</script>

<template>
  <BaseDisclosure>
    <template #summary>
      <span class="tool-name"><AppText :text="describeToolCalls([call])" /></span>
      <code v-if="target" class="tool-target mono">{{ target }}</code>
      <BasePill v-if="isRunning" :label="text('conversations.tool.running')" />
      <BasePill v-if="call.status === 'failed'" :label="text('conversations.tool.failed')" tone="danger" />
    </template>
    <p class="muted"><AppText :text="text('conversations.tool.input')" /></p>
    <pre class="tool-text mono">{{ JSON.stringify(call.input, null, 2) }}</pre>
    <p class="muted">
      <AppText :text="call.output === '' ? text('conversations.tool.nothingGiven') : text('conversations.tool.output')" />
    </p>
    <pre v-if="call.output !== ''" class="tool-text mono">{{ call.output }}</pre>
  </BaseDisclosure>
</template>

<style scoped lang="scss">
.tool-name {
  flex: none;
}

.tool-target {
  overflow: hidden;
  color: var(--text-muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tool-text {
  max-height: 40vh;
  margin: var(--space-1) 0 var(--space-2);
  padding: var(--space-2) var(--space-2-5);
  overflow: auto;
  border-radius: var(--radius-md);
  background: var(--bg-code);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
