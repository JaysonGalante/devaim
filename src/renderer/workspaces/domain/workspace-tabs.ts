import type { Project } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

export type DocumentTabId = 'dashboard' | 'investigation' | 'mockups' | 'issue' | 'decisions' | 'git-tree' | 'review' | 'changes';

// A program that runs in a terminal of the project. Each is also the kind of its terminal.
export type ProgramTabId = 'shell' | 'setup';

// The tabs beside the documents: the conversation with the agent, and the terminals.
export type TerminalTabId = 'agent' | ProgramTabId;

// Where a project can open: one of its documents or of its terminals, and what this opens, if the window asks for something: a review
// by its id, a branch of the changes by its worktree, or the agent that received a quick prompt.
export interface ProjectPlace {
  readonly tab: DocumentTabId | TerminalTabId;
  readonly item: string | null;
}

export const HANDOFF_PLACE = { tab: 'agent', item: 'quick-prompt' } as const satisfies ProjectPlace;

// How the window shows a project, a new object each time, and where it opens, if the window says so. The project may not have this
// tab, such as the dashboard of a feature: it then stays as the user left it. The file is one of the changes of the branch.
export interface ProjectShow {
  readonly place?: { readonly tab: string; readonly item: string | null; readonly file?: string } | null;
}

export interface WorkspaceTab<Id extends string> {
  readonly id: Id;
  readonly label: Text;
}

const DOCUMENT_LABELS: Record<DocumentTabId, Text> = {
  dashboard: text('projects.workspace.dashboard'),
  investigation: text('projects.workspace.investigation'),
  mockups: text('projects.workspace.mockups'),
  issue: text('projects.workspace.issue'),
  decisions: text('projects.workspace.decisions'),
  'git-tree': text('projects.workspace.gitTree'),
  review: text('projects.workspace.review'),
  changes: text('projects.workspace.changes'),
};

const DOCUMENTS_BY_TYPE: Record<Project['type'], readonly DocumentTabId[]> = {
  bug: ['dashboard', 'investigation', 'issue', 'changes'],
  dri: ['dashboard', 'mockups', 'issue', 'changes'],
  feature: ['issue', 'decisions', 'git-tree', 'review', 'changes'],
  free: ['issue', 'changes', 'git-tree'],
};

// The documents of a project, by its type. A project made from a title has no issue to show.
export function listDocumentTabs({ type, issue }: Pick<Project, 'type' | 'issue'>): WorkspaceTab<DocumentTabId>[] {
  return DOCUMENTS_BY_TYPE[type]
    .filter((id) => id !== 'issue' || issue.source !== 'none')
    .map((id) => ({ id, label: DOCUMENT_LABELS[id] }));
}

// The tab to open among these, when it is one of them.
export function findAskedTab<Id extends string>(tabs: readonly WorkspaceTab<Id>[], { place }: ProjectShow): Id | null {
  return tabs.find(({ id }) => id === place?.tab)?.id ?? null;
}

export function listTerminalTabs({ hasSetup }: { hasSetup: boolean }): WorkspaceTab<TerminalTabId>[] {
  return [
    { id: 'agent', label: text('common.agent') },
    { id: 'shell', label: text('projects.workspace.shell') },
    ...(hasSetup ? [{ id: 'setup' as const, label: text('projects.workspace.setup') }] : []),
  ];
}
