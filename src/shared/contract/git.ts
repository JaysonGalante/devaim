export interface ChangedFile {
  path: string;
  status: string;
  isUntracked: boolean;
}

export interface PullRequest {
  number: number;
  title: string;
  headRefName: string;
  baseRefName: string;
  url: string;
  isDraft: boolean;
  reviewDecision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | '' | null;
}

export interface StackNode {
  branch: string;
  pullRequest: PullRequest | null;
  isCurrent: boolean;
  worktreePath?: string;
  isAgentActive?: boolean;
  isGone?: boolean;
  children: StackNode[];
}

export interface PullRequestStack {
  baseBranch: string;
  root: StackNode;
}

export interface GitTreeGroup {
  repositoryId: string;
  repositoryName: string;
  repo: string | null;
  baseBranch: string;
  roots: StackNode[];
  graph: string;
  ahead: number;
  behind: number;
}

export interface GitTree {
  repo: string | null;
  stack: PullRequestStack;
  graph: string;
  ahead: number;
  behind: number;
  groups: GitTreeGroup[];
}
