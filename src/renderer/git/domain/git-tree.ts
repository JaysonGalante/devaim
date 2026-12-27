import type { GitTreeGroup, StackNode } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { DRAFT, type StateLabel, describeReviewDecision } from './pull-requests.ts';

// A line of the graph that git draws: the edges on its left, then the commit it shows, if any. The decoration names the
// branches on the commit, and keeps the space before it.
export interface GraphLine {
  readonly edges: string;
  readonly commit: { readonly hash: string; readonly decoration: string; readonly subject: string } | null;
}

const COMMIT_LINE = /^([^0-9a-f]*?)([0-9a-f]{7,40})( \([^)]*\))?(.*)$/;

// The states of a branch, in the order its line shows them. Where the agent works is told only when there is a choice.
export function describeBranchStates(node: StackNode, { hasSeveralBranches }: { hasSeveralBranches: boolean }): StateLabel[] {
  const decision = describeReviewDecision(node.pullRequest?.reviewDecision);
  return [
    ...(node.pullRequest?.isDraft ? [DRAFT] : []),
    ...(decision ? [decision] : []),
    ...(node.isCurrent ? [{ label: text('feature.gitTree.thisProject'), tone: 'accent' } as const] : []),
    ...(node.isAgentActive && hasSeveralBranches ? [{ label: text('feature.gitTree.agentHere'), tone: 'success' } as const] : []),
    ...(node.isGone ? [{ label: text('feature.gitTree.worktreeGone'), tone: 'warning' } as const] : []),
  ];
}

// The worktree to take off the list of the project, or null for a branch that stays on it. A branch can leave the list
// once its worktree is gone. The own branch of the project never does.
export function findRemovableWorktree(node: StackNode): string | null {
  return node.isGone && !node.isCurrent ? (node.worktreePath ?? null) : null;
}

// The worktrees that can leave the list, in the order the tree shows them.
export function listRemovableWorktrees(groups: readonly GitTreeGroup[]): string[] {
  return listNodes(groups).flatMap((node) => findRemovableWorktree(node) ?? []);
}

// The worktree that takes the place of the one removed: the next one still listed, or the last one. Several can leave the
// list at once, so listedBefore tells the order they had.
export function chooseAfterRemoval(
  removed: string,
  { listedBefore, left }: { listedBefore: readonly string[]; left: readonly string[] },
): string | null {
  const after = listedBefore.slice(listedBefore.indexOf(removed) + 1);
  return after.find((worktreePath) => left.includes(worktreePath)) ?? left.at(-1) ?? null;
}

export function countBranches(groups: readonly GitTreeGroup[]): number {
  return listNodes(groups).length;
}

function listNodes(groups: readonly GitTreeGroup[]): StackNode[] {
  const listWithChildren = (node: StackNode): StackNode[] => [node, ...node.children.flatMap(listWithChildren)];
  return groups.flatMap(({ roots }) => roots.flatMap(listWithChildren));
}

export function describeDivergence({ ahead, behind, baseBranch }: GitTreeGroup): Text {
  return text(ahead === 1 ? 'feature.gitTree.divergenceOneCommit' : 'feature.gitTree.divergence', { ahead, behind, base: baseBranch });
}

// The repository on GitHub, or the name of its folder.
export function nameRepository({ repo, repositoryName }: GitTreeGroup): string {
  return repo || repositoryName;
}

export function parseGraph(graph: string): GraphLine[] {
  return graph
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const [, edges = '', hash, decoration = '', subject = ''] = COMMIT_LINE.exec(line) ?? [];
      return hash === undefined ? { edges: line, commit: null } : { edges, commit: { hash, decoration, subject } };
    });
}
