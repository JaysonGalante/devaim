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
  children: StackNode[];
}

export interface PullRequestStack {
  baseBranch: string;
  root: StackNode;
}

export interface GitTree {
  repo: string | null;
  stack: PullRequestStack;
  graph: string;
  ahead: number;
  behind: number;
}
