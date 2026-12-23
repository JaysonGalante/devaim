import type { GitTree, GitTreeGroup, StackNode } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateStackNode(overrides: Partial<StackNode> = {}): StackNode {
  return { branch: `dev-${generateNumber()}`, pullRequest: null, isCurrent: false, children: [], ...overrides };
}

// The own repository of a project by default: another group takes a repositoryId of its own.
export function generateGitTreeGroup(overrides: Partial<GitTreeGroup> = {}): GitTreeGroup {
  return {
    repositoryId: 'default',
    repositoryName: 'demo',
    repo: 'acme/demo',
    baseBranch: 'dev',
    roots: [generateStackNode({ isCurrent: true, isAgentActive: true })],
    graph: '',
    ahead: 0,
    behind: 0,
    ...overrides,
  };
}

// The tree of a project whose branches are in the repositories given, its own first.
export function generateGitTree(groups: readonly GitTreeGroup[] = [generateGitTreeGroup()]): GitTree {
  const [own = generateGitTreeGroup()] = groups;
  const [root = generateStackNode()] = own.roots;
  return {
    repo: own.repo,
    stack: { baseBranch: own.baseBranch, root },
    graph: own.graph,
    ahead: own.ahead,
    behind: own.behind,
    groups: [...groups],
  };
}
