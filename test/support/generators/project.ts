import type { Project, ProjectTypeLabels } from '#shared/contract';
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

// The project types, named by their keys in the locales, as the main process gives them.
export function generateProjectTypeLabels(): ProjectTypeLabels {
  return {
    bug: { label: 'domain.projectTypes.bug.label', description: 'domain.projectTypes.bug.description' },
    dri: { label: 'domain.projectTypes.dri.label', description: 'domain.projectTypes.dri.description' },
    feature: { label: 'domain.projectTypes.feature.label', description: 'domain.projectTypes.feature.description' },
    free: { label: 'domain.projectTypes.free.label', description: 'domain.projectTypes.free.description' },
  };
}
