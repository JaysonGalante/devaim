import type { Repository, RepositoryDraft } from '#shared/contract';
import type { Text } from '#shared/i18n/text.ts';

// The form that Settings → Repositories shows, if any: the one that adds a repository, or the one that edits a
// repository, in place of its card. Each form shown has its own id, so that the end of a save closes only the form it
// came from.
export type RepositoryFormState =
  | { readonly kind: 'none' }
  | { readonly kind: 'add'; readonly id: number }
  | { readonly kind: 'edit'; readonly id: number; readonly repositoryId: string };

// How the last change of the repositories ended: what it did, or why it failed.
export type RepositoryOutcome = { readonly kind: 'done'; readonly message: Text } | { readonly kind: 'failed'; readonly error: unknown };

// What the form that adds a repository holds as it shows.
export const NEW_REPOSITORY: RepositoryDraft = { path: '', worktreeDir: '', baseBranch: 'main', setupCommand: '' };

// The name a repository goes by, the last folder of its path, or its path when it has no folder, such as "/".
export function formatRepositoryName(repositoryPath: string): string {
  const parts = repositoryPath.split(/[/\\]/).filter(Boolean);
  return parts.at(-1) ?? repositoryPath;
}

// The worktree folder that the form adding a repository fills in from its path, until the user edits it: next to the
// repository, named after it. Nothing while the path is empty.
export function suggestWorktreeFolder(repositoryPath: string): string {
  const trimmed = repositoryPath.trim().replace(/[/\\]+$/, '');
  return trimmed ? `${trimmed}-worktrees` : '';
}

// What the form that edits a repository holds as it shows.
export function toRepositoryDraft({ path, worktreeDir, baseBranch, setupCommand }: Repository): RepositoryDraft {
  return { path, worktreeDir, baseBranch, setupCommand };
}
