import type { AssignedIssues, AssignedItem } from '#shared/contract';
import { generateNumber } from './sequence.ts';

// An issue assigned to the user, as GitHub gives it.
export function generateAssignedItem(overrides: Partial<AssignedItem> = {}): AssignedItem {
  const number = generateNumber();
  return {
    reference: `https://github.com/acme/demo/issues/${number}`,
    title: `Issue ${number}`,
    context: `acme/demo #${number}`,
    labels: [],
    updatedAt: '2026-12-10T10:00:00.000Z',
    ...overrides,
  };
}

export function generateAssignedIssues(
  overrides: { github?: Partial<AssignedIssues['github']>; trello?: Partial<AssignedIssues['trello']> } = {},
): AssignedIssues {
  return { github: { items: [], error: null, ...overrides.github }, trello: { items: [], error: null, ...overrides.trello } };
}
