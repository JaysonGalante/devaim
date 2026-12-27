import { describe, expect, it } from 'vitest';
import type { BranchPullRequest } from '#shared/contract';
import { renderEnglish } from '#shared/i18n/render-text.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { describeStatus } from './describe-status.ts';
import type { LiveStatus } from './live-status.ts';

const ENDED_AT = '2026-01-05T10:00:00.000Z';
const pullRequest = (fields: Partial<BranchPullRequest> = {}) => ({ pullRequest: generateBranchPullRequest(fields) });

describe('describeStatus', () => {
  it.each<{ status: LiveStatus; words: string; tone: string }>([
    { status: { kind: 'setup-failed' }, words: 'Setup failed', tone: 'danger' },
    { status: { kind: 'waiting-for-user', since: null, reviewId: null }, words: 'Waits for you', tone: 'warning' },
    { status: { kind: 'waiting-for-user', since: null, reviewId: 'fresh-review' }, words: 'A review waits for you', tone: 'warning' },
    { status: { kind: 'agent-failed', endedAt: ENDED_AT }, words: 'Agent failed', tone: 'danger' },
    { status: { kind: 'checks-failed', ...pullRequest({ checks: 'failed' }), worktreePath: null }, words: 'CI failed', tone: 'danger' },
    {
      status: { kind: 'changes-requested', ...pullRequest({ reviewDecision: 'CHANGES_REQUESTED', checks: 'passed' }), worktreePath: null },
      words: 'Changes requested',
      tone: 'danger',
    },
    { status: { kind: 'fix-to-pick', confidence: 92 }, words: 'Investigation done · 92% confidence', tone: 'warning' },
    { status: { kind: 'fix-to-pick', confidence: null }, words: 'Investigation done', tone: 'warning' },
    { status: { kind: 'open-questions', count: 1 }, words: '1 open question', tone: 'warning' },
    { status: { kind: 'open-questions', count: 2 }, words: '2 open questions', tone: 'warning' },
    { status: { kind: 'agent-finished', endedAt: ENDED_AT }, words: 'Agent finished', tone: 'warning' },
    { status: { kind: 'working', since: null, task: null }, words: 'Working', tone: 'success' },
    { status: { kind: 'working', since: null, task: 'investigation' }, words: 'Investigating', tone: 'success' },
    { status: { kind: 'working', since: null, task: 'review' }, words: 'Reviewing', tone: 'success' },
    { status: { kind: 'setting-up' }, words: 'Setting up', tone: 'success' },
    {
      status: { kind: 'in-review', ...pullRequest({ reviewDecision: 'APPROVED', checks: 'running' }) },
      words: 'Approved',
      tone: 'success',
    },
    {
      status: { kind: 'in-review', ...pullRequest({ isDraft: true, reviewDecision: 'APPROVED', checks: 'passed' }) },
      words: 'Draft',
      tone: 'neutral',
    },
    { status: { kind: 'in-review', ...pullRequest({ checks: 'passed' }) }, words: 'In review', tone: 'neutral' },
    { status: { kind: 'in-review', ...pullRequest({ reviewDecision: 'REVIEW_REQUIRED' }) }, words: 'In review', tone: 'neutral' },
    { status: { kind: 'merged', ...pullRequest({ state: 'merged' }), idleSince: null }, words: 'Merged', tone: 'accent' },
    { status: { kind: 'pages-copied', haveLocalChanges: false, idleSince: null }, words: 'Pages synced', tone: 'neutral' },
    { status: { kind: 'pages-copied', haveLocalChanges: true, idleSince: null }, words: 'Local changes', tone: 'neutral' },
    { status: { kind: 'idle', idleSince: ENDED_AT }, words: 'Idle', tone: 'neutral' },
  ])('says $words, in the tone $tone', ({ status, words, tone }) => {
    const { label, tone: given } = describeStatus(status);

    expect({ words: renderEnglish(label), tone: given }).toEqual({ words, tone });
  });
});
