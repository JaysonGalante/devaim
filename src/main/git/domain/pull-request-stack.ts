import type { BranchPullRequest, PullRequest, PullRequestStack, StackNode } from '#shared/contract';

interface StackContext {
  pullRequests: PullRequest[];
  pullRequestsByHead: Map<string, PullRequest>;
  currentBranch: string;
  visited: Set<string>;
}

export interface TrackedBranchMeta {
  branch: string;
  worktreePath: string;
  isCurrent: boolean;
  isAgentActive: boolean;
  isGone: boolean;
}

export function buildPullRequestStack(
  pullRequests: PullRequest[],
  { branch, baseBranch }: { branch: string; baseBranch: string },
): PullRequestStack {
  const pullRequestsByHead = new Map(pullRequests.map((pullRequest) => [pullRequest.headRefName, pullRequest]));
  const bottomBranch = findBottomBranch(branch, pullRequestsByHead);
  return {
    baseBranch: pullRequestsByHead.get(bottomBranch)?.baseRefName ?? baseBranch,
    root: buildStackNode(bottomBranch, { pullRequests, pullRequestsByHead, currentBranch: branch, visited: new Set() }),
  };
}

export function buildPullRequestForest(
  pullRequests: PullRequest[],
  { branches, baseBranch }: { branches: TrackedBranchMeta[]; baseBranch: string },
): { baseBranch: string; roots: StackNode[] } {
  const pullRequestsByHead = new Map(pullRequests.map((pullRequest) => [pullRequest.headRefName, pullRequest]));
  const metaByBranch = new Map<string, TrackedBranchMeta>();
  for (const entry of branches) {
    const previous = metaByBranch.get(entry.branch);
    if (!previous || (!previous.isCurrent && (entry.isCurrent || (previous.isGone && !entry.isGone)))) {
      metaByBranch.set(entry.branch, entry);
    }
  }
  const visited = new Set<string>();
  const roots: StackNode[] = [];

  for (const entry of branches) {
    const bottomBranch = findBottomBranch(entry.branch, pullRequestsByHead);
    if (visited.has(bottomBranch)) continue;
    roots.push(buildForestNode(bottomBranch, { pullRequests, pullRequestsByHead, metaByBranch, visited }));
  }

  const firstBottom = roots[0]?.branch;
  const resolvedBase = (firstBottom && pullRequestsByHead.get(firstBottom)?.baseRefName) || baseBranch;
  return { baseBranch: resolvedBase, roots };
}

export function collectStackBranches(node: StackNode): string[] {
  return [node.branch, ...node.children.flatMap(collectStackBranches)];
}

export function collectForestBranches(roots: StackNode[]): string[] {
  return [...new Set(roots.flatMap(collectStackBranches))];
}

function buildForestNode(
  branch: string,
  context: {
    pullRequests: PullRequest[];
    pullRequestsByHead: Map<string, PullRequest>;
    metaByBranch: Map<string, TrackedBranchMeta>;
    visited: Set<string>;
  },
): StackNode {
  context.visited.add(branch);
  const meta = context.metaByBranch.get(branch);
  const children = context.pullRequests
    .filter((pullRequest) => pullRequest.baseRefName === branch && !context.visited.has(pullRequest.headRefName))
    .map((pullRequest) => buildForestNode(pullRequest.headRefName, context));
  return {
    branch,
    pullRequest: context.pullRequestsByHead.get(branch) ?? null,
    isCurrent: meta?.isCurrent ?? false,
    ...(meta && { worktreePath: meta.worktreePath, isAgentActive: meta.isAgentActive, isGone: meta.isGone }),
    children,
  };
}

function findBottomBranch(branch: string, pullRequestsByHead: Map<string, PullRequest>): string {
  const visited = new Set([branch]);
  let bottomBranch = branch;
  let baseRef = pullRequestsByHead.get(bottomBranch)?.baseRefName;
  while (baseRef && pullRequestsByHead.has(baseRef) && !visited.has(baseRef)) {
    visited.add(baseRef);
    bottomBranch = baseRef;
    baseRef = pullRequestsByHead.get(bottomBranch)?.baseRefName;
  }
  return bottomBranch;
}

function buildStackNode(branch: string, context: StackContext): StackNode {
  context.visited.add(branch);
  const children = context.pullRequests
    .filter((pullRequest) => pullRequest.baseRefName === branch && !context.visited.has(pullRequest.headRefName))
    .map((pullRequest) => buildStackNode(pullRequest.headRefName, context));
  return {
    branch,
    pullRequest: context.pullRequestsByHead.get(branch) ?? null,
    isCurrent: branch === context.currentBranch,
    children,
  };
}

// The pull requests of these branches, then those of mine that are in a stack with them, at any height. One on the base branch
// of the repository is stacked on nothing.
export function listProjectPullRequests(
  { ofBranches, mine }: { ofBranches: readonly BranchPullRequest[]; mine: readonly BranchPullRequest[] },
  { branches, baseBranch }: { branches: readonly string[]; baseBranch: string },
): BranchPullRequest[] {
  const listed = [...ofBranches];
  const heads = new Set(branches);
  const bases = new Set(ofBranches.filter(({ state }) => state === 'open').map(({ baseRefName }) => baseRefName));
  for (const branch of [heads, bases]) branch.delete(baseBranch);
  let left = mine.filter(({ url }) => !ofBranches.some((pullRequest) => pullRequest.url === url));
  for (;;) {
    const found = left.filter(({ headRefName, baseRefName }) => heads.has(baseRefName) || bases.has(headRefName));
    if (found.length === 0) return listed;
    listed.push(...found);
    left = left.filter((pullRequest) => !found.includes(pullRequest));
    for (const { headRefName, baseRefName } of found) {
      heads.add(headRefName);
      if (baseRefName !== baseBranch) bases.add(baseRefName);
    }
  }
}
