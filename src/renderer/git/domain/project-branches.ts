import type { BranchPullRequest, ChangesPlace, Project, ProjectBranch, RepositoryPullRequests } from '#shared/contract';
import { type Text, rawText } from '#shared/i18n/text.ts';
import type { RequestedBranch } from './agent-requests.ts';
import { findCurrentPullRequest } from './pull-requests.ts';
import type { ReviewComment } from './review-comments.ts';

// A branch of the project, or an open pull request of the user in a stack with one. That one is outside the project: its branch has
// no worktree here.
export interface BranchEntry {
  // Tells it from the others, for ever: its worktree, or the address of its pull request. id is the same without a space.
  readonly key: string;
  readonly id: string;
  // Null outside the project.
  readonly worktreePath: string | null;
  // The branch, and how to tell it from another one of the same name.
  readonly name: string;
  readonly label: string;
  readonly repositoryId: string | undefined;
  // Null while the branches of the project are in one repository.
  readonly repositoryName: string | null;
  // Null when the repository is not on GitHub, and while GitHub is first read.
  readonly pullRequest: BranchPullRequest | null;
  // The branch that its changes are compared with. Undefined until git is read.
  readonly base: string | undefined;
  // The entry that it is stacked on.
  readonly below: string | null;
  // Its own commits, without those of the branches below.
  readonly commitCount: number;
  // Whether the agent works there, while the project has several branches.
  readonly isAgentHere: boolean;
  readonly isGone: boolean;
}

// What devaim knows of the branches of a project. git and GitHub come later than the project: each is undefined until read.
export interface BranchFacts {
  readonly project: Project;
  readonly branches: readonly ProjectBranch[] | undefined;
  readonly pullRequests: readonly RepositoryPullRequests[] | undefined;
}

// The branches of the project, its own first, each followed by those stacked on it.
export function listBranchEntries(facts: BranchFacts): BranchEntry[] {
  const tracked = listTrackedEntries(facts);
  const entries = [...tracked, ...listOutsideEntries(facts, tracked)];
  return sortByStack(entries.map((entry) => ({ ...entry, ...findPlaceInStack(entry, entries, facts) })));
}

function listTrackedEntries({ project, branches, pullRequests }: BranchFacts): BranchEntry[] {
  const { worktreePath: ownWorktree, repositoryId, branch } = project;
  const extras = (project.branches ?? []).filter((extra) => extra.worktreePath !== ownWorktree);
  const isAgentElsewhere = extras.some(({ isAgentActive }) => isAgentActive);
  const all = [{ branch, worktreePath: ownWorktree, repositoryId, isAgentActive: !isAgentElsewhere }, ...extras];
  const named = all.map((entry) => {
    const read = branches?.find(({ worktreePath }) => worktreePath === entry.worktreePath);
    return { ...entry, read, name: read?.name ?? entry.branch, repositoryId: read?.repositoryId ?? entry.repositoryId };
  });
  return named.map(({ worktreePath, name, repositoryId: ownRepository, isAgentActive, read }) => ({
    key: worktreePath,
    id: encodeURIComponent(worktreePath),
    worktreePath,
    name,
    label: named.filter((other) => other.name === name).length > 1 ? `${name} (${findFolderName(worktreePath)})` : name,
    repositoryId: ownRepository,
    repositoryName: findRepositoryName(branches, ownRepository),
    pullRequest: findCurrentPullRequest(listPullRequestsOf(pullRequests, ownRepository, name), read?.commits) ?? null,
    base: undefined,
    below: null,
    commitCount: 0,
    isAgentHere: Boolean(isAgentActive) && all.length > 1,
    isGone: read?.isGone ?? false,
  }));
}

function findRepositoryName(branches: readonly ProjectBranch[] = [], repositoryId: string | undefined): string | null {
  if (new Set(branches.map((branch) => branch.repositoryId)).size < 2) return null;
  return branches.find((branch) => branch.repositoryId === repositoryId)?.repositoryName ?? null;
}

function listPullRequestsOf(
  pullRequests: readonly RepositoryPullRequests[] | undefined,
  repositoryId: string | undefined,
  name: string,
): BranchPullRequest[] {
  const repository = pullRequests?.find((candidate) => candidate.repositoryId === repositoryId);
  return repository?.pullRequests.filter(({ headRefName }) => headRefName === name) ?? [];
}

function listOutsideEntries({ branches, pullRequests = [] }: BranchFacts, tracked: readonly BranchEntry[]): BranchEntry[] {
  return pullRequests.flatMap(({ repositoryId, pullRequests: all }) =>
    all
      .filter(({ headRefName }) => !tracked.some((entry) => entry.repositoryId === repositoryId && entry.name === headRefName))
      .map((pullRequest) => ({
        key: pullRequest.url,
        id: encodeURIComponent(pullRequest.url),
        worktreePath: null,
        name: pullRequest.headRefName,
        label: pullRequest.headRefName,
        repositoryId,
        repositoryName: findRepositoryName(branches, repositoryId),
        pullRequest,
        base: undefined,
        below: null,
        commitCount: 0,
        isAgentHere: false,
        isGone: false,
      })),
  );
}

