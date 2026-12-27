import type { BranchEntry } from '#renderer/git/domain/project-branches.ts';
import { generateNumber } from './sequence.ts';

// A branch of the dropdown of the Changes tab, on its base branch, without a pull request nor a commit. Without a worktree, it is
// outside the project.
export function generateBranchEntry(overrides: Partial<BranchEntry> = {}): BranchEntry {
  const name = overrides.name ?? `dev-${generateNumber()}`;
  const worktreePath = overrides.worktreePath === undefined ? `/worktrees/${name}` : overrides.worktreePath;
  const key = worktreePath ?? overrides.pullRequest?.url ?? name;
  return {
    key,
    id: encodeURIComponent(key),
    name,
    label: name,
    repositoryId: 'default',
    repositoryName: null,
    pullRequest: null,
    base: 'dev',
    below: null,
    commitCount: 0,
    isAgentHere: false,
    isGone: false,
    ...overrides,
    worktreePath,
  };
}
