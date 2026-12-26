import type { TerminalViewHandle } from '#renderer/shared/widgets/index.ts';
import type { TerminalTabId } from '../../domain/workspace-tabs.ts';

// The template ref of WorkspaceTerminals: the screen of each terminal, for its session.
export interface WorkspaceTerminalsHandle {
  findScreen(tabId: TerminalTabId): TerminalViewHandle | null;
}
