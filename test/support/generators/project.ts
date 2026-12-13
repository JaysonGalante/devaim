import type { Project } from '../../../src/shared/contract/projects.ts';
import { generateIssue } from './issue.ts';
import { generateNumber } from './sequence.ts';

export function generateProject(overrides: Partial<Project> = {}): Project {
  const { source, key, number, title, url } = generateIssue();
  return {
    id: `project-${generateNumber()}`,
    type: 'feature',
    issue: { source, key, number, title, url },
    branch: `dev-${number}-issue-${number}`,
    worktreePath: `/tmp/worktrees/${number}-issue-${number}`,
    model: null,
    variant: null,
    isAutoMode: false,
    disabledConnectors: [],
    confluencePageId: null,
    agentSessionId: null,
    chosenFixId: null,
    status: 'ready',
    folderId: null,
    createdAt: '2026-12-13T10:00:00.000Z',
    ...overrides,
  };
}
