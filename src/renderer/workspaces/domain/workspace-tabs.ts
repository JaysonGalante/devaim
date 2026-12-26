import type { Project } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

export type DocumentTabId = 'dashboard' | 'investigation' | 'mockups' | 'issue' | 'decisions' | 'git-tree' | 'review' | 'changes';

// Each is also the kind of the program that its terminal runs.
export type TerminalTabId = 'agent' | 'shell' | 'setup';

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

export function listTerminalTabs({ hasSetup }: { hasSetup: boolean }): WorkspaceTab<TerminalTabId>[] {
  return [
    { id: 'agent', label: text('common.agent') },
    { id: 'shell', label: text('projects.workspace.shell') },
    ...(hasSetup ? [{ id: 'setup' as const, label: text('projects.workspace.setup') }] : []),
  ];
}
