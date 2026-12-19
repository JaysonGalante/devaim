import type { SessionSummary } from '#shared/contract';
import { generateNumber } from './sequence.ts';

// A session of the History, in a folder that is no project's worktree.
export function generateSessionSummary(overrides: Partial<SessionSummary> = {}): SessionSummary {
  const number = generateNumber();
  return {
    id: `ses_${number}`,
    title: `Session ${number}`,
    directory: `/Users/demo/code/project-${number}`,
    updatedAt: '2026-12-19T10:00:00.000Z',
    projectTitle: null,
    ...overrides,
  };
}
