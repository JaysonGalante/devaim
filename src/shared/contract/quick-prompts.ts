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

export interface QuickPromptFile {
  path: string;
  content: string;
  source: string;
}
