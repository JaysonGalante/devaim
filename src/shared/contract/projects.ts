import type { Issue, IssueSource } from './issues.ts';
import type { QuickPromptHandoffReference } from './quick-prompts.ts';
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
  // An explicit approval of one plan revision in one conversation.
  planApproval?: PlanApproval;
  // Results produced by approved work that the conversation has not read yet.
  queuedPlanResults?: PlanResultReference[];
  // Only a Free project created from this preview can be reused on a creation retry.
  quickPromptCreationId?: string;
  quickPromptHandoffs?: ProjectPromptHandoff[];
  // How the last turn of its agent ended. Missing before the first one, and for an agent that last ran in an older devaim.
  lastTurn?: EndedTurn;
  chosenFixId: string | null;
  status: ProjectStatus;
  folderId: string | null;
  createdAt: string;
}

export interface ProjectPromptHandoff {
  // The source prompt and visible transcript, independent of the prompt's settings.
  id: string;
  // Distinguishes deliveries of the same preview to different projects or conversations, and resends after cancellation.
  deliveryId?: string;
  title: string;
  // Removed after OpenCode accepts it. The id remains for retry deduplication.
  transcript: string | null;
  // The same preview can be shared again in a new conversation.
  deliveredSessionId?: string | null;
  failed?: true;
}

export interface PlanApproval {
  sessionId: string;
  revision: string;
  implementationId: string;
  outcome?: 'finished' | 'interrupted';
}

export interface PlanResultReference {
  sessionId: string;
  inboxId: string;
}

// What the agents of a project do: its own, and those of its reviews.
export type ProjectActivity =
  // Since when, as an ISO date, and in which review. reviewId is null for the agent of the project.
  | { kind: 'working' | 'waiting-for-user'; since: string | null; reviewId: string | null }
  // The last turn of the agent of the project, null when devaim knows of none.
  | { kind: 'idle'; lastTurn: EndedTurn | null };

export interface EndedTurn {
  // As an ISO date.
  endedAt: string;
  // A turn is stopped by the user, with Escape or by refusing a permission or a question, or cut by OpenCode.
  outcome: 'succeeded' | 'failed' | 'stopped';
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
  quickPrompt?: QuickPromptHandoffReference;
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
