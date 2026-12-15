import type { Issue, IssueSource } from './issues.ts';
import type { MessageKey, TranslatableText } from '../i18n/text.ts';

export type ProjectType = 'bug' | 'dri' | 'feature' | 'free';

export type ProjectStatus = 'setting-up' | 'setup-failed' | 'ready';

export interface IssueSummary {
  source: IssueSource;
  key: string;
  number: number | null;
  title: string;
  url: string;
}

export interface TrackedBranch {
  branch: string;
  worktreePath: string;
  repositoryId: string;
  isAgentActive?: boolean;
}

export interface Project {
  id: string;
  type: ProjectType;
  repositoryId?: string;
  issue: IssueSummary;
  branch: string;
  worktreePath: string;
  branches?: TrackedBranch[];
  model: string | null;
  variant: string | null;
  isAutoMode: boolean;
  disabledConnectors: string[];
  confluencePageId: string | null;
  agentSessionId: string | null;
  chosenFixId: string | null;
  status: ProjectStatus;
  folderId: string | null;
  createdAt: string;
}

export interface ProjectTypeLabel {
  label: MessageKey;
  description: MessageKey;
}

export type ProjectTypeLabels = Record<ProjectType, ProjectTypeLabel>;

export interface ProjectDraft {
  issue: Issue;
  type: ProjectType;
  repositoryId?: string;
  branch: string;
  model: string | null;
  variant: string | null;
  confluencePageUrl?: string;
  folderId?: string | null;
}

export interface ProjectChanges {
  model?: string | null;
  variant?: string | null;
  isAutoMode?: boolean;
  disabledConnectors?: string[];
  chosenFixId?: string | null;
  status?: 'ready';
  confluencePageUrl?: string;
  folderId?: string | null;
}

export interface MoveProjectDraft {
  repositoryId: string;
  branch: string;
}

export type OldWorktreeCleanupStatus = 'deleted' | 'kept-by-user' | 'kept-unsafe';

export interface OldWorktreeCleanup {
  status: OldWorktreeCleanupStatus;
  worktreePath: string;
  branch: string;
  reason: TranslatableText | null;
}

export interface MoveProjectResult {
  project: Project;
  cleanup: OldWorktreeCleanup;
  keptExtraReasons?: TranslatableText[];
}

export interface ProjectFolder {
  id: string;
  name: string;
  parentId: string | null;
  createdAt: string;
}

export interface FolderDraft {
  name: string;
  parentId: string | null;
}

export interface FolderChanges {
  name?: string;
  parentId?: string | null;
}

export interface FolderDeletion {
  projects: Project[];
  folders: ProjectFolder[];
  failures: ProjectDeletionFailure[];
}

export interface ProjectDeletionFailure {
  projectId: string;
  name: string;
  explanation: TranslatableText | null;
  error: TranslatableText;
}

export interface DevaimFileChange {
  projectId: string;
  fileName: string;
  content: string | null;
}
