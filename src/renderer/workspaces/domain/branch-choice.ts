import type { Issue, IssueSummary, Project, Repository, Settings } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';

// The repositories that a project can live in, and the one used when none is chosen.
export type RepositoryChoices = Pick<Settings, 'repositories' | 'defaultRepositoryId'>;

export function findRepository(repositoryId: string, { repositories, defaultRepositoryId }: RepositoryChoices): Repository | undefined {
  const findById = (id: string) => repositories.find((repository) => repository.id === id);
  return findById(repositoryId) ?? findById(defaultRepositoryId) ?? repositories[0];
}

// A project moves to another repository first. With one repository only, it can still move to another branch of it.
export function chooseDestinationId(
  { repositoryId: ownId }: Pick<Project, 'repositoryId'>,
  { repositories, defaultRepositoryId }: RepositoryChoices,
): string {
  const currentId = ownId ?? defaultRepositoryId;
  return repositories.find(({ id }) => id !== currentId)?.id ?? currentId;
}

// Why no worktree can be created on the branch. The branch from which the others start is never the one of a project.
export function describeBranchProblem(branch: string, repository: Repository): Text | null {
  return branch.trim() === repository.baseBranch ? text('errors.projects.baseBranch', { branch: repository.baseBranch }) : null;
}

// The issue of a project as the main process needs it to suggest a branch: its number and its title are enough.
export function toIssue(summary: IssueSummary): Issue {
  return { ...summary, labels: [], body: '', comments: [] };
}
