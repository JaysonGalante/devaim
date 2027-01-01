import { shallowRef, watch } from 'vue';
import { isSelectionUnavailable, useModelList } from '#renderer/agents/index.ts';
import type { Project } from '#shared/contract';
import { isPendingHandoff } from '#shared/conversation-changes.ts';
import { type LastStart, isAgentStartDue } from '../domain/agent-start.ts';
import type { OpenedConversation } from './use-conversation.ts';

export interface AgentStartOptions {
  // False while the user does not see the project, or while it moves: devaim then starts nothing by itself.
  readonly canStart: () => boolean;
  readonly onStart: () => void;
}

// Starts the agent of a project by itself when it is due. An agent that runs takes the changed settings from the main process.
export function useAgentStart(
  getProject: () => Project,
  { state, open, refresh }: OpenedConversation,
  { canStart, onStart }: AgentStartOptions,
): void {
  const modelList = useModelList();
  const lastStart = shallowRef<LastStart>('none');

  watch([() => getProject().model, () => getProject().variant], () => {
    if (lastStart.value === 'current') lastStart.value = 'outdated';
  });
  watch(
    () =>
      isAgentStartDue({
        canStart: canStart(),
        status: getProject().status,
        agent: state.value,
        lastStart: lastStart.value,
        isModelUnavailable: isSelectionUnavailable(getProject(), modelList.value),
      }),
    (isDue) => {
      if (!isDue) return;
      lastStart.value = 'current';
      onStart();
      void open();
    },
    { immediate: true },
  );
  // An agent can stay open while setup runs again. Rejoin it to deliver shares that waited for setup.
  watch(
    () => canStart() && getProject().status === 'ready' && getProject().quickPromptHandoffs?.some(isPendingHandoff),
    (hasPending) => {
      if (hasPending && state.value !== 'starting') void refresh();
    },
  );
}
