import type { Issue, IssuePreview, IssueRelations, RelatedIssue } from '#shared/contract';
import { generateNumber } from './sequence.ts';

export function generateRelatedIssue(overrides: Partial<RelatedIssue> = {}): RelatedIssue {
  const number = overrides.number ?? generateNumber();
  return { number, title: `Issue ${number}`, state: 'open', url: `https://github.com/acme/demo/issues/${number}`, ...overrides };
}

export function generateRelations(overrides: Partial<IssueRelations> = {}): IssueRelations {
  return {
    needsNewerGh: false,
    readError: null,
    parent: null,
    subIssues: { issues: [], totalCount: 0 },
    blockedBy: { issues: [], totalCount: 0 },
    blocking: { issues: [], totalCount: 0 },
    pullRequests: [],
    ...overrides,
  };
}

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

// What devaim reads of an issue before it creates a project: the suggested branches name the issue and the type.
export function generateIssuePreview(overrides: Partial<IssuePreview> = {}): IssuePreview {
  const issue = overrides.issue ?? generateIssue();
  const name = `dev-${issue.number ?? 'title'}`;
  return {
    issue,
    branchSuggestions: { bug: `${name}-bug`, dri: `${name}-dri`, feature: `${name}-feature`, free: `${name}-free` },
    matchedRepositoryId: null,
    unmatchedGithubRepo: null,
    ...overrides,
  };
}
