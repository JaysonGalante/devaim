import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generatePullRequest } from '#test-support/generators/pull-request.ts';
import { buildPullRequestStack, collectStackBranches } from './pull-request-stack.ts';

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
