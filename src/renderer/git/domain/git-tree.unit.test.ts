import { describe, expect, it } from 'vitest';
import type { PullRequest } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { generateGitTreeGroup, generateStackNode } from '#test-support/generators/git-tree.ts';
import { generatePullRequest } from '#test-support/generators/pull-request.ts';
import {
  chooseAfterRemoval,
  countBranches,
  describeBranchStates,
  describeDivergence,
  findRemovableWorktree,
  listRemovableWorktrees,
  nameRepository,
  parseGraph,
} from './git-tree.ts';

const render = createTextRenderer('en');
const GONE = { isGone: true, worktreePath: '/worktrees/gone' };

describe('the states of a branch', () => {
  it.each<{ decision: PullRequest['reviewDecision']; states: string[] }>([
    { decision: 'APPROVED', states: ['Approved success'] },
    { decision: 'CHANGES_REQUESTED', states: ['Changes requested danger'] },
    { decision: 'REVIEW_REQUIRED', states: ['Review required warning'] },
    { decision: '', states: [] },
    { decision: null, states: [] },
  ])('tell what the reviewers decided: $decision', ({ decision, states }) => {
    const node = generateStackNode({ pullRequest: generatePullRequest({ reviewDecision: decision }) });

    const described = describeBranchStates(node, { hasSeveralBranches: true });

    expect(described.map(({ label, tone }) => `${render(label)} ${tone}`)).toEqual(states);
  });

  it.each([
    { hasSeveralBranches: true, agent: ['Agent here success'] },
    { hasSeveralBranches: false, agent: [] },
  ])(
    'come in order, and tell where the agent works when there are several branches: $hasSeveralBranches',
    ({ hasSeveralBranches, agent }) => {
      const pullRequest = generatePullRequest({ isDraft: true, reviewDecision: 'APPROVED' });
      const node = generateStackNode({ ...GONE, pullRequest, isCurrent: true, isAgentActive: true });

      const described = describeBranchStates(node, { hasSeveralBranches });

      expect(described.map(({ label, tone }) => `${render(label)} ${tone}`)).toEqual([
        ...['Draft neutral', 'Approved success', 'This project accent'],
        ...agent,
        'Worktree gone warning',
      ]);
    },
  );
});

describe('the branches that can leave the list', () => {
  it.each([
    { branch: 'a branch whose worktree is gone', node: generateStackNode(GONE), worktree: GONE.worktreePath },
    { branch: 'the own branch of the project', node: generateStackNode({ ...GONE, isCurrent: true }), worktree: null },
    { branch: 'a branch with its worktree', node: generateStackNode({ ...GONE, isGone: false }), worktree: null },
    { branch: 'a branch of GitHub only', node: generateStackNode(), worktree: null },
  ])('tells $branch', ({ node, worktree }) => {
    const found = findRemovableWorktree(node);

    expect(found).toBe(worktree);
  });

  it('come in the order of the tree, and the branches of every repository count', () => {
    const gone = (name: string, children = [generateStackNode()]) => generateStackNode({ isGone: true, worktreePath: name, children });
    const groups = [
      generateGitTreeGroup({ roots: [gone('/1', [gone('/2', [gone('/3', [])]), gone('/4', [])]), gone('/5', [])] }),
      generateGitTreeGroup({ roots: [generateStackNode(), gone('/6')] }),
    ];

    const listed = { removable: listRemovableWorktrees(groups), branches: countBranches(groups) };

    expect(listed).toEqual({ removable: ['/1', '/2', '/3', '/4', '/5', '/6'], branches: 8 });
  });
});

describe('the branch that takes the place of the one removed', () => {
  it.each([
    { place: 'the next one', removed: 'b', left: ['a', 'c', 'd'], next: 'c' },
    { place: 'the next one still listed, when several leave at once', removed: 'b', left: ['c', 'd'], next: 'c' },
    { place: 'the one after, when the next one left too', removed: 'b', left: ['a', 'd'], next: 'd' },
    { place: 'the last one, after the last one', removed: 'd', left: ['a', 'b'], next: 'b' },
    { place: 'none, when none is left', removed: 'a', left: [], next: null },
  ])('is $place', ({ removed, left, next }) => {
    const chosen = chooseAfterRemoval(removed, { listedBefore: ['a', 'b', 'c', 'd'], left });

    expect(chosen).toBe(next);
  });
});

describe('the texts of a repository', () => {
  it.each([
    { ahead: 0, behind: 0, divergence: 'This branch is 0 commits ahead of origin/main, and 0 behind.' },
    { ahead: 1, behind: 2, divergence: 'This branch is 1 commit ahead of origin/main, and 2 behind.' },
    { ahead: 2, behind: 1, divergence: 'This branch is 2 commits ahead of origin/main, and 1 behind.' },
  ])('count its commits from the base branch: $ahead ahead, $behind behind', ({ ahead, behind, divergence }) => {
    const described = describeDivergence(generateGitTreeGroup({ ahead, behind, baseBranch: 'main' }));

    expect(render(described)).toBe(divergence);
  });

  it.each([
    { repo: 'acme/demo', name: 'acme/demo' },
    { repo: null, name: 'folder' },
    { repo: '', name: 'folder' },
  ])('name it as GitHub does, or by its folder: $repo', ({ repo, name }) => {
    const named = nameRepository(generateGitTreeGroup({ repo, repositoryName: 'folder' }));

    expect(named).toBe(name);
  });
});

describe('the graph of the commits', () => {
  it('splits each line into its edges and its commit, and drops the empty lines', () => {
    const graph =
      '* | 1a2b3c4 (HEAD -> dev-1, origin/dev-1) feat: archive (#12)\n|\\\n\n| * 5d6e7f8 fix\no 0123456789abcdef0123456789abcdef01234567\n';

    const lines = parseGraph(graph);

    expect(lines).toEqual([
      { edges: '* | ', commit: { hash: '1a2b3c4', decoration: ' (HEAD -> dev-1, origin/dev-1)', subject: ' feat: archive (#12)' } },
      { edges: '|\\', commit: null },
      { edges: '| * ', commit: { hash: '5d6e7f8', decoration: '', subject: ' fix' } },
      { edges: 'o ', commit: { hash: '0123456789abcdef0123456789abcdef01234567', decoration: '', subject: '' } },
    ]);
  });
});
