import { type ComputedRef, type Ref, computed, nextTick, shallowRef, toRef, watch } from 'vue';
import { type SessionScreen, type TerminalSession, useTerminalSession } from '#renderer/terminals/index.ts';
import type { Project } from '#shared/contract';
import { isSetupFailed } from '../domain/setup-failure.ts';
import { type ProgramTabId, type TerminalTabId, type WorkspaceTab, listTerminalTabs } from '../domain/workspace-tabs.ts';

// Where the user types in a tab: a terminal, or the message for the agent.
export interface TypingPlace {
  focus(): void;
  hasFocus(): boolean;
}

export type TerminalScreen = SessionScreen & TypingPlace;

export interface ProjectTerminalsOptions {
  // The screen of a terminal, once it is drawn.
  readonly findScreen: (tabId: ProgramTabId) => TerminalScreen | null;
  // Where the user writes to the agent.
  readonly findMessage: () => TypingPlace | null;
  // False while the user does not see the project, or while it moves: devaim then starts nothing by itself.
  readonly canStart: () => boolean;
}

export interface ProjectTerminals {
  readonly tabs: readonly WorkspaceTab<TerminalTabId>[];
  readonly activeTab: Ref<TerminalTabId>;
  readonly sessions: Readonly<Record<ProgramTabId, TerminalSession>>;
  readonly isSetupFailed: ComputedRef<boolean>;
  // devaim starts the agent by itself.
  readonly showAgentStart: () => void;
  // Runs a program from the start, as the user asks: its tab opens, and its terminal takes the focus.
  readonly run: (tabId: ProgramTabId) => void;
  // Shows a tab, which takes the focus unless a key selected its tab. The shell starts again when it ended.
  readonly show: (tabId: TerminalTabId, options: { isFocusKept: boolean }) => Promise<void>;
}

// The tabs beside the documents of a project: its agent, a shell, and the setup of its worktree. devaim starts the setup, then the
// agent. It shows the agent, but never takes the user out of what they type: the focus moves only from the terminal of the setup,
// and the tab stays on the shell while the user is in it.
export function useProjectTerminals(
  getProject: () => Project,
  { findScreen, findMessage, canStart }: ProjectTerminalsOptions,
): ProjectTerminals {
  const projectId = getProject().id;
  // The tab of the setup stays until the project opens again.
  const hasSetup = getProject().status !== 'ready';
  const activeTab = shallowRef<TerminalTabId>(hasSetup ? 'setup' : 'agent');
  const setupExitCode = shallowRef<number | null>(null);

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
  const sessions = { shell, setup };

  watch(
    () => canStart() && getProject().status === 'setting-up',
    (isDue) => {
      if (isDue) void setup.start('setup');
    },
    { immediate: true },
  );
  function showAgentStart(): void {
    const isInShell = findScreen('shell')?.hasFocus() ?? false;
    const isInSetup = findScreen('setup')?.hasFocus() ?? false;
    if (isInShell) return;
    activeTab.value = 'agent';
    if (isInSetup) void focus('agent');
  }

  // What a tab holds is drawn on the next tick, once it has just been selected.
  async function focus(tabId: TerminalTabId): Promise<void> {
    await nextTick();
    (tabId === 'agent' ? findMessage() : findScreen(tabId))?.focus();
  }

  return {
    tabs: listTerminalTabs({ hasSetup }),
    activeTab,
    sessions,
    isSetupFailed: computed(() => isSetupFailed({ status: getProject().status, setup: setup.state.value, exitCode: setupExitCode.value })),
    showAgentStart,
    run: (tabId) => {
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
