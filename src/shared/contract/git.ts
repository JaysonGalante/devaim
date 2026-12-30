export interface LineCount {
  added: number;
  removed: number;
}

export interface ChangedFile {
  path: string;
  // The letter of git for what changed, or U for a file that git does not track yet.
  status: string;
  isUntracked: boolean;
  // Where the file was before its rename.
  previousPath?: string;
  // Missing when git counts no line: an image, or a file that it does not track yet.
  lines?: LineCount;
}

export interface BranchCommit {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  // When the author wrote it: a rebase and an amend keep this date.
  authoredAt: string;
  // When it was written as it is now: an amend, a rebase and a cherry-pick change this date.
  committedAt: string;
  files: ChangedFile[];
}

// A branch of a project, as its worktree has it.
export interface ProjectBranch {
  worktreePath: string;
  // The current branch, or an empty name if Git cannot identify it. A missing worktree keeps its recorded name.
  name: string;
  repositoryId: string;
  // The folder of the repository.
  repositoryName: string;
  // The base branch of its repository.
  baseBranch: string;
  // Since that base branch, newest first, without the merge commits. Those of the branches below it are there too.
  commits: Array<Pick<BranchCommit, 'hash' | 'committedAt'>>;
  // The worktree of the branch that it is stacked on, as git tells. Null when it is on its base branch.
  stackedOn: string | null;
  isGone: boolean;
}

// What the commits of a branch change since it left its base branch.
export interface CommittedChanges {
  files: ChangedFile[];
  // Newest last, without the merge commits.
  commits: BranchCommit[];
  // Whether the branch has more commits than those listed, all older.
  hasOlderCommits: boolean;
}

export interface BranchChanges {
  // The branch that the commits are compared with: the one below it in its stack, or the base branch of its repository.
  baseBranch: string;
  uncommitted: ChangedFile[];
  // Null when git does not find where the branch left its base branch.
  committed: CommittedChanges | null;
}

// Where the changes are read: a worktree of the project, its own when none is given, or a pull request whose branch has none here.
export interface ChangesPlace {
  worktreePath?: string;
  // The last commit of the pull request, as GitHub has it.
  outside?: { repositoryId: string; headHash: string };
  // The branch below, which the commits are compared with. headHash is its last commit on GitHub, when it has no worktree either.
  stackedOn?: { name: string; headHash?: string };
}

// Which change of a file a diff shows: the one not committed yet, that of all the commits of the branch, or of one of them.
export type DiffScope = { kind: 'uncommitted' } | { kind: 'committed' } | { kind: 'commit'; hash: string };

// The change of a file, as git writes a diff.
export interface DiffOfFile {
  // The parts that changed, with 3 lines around each.
  hunks: string;
  // The same change with every line of the file around it. A line alone does not tell its colors: it can be in a comment, or in the
  // script of a page. Null when the file is too long for them.
  wholeFile: string | null;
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

// How the checks of a pull request go, all together.
export type CheckState = 'failed' | 'running' | 'passed';

// A pull request of a branch, in any state.
export interface BranchPullRequest extends PullRequest {
  state: 'open' | 'merged' | 'closed';
  // Null when it has no check.
  checks: CheckState | null;
  // The last commit that it holds.
  headHash: string;
  // When it was merged or closed. Null while it is open.
  closedAt: string | null;
}

// The pull requests of a project in one of its repositories, the newest first.
export interface RepositoryPullRequests {
  repositoryId: string;
  pullRequests: BranchPullRequest[];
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
