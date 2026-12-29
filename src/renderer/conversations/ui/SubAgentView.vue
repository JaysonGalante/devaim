<script setup lang="ts">
import { computed, inject } from 'vue';
import { AppText, useText } from '#renderer/shared/i18n/index.ts';
import { BaseAsyncContent, BaseWarningText } from '#renderer/shared/ui/index.ts';
import type { CodeViewerTheme } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { useSubAgent } from '../application/use-sub-agent.ts';
import type { ChangedFilePlace, ProjectFolders } from '../domain/edited-files.ts';
import type { ShownMedia } from '../domain/shown-media.ts';
import AgentTurn from './AgentTurn.vue';
import { AGENT_RUN_COUNT, IS_CONVERSATION_SHOWN } from './conversation-state.ts';

// What a sub-agent was asked, did and answered, to read only. What it asks the user shows at the end of the conversation, with the
// requests of the agent.
const { project, subAgentId, workingSubAgentIds, codeTheme } = defineProps<{
  project: ProjectFolders & { id: string };
  subAgentId: string;
  workingSubAgentIds: readonly string[];
  codeTheme: CodeViewerTheme;
}>();
const emit = defineEmits<{ openLink: [url: string]; openInChanges: [file: ChangedFilePlace] }>();

const NO_MEDIA: readonly ShownMedia[] = [];
const render = useText();
const isWorking = computed(() => workingSubAgentIds.includes(subAgentId));
const isShown = inject(IS_CONVERSATION_SHOWN, null);
const runCount = inject(AGENT_RUN_COUNT, null);
const { items, error } = useSubAgent(project.id, subAgentId, {
  isWorking: () => isWorking.value,
  isShown: () => isShown?.value ?? true,
  countRuns: () => runCount?.value ?? 0,
});
</script>

<template>
  <div class="sub-agent" role="group" :aria-label="render(text('conversations.subAgent.work'))">
    <BaseAsyncContent :is-loading="items === undefined && error === null" :error="error">
      <div class="sub-agent-items">
        <template v-for="item in items" :key="item.id">
          <AgentTurn
            v-if="item.kind === 'agent-turn'"
            :project="project"
            :turn="item"
            :author="text('conversations.subAgent.name')"
            :is-working="isWorking"
            :working-sub-agent-ids="workingSubAgentIds"
            :code-theme="codeTheme"
            :named-media="NO_MEDIA"
            @open-link="emit('openLink', $event)"
            @open-in-changes="emit('openInChanges', $event)"
          />
          <div v-else-if="item.kind === 'user-message'">
            <p class="asked-label muted"><AppText :text="text('conversations.tool.input')" /></p>
            <p class="asked-text">{{ item.text }}</p>
          </div>
          <BaseWarningText
            v-else-if="item.kind === 'failed-run'"
            :message="text('conversations.subAgent.failed', { reason: item.reason })"
          />
          <p v-else class="sub-agent-note muted">
            <AppText :text="item.kind === 'summary' ? text('conversations.subAgent.summary') : text('conversations.subAgent.stopped')" />
          </p>
        </template>
      </div>
    </BaseAsyncContent>
  </div>
</template>

<style scoped lang="scss">
.sub-agent {
  padding-left: var(--space-3);
  border-left: var(--border-width-thick) solid var(--border);
}

.sub-agent-items {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.asked-label,
.asked-text,
.sub-agent-note {
  margin: 0;
}

.asked-text {
  max-height: 40vh;
  margin-top: var(--space-1);
  overflow: auto;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
</style>
