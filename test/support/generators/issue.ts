import type { Issue } from '../../../src/shared/contract/issues.ts';
import { generateNumber } from './sequence.ts';

export function generateIssue(overrides: Partial<Issue> = {}): Issue {
  const number = overrides.number ?? generateNumber();
  return {
    source: 'github',
    key: `acme/demo#${number}`,
    number,
    title: `Issue ${number}`,
    url: `https://github.com/acme/demo/issues/${number}`,
    labels: [],
    body: '',
    comments: [],
    ...overrides,
  };
}
