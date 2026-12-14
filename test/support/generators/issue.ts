import type { Issue } from '#shared/contract';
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

export function generateTitleOnlyIssue(overrides: Partial<Issue> = {}): Issue {
  return {
    source: 'none',
    key: '',
    number: null,
    title: `Spike ${generateNumber()}`,
    url: '',
    labels: [],
    body: '',
    comments: [],
    ...overrides,
  };
}
