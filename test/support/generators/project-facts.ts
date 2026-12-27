import type { ProjectFacts } from '#renderer/overview/domain/live-status.ts';

// What devaim knows of a feature project that is ready, whose agent never ran, without a pull request.
export function generateProjectFacts(overrides: Partial<ProjectFacts> = {}): ProjectFacts {
  return {
    project: { type: 'feature', status: 'ready', chosenFixId: null },
    activity: { kind: 'idle', lastTurn: null },
    isLastTurnSeen: false,
    branches: [{ pullRequest: null, worktreePath: '/worktrees/own', commitCount: 0 }],
    hasHadPullRequest: false,
    investigation: null,
    openQuestionCount: 0,
    pages: null,
    ...overrides,
  };
}
