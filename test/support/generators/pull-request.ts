import type { PullRequest } from '../../../src/shared/contract/git.ts';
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