// GitHub tells what a pull request is based on. Without one, git tells where the branch started. Nothing is stacked on the base
// branch of the repository, though the project can work on it.
function findPlaceInStack(
  entry: BranchEntry,
  entries: readonly BranchEntry[],
  { branches }: BranchFacts,
): Pick<BranchEntry, 'below' | 'base' | 'commitCount'> {
  const findRead = (worktreePath: string | null) => branches?.find((branch) => branch.worktreePath === worktreePath);
  const baseBranch = findBaseBranch(branches, entry.repositoryId);
  const others = entries.filter(
    ({ id, name, repositoryId }) => id !== entry.id && repositoryId === entry.repositoryId && name !== baseBranch,
  );
  const below = entry.pullRequest
    ? others.find(({ name }) => name === entry.pullRequest?.baseRefName)
    : findOngoingBranchBelow(entry, others, findRead);
  const hashesBelow = new Set(findRead(below?.worktreePath ?? null)?.commits.map(({ hash }) => hash));
  return {
    below: below?.id ?? null,
    base: entry.pullRequest?.baseRefName ?? below?.name ?? baseBranch,
    commitCount: findRead(entry.worktreePath)?.commits.filter(({ hash }) => !hashesBelow.has(hash)).length ?? 0,
  };
}

// A branch below whose pull request is over is no longer one to build on: the one under it takes its place.
function findOngoingBranchBelow(
  { worktreePath }: BranchEntry,
  others: readonly BranchEntry[],
  findRead: (worktreePath: string | null) => ProjectBranch | undefined,
): BranchEntry | undefined {
  const seen = new Set<string>();
  let below = findRead(worktreePath)?.stackedOn ?? null;
  while (below !== null && !seen.has(below)) {
    seen.add(below);
    const entry = others.find((other) => other.worktreePath === below);
    if (entry && !isOver(entry)) return entry;
    below = findRead(below)?.stackedOn ?? null;
  }
  return undefined;
}

function findBaseBranch(branches: readonly ProjectBranch[] = [], repositoryId: string | undefined): string | undefined {
  return branches.find((branch) => branch.repositoryId === repositoryId)?.baseBranch;
}

function sortByStack(entries: readonly BranchEntry[]): BranchEntry[] {
  const sorted: BranchEntry[] = [];
  function add(entry: BranchEntry): void {
    if (sorted.includes(entry)) return;
    sorted.push(entry);
    for (const above of entries) if (above.below === entry.id) add(above);
  }
  for (const entry of entries) if (entry.below === null) add(entry);
  // Pull requests based on each other in a circle have no first one.
  for (const entry of entries) add(entry);
  return sorted;
}

function findFolderName(folderPath: string): string {
  return folderPath.split(/[/\\]/).findLast((part) => part !== '') ?? folderPath;
}

// Where to read the changes of an entry. They are compared with the base branch of the repository when nothing else is given.
export function findChangesPlace(
  entry: BranchEntry,
  entries: readonly BranchEntry[],
  branches: readonly ProjectBranch[] | undefined,
): ChangesPlace {
  const { worktreePath, repositoryId, pullRequest, base } = entry;
  const below = entries.find(({ id }) => id === entry.below);
  const baseBranch = findBaseBranch(branches, repositoryId);
  const isStacked = base !== undefined && baseBranch !== undefined && base !== baseBranch;
  const headBelow = below?.worktreePath === null ? below.pullRequest?.headHash : undefined;
  return {
    ...(worktreePath === null ? {} : { worktreePath }),
    ...(worktreePath === null && repositoryId !== undefined && pullRequest
      ? { outside: { repositoryId, headHash: pullRequest.headHash } }
      : {}),
    ...(isStacked ? { stackedOn: { name: base, ...(headBelow === undefined ? {} : { headHash: headBelow }) } } : {}),
  };
}

// Where to read the changes of the branch of the project itself. Null while git has not told, or failed to tell, which one of several
// branches is below it.
export function findOwnChangesPlace(facts: BranchFacts, isGitRead: boolean): ChangesPlace | null {
  const entries = listBranchEntries(facts);
  const own = entries.find(({ worktreePath }) => worktreePath === facts.project.worktreePath);
  const hasSeveral = entries.filter(({ worktreePath }) => worktreePath !== null).length > 1;
  return own && (!hasSeveral || isGitRead) ? findChangesPlace(own, entries, facts.branches) : null;
}

// Whether the pull request of the branch is merged or closed, and the branch did not go on since.
export function isOver({ pullRequest }: BranchEntry): boolean {
  return pullRequest !== null && pullRequest.state !== 'open';
}

// The entry of a key. A pull request outside the project whose branch gets its worktree is still the same one.
export function findEntry(entries: readonly BranchEntry[], key: string | null): BranchEntry | undefined {
  return entries.find((entry) => entry.key === key) ?? entries.find(({ pullRequest }) => key !== null && pullRequest?.url === key);
}

// The comments on a pull request outside the project go with it once its branch has a worktree: its entry then has another key.
export function moveToWorktrees(comments: readonly ReviewComment[], entries: readonly BranchEntry[]): readonly ReviewComment[] {
  const keys = new Map(
    entries.flatMap(({ key, worktreePath, pullRequest }) => (worktreePath && pullRequest ? [[pullRequest.url, key]] : [])),
  );
  if (!comments.some(({ worktreePath }) => keys.has(worktreePath))) return comments;
  return comments.map((comment) => ({ ...comment, worktreePath: keys.get(comment.worktreePath) ?? comment.worktreePath }));
}

// The number of its pull request, or the branch.
export function nameEntry({ pullRequest, label }: BranchEntry): Text {
  return rawText(pullRequest ? `#${String(pullRequest.number)}` : label);
}

// The branch as the agent has to find it.
export function describeRequestedBranch({ name, worktreePath, isGone, pullRequest }: BranchEntry): RequestedBranch {
  return { name, worktreePath: isGone ? null : worktreePath, number: pullRequest?.state === 'open' ? pullRequest.number : null };
}
