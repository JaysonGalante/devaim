import type { PullRequest, PullRequestStack, StackNode } from '../../../shared/contract/git.ts';

interface StackContext {
  pullRequests: PullRequest[];
  pullRequestsByHead: Map<string, PullRequest>;
  currentBranch: string;
  visited: Set<string>;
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

export function collectStackBranches(node: StackNode): string[] {
  return [node.branch, ...node.children.flatMap(collectStackBranches)];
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
