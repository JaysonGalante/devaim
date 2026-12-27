<script setup lang="ts">
import { BaseTabs } from '#renderer/shared/ui/index.ts';
import { TerminalView, type TerminalSize, type TerminalViewHandle } from '#renderer/shared/widgets/index.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import type { ProgramTabId, TerminalTabId, WorkspaceTab } from '../../domain/workspace-tabs.ts';
import type { WorkspaceTerminalsHandle } from './handles.ts';

// The conversation with the agent of a project, in the agent slot, and its terminals, each in its tab. They are all in the page
// from the start, as a program can print in one whose tab was never open. Each event says of which terminal it is.
defineProps<{
  tabs: readonly WorkspaceTab<TerminalTabId>[];
  // How each program ended, or why it could not start.
  statuses: Readonly<Record<ProgramTabId, Text | null>>;
}>();
const emit = defineEmits<{
  show: [tabId: TerminalTabId, options: { isFocusKept: boolean }];
  input: [tabId: ProgramTabId, data: string];
  resize: [tabId: ProgramTabId, size: TerminalSize];
  restart: [tabId: ProgramTabId];
}>();
defineSlots<{ agent(): unknown }>();
const activeTab = defineModel<TerminalTabId>({ required: true });

const screens = new Map<ProgramTabId, TerminalViewHandle>();

function keepScreen(tabId: ProgramTabId, screen: TerminalViewHandle | null): void {
  if (screen) screens.set(tabId, screen);
  else screens.delete(tabId);
}

defineExpose({ findScreen: (tabId) => screens.get(tabId) ?? null } satisfies WorkspaceTerminalsHandle);
</script>

<template>
  <BaseTabs
    v-model="activeTab"
    :tabs="tabs"
    :label="text('projects.workspace.terminals')"
    is-eager
    @show="(...shown) => emit('show', ...shown)"
  >
    <template v-for="{ id } in tabs" :key="id" #[id]>
      <slot v-if="id === 'agent'" name="agent" />
      <TerminalView
        v-else
        :ref="(screen) => keepScreen(id, screen as TerminalViewHandle | null)"
        :status="statuses[id]"
        @input="emit('input', id, $event)"
        @resize="emit('resize', id, $event)"
        @restart="emit('restart', id)"
      />
    </template>
  </BaseTabs>
</template>
