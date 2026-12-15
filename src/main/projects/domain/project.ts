import type { Project, ProjectChanges, ProjectDraft } from '#shared/contract';

const UPDATABLE_FIELDS: Record<Exclude<keyof ProjectChanges, 'confluencePageUrl'>, true> = {
  model: true,
  variant: true,
  isAutoMode: true,
  disabledConnectors: true,
  chosenFixId: true,
  status: true,
  folderId: true,
};

export function buildProject(
  draft: ProjectDraft,
  {
    id,
    repositoryId,
    worktreePath,
    confluencePageId,
    hasSetup,
    isAutoMode,
    createdAt,
  }: {
    id: string;
    repositoryId: string;
    worktreePath: string;
    confluencePageId: string | null;
    hasSetup: boolean;
    isAutoMode: boolean;
    createdAt: string;
  },
): Project {
  const { source, key, number, title, url } = draft.issue;
  return {
    id,
    type: draft.type,
    repositoryId,
    issue: { source, key, number, title, url },
    branch: draft.branch,
    worktreePath,
    model: draft.model,
    variant: draft.variant,
    isAutoMode,
    disabledConnectors: [],
    confluencePageId,
    agentSessionId: null,
    chosenFixId: null,
    status: hasSetup ? 'setting-up' : 'ready',
    folderId: draft.folderId ?? null,
    createdAt,
  };
}

export function assertProjectChanges(changes: ProjectChanges): void {
  for (const field of Object.keys(changes)) {
    if (field !== 'confluencePageUrl' && !(field in UPDATABLE_FIELDS)) throw new Error(`The app cannot change ${field}.`);
  }
  if (changes.status !== undefined && changes.status !== 'ready') throw new Error('The app can only mark a project as ready.');
}
