<script setup lang="ts">
import { computed, useTemplateRef } from 'vue';
import { AppText } from '#renderer/shared/i18n/index.ts';
import { BaseDisclosure, BaseWarningText, useFocusFallback } from '#renderer/shared/ui/index.ts';
import { MarkdownView } from '#renderer/shared/widgets/index.ts';
import type { AgentThought, CodeViewerTheme } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import type { ChangedFilePlace, ProjectFolders } from '../domain/edited-files.ts';
import { type ShownMedia, showConversationMedia } from '../domain/shown-media.ts';
import type { AgentTurn, ToolCallGroup } from '../domain/timeline.ts';
import AgentMark from './AgentMark.vue';
import EditedFileView from './EditedFileView.vue';
import MediaList from './MediaList.vue';
import SubAgentLine from './SubAgentLine.vue';
import ToolCalls from './ToolCalls.vue';

// What the agent said and did in a row, signed with the mark and with what answered.
const {
  project,
  turn,
  author = text('common.agent'),
  isWorking,
  workingSubAgentIds,
  codeTheme,
} = defineProps<{
  project: ProjectFolders & { id: string };
  turn: AgentTurn;
  // Who the turn is from, when it is not the agent of the project.
  author?: Text;
  isWorking: boolean;
  workingSubAgentIds: readonly string[];
  codeTheme: CodeViewerTheme;
  // What the agent names in this turn.
  namedMedia: readonly ShownMedia[];
}>();
const emit = defineEmits<{ openLink: [url: string]; openInChanges: [file: ChangedFilePlace] }>();

const SECOND_MS = 1000;
const root = useTemplateRef<HTMLElement>('root');
// The line of a tool can have the keyboard as its card takes its place. The keyboard then goes on from the conversation.
useFocusFallback(root, () => root.value?.closest<HTMLElement>('[role="region"]'));
const signature = computed(() => [turn.agentName, turn.model.slice(turn.model.indexOf('/') + 1), turn.variant].filter(Boolean).join(' · '));

// What the tools gave shows without unfolding their calls.
function listMedia({ calls }: ToolCallGroup): ShownMedia[] {
  return calls.flatMap(({ media }) => media.map((one) => showConversationMedia(project.id, one)));
}

function describeThought({ startedAt, endedAt }: AgentThought): Text {
  if (endedAt === null) return isWorking ? text('conversations.tab.thinking') : text('conversations.tab.thought');
  const seconds = Math.max(1, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / SECOND_MS));
  return text('conversations.tab.thoughtFor', { seconds });
}
</script>

<template>
  <article ref="root" class="agent-turn" :aria-label="signature">
    <header class="turn-header">
      <AgentMark />
      <strong><AppText :text="author" /></strong>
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
      <template v-else-if="block.kind === 'tool-calls'">
        <ToolCalls :calls="block.calls" :is-working="isWorking" />
        <MediaList :media="listMedia(block)" />
      </template>
      <EditedFileView
        v-else-if="block.kind === 'edited-file'"
        :edit="block.edit"
        :project="project"
        :code-theme="codeTheme"
        @open-in-changes="emit('openInChanges', $event)"
      />
      <SubAgentLine
        v-else-if="block.kind === 'sub-agent'"
        :project="project"
        :call="block.call"
        :sub-agent-id="block.subAgentId"
        :working-sub-agent-ids="workingSubAgentIds"
        :code-theme="codeTheme"
        @open-link="emit('openLink', $event)"
        @open-in-changes="emit('openInChanges', $event)"
      />
      <BaseWarningText v-else :message="text('conversations.tab.brokenAnswer', { reason: block.reason })" />
    </template>
    <MediaList :media="namedMedia" />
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
