<script setup lang="ts">
import type { CodeViewerTheme, ToolCall } from '#shared/contract';
import type { ChangedFilePlace, ProjectFolders } from '../domain/edited-files.ts';
import SubAgentView from './SubAgentView.vue';
import ToolCallLine from './ToolCallLine.vue';

// A sub-agent that the agent gave some work to, on a line that unfolds to what it does. The call of the tool is done as soon as the
// sub-agent starts, so the line tells whether the sub-agent works.
const { project, call, subAgentId, workingSubAgentIds, codeTheme } = defineProps<{
  project: ProjectFolders & { id: string };
  call: ToolCall;
  subAgentId: string;
  workingSubAgentIds: readonly string[];
  codeTheme: CodeViewerTheme;
}>();
const emit = defineEmits<{ openLink: [url: string]; openInChanges: [file: ChangedFilePlace] }>();
</script>

<template>
  <ToolCallLine :call="call" :is-running="workingSubAgentIds.includes(subAgentId)">
    <SubAgentView
      :project="project"
      :sub-agent-id="subAgentId"
      :working-sub-agent-ids="workingSubAgentIds"
      :code-theme="codeTheme"
      @open-link="emit('openLink', $event)"
      @open-in-changes="emit('openInChanges', $event)"
    />
  </ToolCallLine>
</template>
