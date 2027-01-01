import type { Conversation } from './conversations.ts';

export interface QuickPromptSettings {
  model: string | null;
  variant: string | null;
  isAutoMode: boolean;
}

export type QuickPromptContext =
  | { kind: 'none' }
  | { kind: 'project'; projectId: string; label: string }
  | { kind: 'repository'; repositoryId: string; label: string; branch: string; commit: string };

export type QuickPromptContextChoice =
  | { kind: 'none' }
  | { kind: 'project'; projectId: string }
  | { kind: 'repository'; repositoryId: string; fetch: boolean };

export interface QuickPromptSummary {
  id: string;
  title: string | null;
  originProjectId: string | null;
  context: QuickPromptContext;
  settings: QuickPromptSettings;
  updatedAt: string;
}

export interface QuickPromptView {
  prompt: QuickPromptSummary;
  isInHistory: boolean;
  hasSaveError: boolean;
  isDeletionPending: boolean;
  isContextAvailable: boolean;
  hasPendingQuestion: boolean;
  // Matches a window's draft across a reload, independently of the agent's delivery ID.
  acceptedSubmissionId: string | null;
  // Reads use the context of the question, even after the next question's context changes.
  activeContextLabel: string | null;
  revision: number;
  conversation: Conversation;
  offer: 'context' | 'handoff' | null;
}

export interface QuickPromptFile {
  path: string;
  content: string;
  source: string;
}

export interface QuickPromptHandoff {
  id: string;
  title: string;
  transcript: string;
  projectId: string | null;
  repositoryId: string | null;
  folderId: string | null;
  settings: QuickPromptSettings;
}

export interface QuickPromptHandoffReference {
  promptId: string;
  handoffId: string;
}
