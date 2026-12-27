<script setup lang="ts">
import { computed } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseDisclosure, BaseWarningText } from '#renderer/shared/ui/index.ts';
import { MarkdownView } from '#renderer/shared/widgets/index.ts';
import type { AgentThought } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import type { AgentTurn } from '../domain/timeline.ts';
import AgentMark from './AgentMark.vue';
import ToolCalls from './ToolCalls.vue';

// What the agent said and did in a row, signed with the mark and with what answered.
const { turn, isWorking } = defineProps<{ turn: AgentTurn; isWorking: boolean }>();
const emit = defineEmits<{ openLink: [url: string] }>();

const SECOND_MS = 1000;
const signature = computed(() => [turn.agentName, turn.model.slice(turn.model.indexOf('/') + 1), turn.variant].filter(Boolean).join(' · '));

function describeThought({ startedAt, endedAt }: AgentThought): Text {
  if (endedAt === null) return isWorking ? text('conversations.tab.thinking') : text('conversations.tab.thought');
  const seconds = Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / SECOND_MS));
  return text('conversations.tab.thoughtFor', { seconds });
}
</script>

<template>
  <article class="agent-turn" :aria-label="signature">
    <header class="turn-header">
      <AgentMark />
      <strong><AppText :text="text('common.agent')" /></strong>
      <span class="muted">{{ signature }}</span>
    </header>
    <template v-for="block in turn.blocks" :key="block.id">
      <MarkdownView
        v-if="block.kind === 'text'"
        :markdown="block.text"
        :heading-offset="2"
        are-images-links
        @open-link="emit('openLink', $event)"
      />
      <BaseDisclosure v-else-if="block.kind === 'thought'">
        <template #summary><AppText :text="describeThought(block)" /></template>
        <p class="thought-text muted">{{ block.text }}</p>
      </BaseDisclosure>
      <ToolCalls v-else-if="block.kind === 'tool-calls'" :calls="block.calls" :is-working="isWorking" />
      <BaseWarningText v-else :message="text('conversations.tab.brokenAnswer', { reason: block.reason })" />
    </template>
  </article>
</template>

<style scoped lang="scss">
.agent-turn {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

// The gap of the turn takes the place of the space that Markdown leaves under its last block.
.agent-turn > :deep(.markdown-body > :last-child) {
  margin-bottom: 0;
}

.turn-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.thought-text {
  margin: 0;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
