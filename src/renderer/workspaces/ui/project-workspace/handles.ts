import type { TerminalViewHandle } from '#renderer/shared/widgets/index.ts';
import type { ProgramTabId } from '../../domain/workspace-tabs.ts';

// The template ref of WorkspaceTerminals: the screen of each terminal, for its session.
export interface WorkspaceTerminalsHandle {
  findScreen(tabId: ProgramTabId): TerminalViewHandle | null;
}
