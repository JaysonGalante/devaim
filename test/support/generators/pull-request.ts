import type { BranchPullRequest, PullRequest } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generatePullRequest(overrides: Partial<PullRequest> = {}): PullRequest {
  const number = overrides.number ?? generateNumber();
  return {
    number,
    title: `Pull request ${number}`,
    headRefName: `dev-${number}`,
    baseRefName: 'dev',
    url: `https://github.com/acme/demo/pull/${number}`,
    isDraft: false,
    reviewDecision: null,
    ...overrides,
  };
}

// An open pull request, without a check nor a review.
export function generateBranchPullRequest(overrides: Partial<BranchPullRequest> = {}): BranchPullRequest {
  return {
    ...generatePullRequest(overrides),
    state: 'open',
    checks: null,
    headHash: 'a'.repeat(40),
    closedAt: null,
    ...overrides,
  };
}
