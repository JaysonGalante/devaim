import { useQueryClient } from '@tanstack/vue-query';
import { type ComputedRef, type Ref, computed, inject, nextTick, shallowRef, toRef, watch } from 'vue';
import { isSelectionUnavailable, startTerminal, useModelList } from '#renderer/agents/index.ts';
import { type SessionScreen, TERMINAL_GATEWAY, type TerminalSession, useTerminalSession } from '#renderer/terminals/index.ts';
import type { Project } from '#shared/contract';
import { type LastStart, isAgentStartDue, isSetupFailed } from '../domain/agent-start.ts';
import { type TerminalTabId, type WorkspaceTab, listTerminalTabs } from '../domain/workspace-tabs.ts';

export interface TerminalScreen extends SessionScreen {
  hasFocus(): boolean;
}

export interface ProjectTerminalsOptions {
  // The screen of a terminal, once it is drawn.
  readonly findScreen: (tabId: TerminalTabId) => TerminalScreen | null;
  // False while the user does not see the project, or while it moves: devaim then starts nothing by itself.
  readonly canStart: () => boolean;
}

export interface ProjectTerminals {
  readonly tabs: readonly WorkspaceTab<TerminalTabId>[];
  readonly activeTab: Ref<TerminalTabId>;
  readonly sessions: Readonly<Record<TerminalTabId, TerminalSession>>;
  readonly isSetupFailed: ComputedRef<boolean>;
  // The agent runs with other settings than those of the project.
  readonly isRestartOffered: ComputedRef<boolean>;
  // The user saved something that the agent takes only when it starts.
  readonly noteSettingsChange: () => void;
  // Runs a program from the start, as the user asks: its tab opens, and its terminal takes the focus.
  readonly run: (tabId: TerminalTabId) => void;
  // Shows a terminal, which takes the focus unless a key selected its tab. The shell starts again when it ended.
  readonly show: (tabId: TerminalTabId, options: { isFocusKept: boolean }) => Promise<void>;
}

// The terminals of a project: its agent, a shell, and the setup of its worktree. devaim starts the setup, then the agent.
// It shows the agent, but never takes the user out of what they type: the focus moves only from the terminal of the setup,
// and the tab stays on the shell while the user is in it.
export function useProjectTerminals(getProject: () => Project, { findScreen, canStart }: ProjectTerminalsOptions): ProjectTerminals {
  const terminals = inject(TERMINAL_GATEWAY);
  if (!terminals) throw new Error('The terminals gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), terminals };
  const modelList = useModelList();
  const projectId = getProject().id;
  // The tab of the setup stays until the project opens again.
  const hasSetup = getProject().status !== 'ready';
  const activeTab = shallowRef<TerminalTabId>(hasSetup ? 'setup' : 'agent');
  const setupExitCode = shallowRef<number | null>(null);
  const lastStart = shallowRef<LastStart>('none');
  const hasSettingsChanged = shallowRef(false);

  const agent = useTerminalSession(
    toRef(() => findScreen('agent')),
    { projectId, start: (request) => startTerminal(data, request) },
  );
  const shell = useTerminalSession(
    toRef(() => findScreen('shell')),
    { projectId },
  );
  const setup = useTerminalSession(
    toRef(() => findScreen('setup')),
    {
      projectId,
      onExit: (_kind, exitCode) => {
        setupExitCode.value = exitCode;
      },
    },
  );
  const sessions = { agent, shell, setup };

  watch([() => getProject().model, () => getProject().variant, () => getProject().isAutoMode], () => {
    if (lastStart.value === 'current') lastStart.value = 'outdated';
  });
  watch(
    () => canStart() && getProject().status === 'setting-up',
    (isDue) => {
      if (isDue) void setup.start('setup');
    },
    { immediate: true },
  );
  watch(
    () =>
      isAgentStartDue({
        canStart: canStart(),
        status: getProject().status,
        agent: agent.state.value,
        lastStart: lastStart.value,
        isModelUnavailable: isSelectionUnavailable(getProject(), modelList.value),
      }),
    (isDue) => {
      if (isDue) startAgent();
    },
    { immediate: true },
  );

  function startAgent(): void {
    const isInShell = findScreen('shell')?.hasFocus() ?? false;
    const isInSetup = findScreen('setup')?.hasFocus() ?? false;
    noteAgentStart();
    void agent.start('agent');
    if (isInShell) return;
    activeTab.value = 'agent';
    if (isInSetup) void focus('agent');
  }

  function noteAgentStart(): void {
    lastStart.value = 'current';
    hasSettingsChanged.value = false;
  }

  // The terminal of a tab that has just been selected is drawn on the next tick.
  async function focus(tabId: TerminalTabId): Promise<void> {
    await nextTick();
    findScreen(tabId)?.focus();
  }

  return {
    tabs: listTerminalTabs({ hasSetup }),
    activeTab,
    sessions,
    isSetupFailed: computed(() => isSetupFailed({ status: getProject().status, setup: setup.state.value, exitCode: setupExitCode.value })),
    isRestartOffered: computed(() => hasSettingsChanged.value && ['running', 'ended'].includes(agent.state.value)),
    noteSettingsChange: () => {
      if (['starting', 'running'].includes(agent.state.value)) hasSettingsChanged.value = true;
    },
    run: (tabId) => {
      if (tabId === 'agent') noteAgentStart();
      activeTab.value = tabId;
      void sessions[tabId].run(tabId);
    },
    show: async (tabId, { isFocusKept }) => {
      activeTab.value = tabId;
      if (tabId === 'shell') void shell.start('shell');
      if (!isFocusKept) await focus(tabId);
    },
  };
}
