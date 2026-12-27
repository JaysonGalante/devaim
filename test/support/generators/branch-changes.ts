import type { BranchChanges, BranchCommit, ProjectBranch } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateBranchCommit(overrides: Partial<BranchCommit> = {}): BranchCommit {
  const hash = (overrides.hash ?? generateNumber().toString(16)).padStart(40, '0');
  return {
    shortHash: hash.slice(-7),
    subject: `feat: commit ${generateNumber()}`,
    author: 'Agent',
    authoredAt: '2026-01-05T10:00:00Z',
    committedAt: overrides.authoredAt ?? '2026-01-05T10:00:00Z',
    files: [],
    ...overrides,
    hash,
  };
}

// The changes of a branch without a commit, where nothing changed.
export function generateBranchChanges(overrides: Partial<BranchChanges> = {}): BranchChanges {
  return { baseBranch: 'dev', uncommitted: [], committed: { files: [], commits: [], hasOlderCommits: false }, ...overrides };
}

// A branch of a project, alone on the base branch of its repository, without a commit.
export function generateProjectBranch(overrides: Partial<ProjectBranch> = {}): ProjectBranch {
  return {
    worktreePath: '/worktrees/own',
    name: 'dev-1',
    repositoryId: 'default',
    repositoryName: 'shop',
    baseBranch: 'dev',
    commits: [],
    stackedOn: null,
    isGone: false,
    ...overrides,
  };
}
