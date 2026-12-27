import { describe, expect, it } from 'vitest';
import type { Language } from '#shared/i18n/languages.ts';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import type { LiveStatus } from '../domain/live-status.ts';
import { describeRow } from './describe-row.ts';

const NOW = Date.parse('2026-01-05T10:00:00.000Z');
const minutesAgo = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();
const pullRequest = (fields: Parameters<typeof generateBranchPullRequest>[0]) => ({ pullRequest: generateBranchPullRequest(fields) });

function describeIn(status: LiveStatus, language: Language = 'en') {
  const render = createTextRenderer(language);
  const { pill, detail } = describeRow(status, language, NOW);
  return [render(pill), detail && render(detail)];
}

describe('describeRow', () => {
  it.each<{ status: LiveStatus; words: [string, string | null] }>([
    { status: { kind: 'working', since: minutesAgo(2), task: 'investigation' }, words: ['Investigating · 2 min', null] },
    { status: { kind: 'working', since: minutesAgo(0.5), task: null }, words: ['Working', null] },
    { status: { kind: 'working', since: null, task: null }, words: ['Working', null] },
    { status: { kind: 'agent-finished', endedAt: minutesAgo(5) }, words: ['Agent finished · 5 min. ago', null] },
    { status: { kind: 'agent-failed', endedAt: minutesAgo(0) }, words: ['Agent failed · just now', null] },
    { status: { kind: 'in-review', ...pullRequest({ reviewDecision: 'APPROVED', checks: 'passed' }) }, words: ['Approved', 'CI passed'] },
    { status: { kind: 'in-review', ...pullRequest({ checks: 'running' }) }, words: ['In review', 'CI running'] },
    { status: { kind: 'in-review', ...pullRequest({ checks: null }) }, words: ['In review', null] },
    {
      status: { kind: 'merged', ...pullRequest({ state: 'merged', checks: 'passed' }), idleSince: minutesAgo(60 * 24) },
      words: ['Merged', 'Idle · yesterday'],
    },
    { status: { kind: 'pages-copied', haveLocalChanges: false, idleSince: minutesAgo(60) }, words: ['Pages synced', 'Idle · 1 hr. ago'] },
    { status: { kind: 'pages-copied', haveLocalChanges: true, idleSince: null }, words: ['Local changes', null] },
    { status: { kind: 'idle', idleSince: minutesAgo(60) }, words: ['Idle', '1 hr. ago'] },
    { status: { kind: 'idle', idleSince: null }, words: ['Idle', null] },
    { status: { kind: 'waiting-for-user', since: minutesAgo(3), reviewId: null }, words: ['Waits for you', null] },
    { status: { kind: 'open-questions', count: 2 }, words: ['2 open questions', null] },
  ])('says $words of $status.kind', ({ status, words }) => {
    expect(describeIn(status)).toEqual(words);
  });

  it('counts the time in the language of the window', () => {
    expect(describeIn({ kind: 'working', since: minutesAgo(2), task: null }, 'fr')).toEqual(['Au travail · 2\u00a0min', null]);
  });
});
