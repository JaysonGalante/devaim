import { describe, expect, it } from 'vitest';
import { renderEnglish } from '#shared/i18n/render-text.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import type { LiveStatus } from './live-status.ts';
import { type StatusPlace, findAction } from './status-action.ts';

const ENDED_AT = '2026-01-05T10:00:00.000Z';
const pullRequest = generateBranchPullRequest();

const worktreePath = '/worktrees/api';

describe('findAction', () => {
  it.each<{ status: LiveStatus; label: string; place: StatusPlace | null }>([
    { status: { kind: 'setup-failed' }, label: 'See the setup', place: { tab: 'setup', item: null } },
    { status: { kind: 'waiting-for-user', since: null, reviewId: null }, label: 'Respond', place: { tab: 'agent', item: null } },
    {
      status: { kind: 'waiting-for-user', since: null, reviewId: 'fresh-review' },
      label: 'Respond',
      place: { tab: 'review', item: 'fresh-review' },
    },
    { status: { kind: 'agent-failed', endedAt: ENDED_AT }, label: 'See the error', place: { tab: 'agent', item: null } },
    {
      status: { kind: 'checks-failed', pullRequest, worktreePath },
      label: 'Review failure',
      place: { tab: 'changes', item: worktreePath },
    },
    {
      status: { kind: 'changes-requested', pullRequest, worktreePath },
      label: 'Read the review',
      place: { tab: 'changes', item: worktreePath },
    },
    { status: { kind: 'fix-to-pick', confidence: 92 }, label: 'Pick a fix', place: { tab: 'dashboard', item: null } },
    { status: { kind: 'open-questions', count: 2 }, label: 'Answer', place: { tab: 'dashboard', item: null } },
    { status: { kind: 'agent-finished', endedAt: ENDED_AT }, label: 'Read the answer', place: { tab: 'agent', item: null } },
    { status: { kind: 'working', since: null, task: null }, label: 'Open', place: null },
    { status: { kind: 'setting-up' }, label: 'Open', place: null },
  ])('gives $label, and where it opens, for $status.kind', ({ status, label, place }) => {
    const action = findAction(status);

    expect(action && { ...action, label: renderEnglish(action.label) }).toEqual({ label, place });
  });

  it.each<LiveStatus>([
    { kind: 'in-review', pullRequest },
    { kind: 'merged', pullRequest, idleSince: null },
    { kind: 'pages-copied', haveLocalChanges: true, idleSince: null },
    { kind: 'idle', idleSince: ENDED_AT },
  ])('gives nothing to do for $kind', (status) => {
    expect(findAction(status)).toBeNull();
  });
});
