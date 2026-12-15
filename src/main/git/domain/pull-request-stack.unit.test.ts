import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generatePullRequest } from '#test-support/generators/pull-request.ts';
import { buildPullRequestForest, buildPullRequestStack, collectForestBranches, collectStackBranches } from './pull-request-stack.ts';

describe('buildPullRequestStack', () => {
  it('finds the whole stack from a branch in the middle', () => {
    const pullRequests = [
      generatePullRequest({ headRefName: 'part-3', baseRefName: 'part-2' }),
      generatePullRequest({ headRefName: 'other', baseRefName: 'dev' }),
      generatePullRequest({ headRefName: 'part-1', baseRefName: 'dev' }),
      generatePullRequest({ headRefName: 'part-2', baseRefName: 'part-1' }),
    ];

    const stack = buildPullRequestStack(pullRequests, { branch: 'part-2', baseBranch: 'dev' });

    assert.equal(stack.baseBranch, 'dev');
    assert.deepEqual(collectStackBranches(stack.root), ['part-1', 'part-2', 'part-3']);
    assert.equal(stack.root.children[0]?.isCurrent, true);
  });

  it('survives a cycle between two pull requests', () => {
    const pullRequests = [
      generatePullRequest({ headRefName: 'a', baseRefName: 'b' }),
      generatePullRequest({ headRefName: 'b', baseRefName: 'a' }),
    ];

    const stack = buildPullRequestStack(pullRequests, { branch: 'a', baseBranch: 'dev' });

    assert.deepEqual(collectStackBranches(stack.root).sort(), ['a', 'b']);
  });
});

describe('buildPullRequestForest', () => {
  it('shows both stacked PRs and side-by-side local branches, and prefers live branches over gone duplicates', () => {
    const pullRequests = [
      generatePullRequest({ headRefName: 'dev-1', baseRefName: 'dev' }),
      generatePullRequest({ headRefName: 'dev-2', baseRefName: 'dev-1' }),
    ];

    const forest = buildPullRequestForest(pullRequests, {
      baseBranch: 'dev',
      branches: [
        { branch: 'dev-1', worktreePath: '/wt/1', isCurrent: true, isAgentActive: false, isGone: false },
        { branch: 'dev-1', worktreePath: '/wt/1-gone', isCurrent: false, isAgentActive: false, isGone: true },
        { branch: 'dev-2', worktreePath: '/wt/2', isCurrent: false, isAgentActive: true, isGone: false },
        { branch: 'dev-side', worktreePath: '/wt/side', isCurrent: false, isAgentActive: false, isGone: false },
      ],
    });

    assert.equal(forest.baseBranch, 'dev');
    assert.equal(forest.roots.length, 2);
    assert.equal(forest.roots[0]?.branch, 'dev-1');
    assert.equal(forest.roots[0]?.isCurrent, true);
    assert.equal(forest.roots[0]?.isGone, false);
    assert.equal(forest.roots[0]?.children[0]?.branch, 'dev-2');
    assert.equal(forest.roots[0]?.children[0]?.isAgentActive, true);
    assert.equal(forest.roots[1]?.branch, 'dev-side');
    assert.deepEqual(collectForestBranches(forest.roots), ['dev-1', 'dev-2', 'dev-side']);
  });
});
