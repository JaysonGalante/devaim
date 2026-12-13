import type { ProjectDraft } from '../../../src/shared/contract/projects.ts';
import { generateIssue } from './issue.ts';

export function generateProjectDraft(overrides: Partial<ProjectDraft> = {}): ProjectDraft {
  const issue = overrides.issue ?? generateIssue();
  return {
    issue,
    type: 'feature',
    branch: `dev-${issue.number}-issue-${issue.number}`,
    model: null,
    variant: null,
    ...overrides,
  };
}
