import { describe, expect, it } from 'vitest';
import type { BranchPullRequest, EndedTurn, Project } from '#shared/contract';
import { generateProjectFacts } from '#test-support/generators/project-facts.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { type LiveStatus, type ProjectFacts, findGroup, findLiveStatus, sortByUrgency } from './live-status.ts';

const SINCE = '2026-01-05T10:00:00.000Z';
const APPROVED = generateBranchPullRequest({ reviewDecision: 'APPROVED', checks: 'passed' });
const CHECKS_FAILED = generateBranchPullRequest({ checks: 'failed' });
const REFUSED = generateBranchPullRequest({ reviewDecision: 'CHANGES_REQUESTED' });
const MERGED = generateBranchPullRequest({ state: 'merged' });
const CLOSED = generateBranchPullRequest({ state: 'closed' });

const project = (fields: Partial<ProjectFacts['project']>) => ({ project: { ...generateProjectFacts().project, ...fields } });
const turn = (outcome: EndedTurn['outcome']) => ({ activity: { kind: 'idle', lastTurn: { endedAt: SINCE, outcome } } }) as const;
const buildWorktree = (index: number) => `/worktrees/${String(index)}`;
const pullRequests = (...listed: Array<BranchPullRequest | null>) => ({
  branches: listed.map((pullRequest, index) => ({ pullRequest, worktreePath: buildWorktree(index), commitCount: 1 })),
  hasHadPullRequest: listed.some((pullRequest) => pullRequest !== null),
});
const WAITING = { activity: { kind: 'waiting-for-user', since: SINCE, reviewId: null } } as const;
const WORKING = { activity: { kind: 'working', since: SINCE, reviewId: null } } as const;
const DONE = { investigation: { isDone: true, confidence: 92 } };
const QUESTIONS = { openQuestionCount: 2 };
const PAGES = { pages: { haveLocalChanges: false } };

const statusOf = (...facts: Array<Partial<ProjectFacts>>) =>
  findLiveStatus(facts.reduce<ProjectFacts>((all, more) => ({ ...all, ...more }), generateProjectFacts()));
const kindOf = (...facts: Array<Partial<ProjectFacts>>) => statusOf(...facts).kind;

describe('findLiveStatus', () => {
  it.each<{ facts: Partial<ProjectFacts>; status: LiveStatus }>([
    { facts: project({ status: 'setup-failed' }), status: { kind: 'setup-failed' } },
    { facts: project({ status: 'setting-up' }), status: { kind: 'setting-up' } },
    { facts: WAITING, status: { kind: 'waiting-for-user', since: SINCE, reviewId: null } },
    {
      facts: { activity: { kind: 'waiting-for-user', since: null, reviewId: 'fresh-review' } },
      status: { kind: 'waiting-for-user', since: null, reviewId: 'fresh-review' },
    },
    { facts: WORKING, status: { kind: 'working', since: SINCE, task: null } },
    { facts: turn('failed'), status: { kind: 'agent-failed', endedAt: SINCE } },
    { facts: pullRequests(CHECKS_FAILED), status: { kind: 'checks-failed', pullRequest: CHECKS_FAILED, worktreePath: buildWorktree(0) } },
    { facts: pullRequests(REFUSED), status: { kind: 'changes-requested', pullRequest: REFUSED, worktreePath: buildWorktree(0) } },
    { facts: { ...project({ type: 'bug' }), ...DONE }, status: { kind: 'fix-to-pick', confidence: 92 } },
    { facts: { ...project({ type: 'dri' }), ...QUESTIONS }, status: { kind: 'open-questions', count: 2 } },
    { facts: turn('succeeded'), status: { kind: 'agent-finished', endedAt: SINCE } },
    { facts: pullRequests(APPROVED), status: { kind: 'in-review', pullRequest: APPROVED } },
    { facts: { pages: { haveLocalChanges: true } }, status: { kind: 'pages-copied', haveLocalChanges: true, idleSince: null } },
    { facts: turn('stopped'), status: { kind: 'idle', idleSince: SINCE } },
    { facts: { ...turn('succeeded'), isLastTurnSeen: true }, status: { kind: 'idle', idleSince: SINCE } },
    { facts: { ...turn('failed'), isLastTurnSeen: true }, status: { kind: 'idle', idleSince: SINCE } },
    { facts: { ...PAGES, ...turn('stopped') }, status: { kind: 'pages-copied', haveLocalChanges: false, idleSince: SINCE } },
    { facts: { ...pullRequests(MERGED), ...turn('succeeded') }, status: { kind: 'merged', pullRequest: MERGED, idleSince: SINCE } },
    { facts: { activity: null }, status: { kind: 'idle', idleSince: null } },
    { facts: pullRequests(CLOSED), status: { kind: 'idle', idleSince: null } },
    { facts: pullRequests(MERGED), status: { kind: 'merged', pullRequest: MERGED, idleSince: null } },
  ])('gives $status.kind, with what tells it', ({ facts, status }) => {
    expect(statusOf(facts)).toEqual(status);
  });

  // Each holds with the facts of the next one too.
  it.each([
    { first: WAITING, then: project({ status: 'setup-failed' }), kind: 'waiting-for-user' },
    { first: WAITING, then: project({ status: 'setting-up' }), kind: 'waiting-for-user' },
    { first: WORKING, then: project({ status: 'setup-failed' }), kind: 'working' },
    { first: project({ status: 'setting-up' }), then: WORKING, kind: 'setting-up' },
    { first: pullRequests(MERGED), then: project({ status: 'setup-failed' }), kind: 'merged' },
    { first: project({ status: 'setup-failed' }), then: turn('failed'), kind: 'setup-failed' },
    { first: project({ status: 'setup-failed' }), then: pullRequests(CHECKS_FAILED), kind: 'setup-failed' },
    { first: WAITING, then: pullRequests(MERGED), kind: 'waiting-for-user' },
    { first: WORKING, then: pullRequests(MERGED), kind: 'working' },
    { first: WORKING, then: pullRequests(CHECKS_FAILED), kind: 'working' },
    { first: { ...WORKING, ...project({ type: 'dri' }) }, then: QUESTIONS, kind: 'working' },
    { first: pullRequests(MERGED), then: turn('failed'), kind: 'merged' },
    { first: pullRequests(MERGED), then: { ...project({ type: 'bug' }), ...DONE }, kind: 'merged' },
    { first: pullRequests(MERGED), then: turn('succeeded'), kind: 'merged' },
    { first: turn('failed'), then: pullRequests(CHECKS_FAILED), kind: 'agent-failed' },
    { first: pullRequests({ ...CHECKS_FAILED, reviewDecision: 'CHANGES_REQUESTED' }), then: {}, kind: 'checks-failed' },
    { first: pullRequests(CHECKS_FAILED), then: QUESTIONS, kind: 'checks-failed' },
    { first: { ...project({ type: 'bug' }), ...DONE }, then: turn('succeeded'), kind: 'fix-to-pick' },
    { first: QUESTIONS, then: turn('succeeded'), kind: 'open-questions' },
    { first: QUESTIONS, then: PAGES, kind: 'open-questions' },
    { first: turn('succeeded'), then: pullRequests(APPROVED), kind: 'agent-finished' },
    { first: pullRequests(APPROVED), then: PAGES, kind: 'in-review' },
  ])('gives $kind before what else is true ($#)', ({ first, then, kind }) => {
    expect(kindOf(first, then)).toBe(kind);
  });

  it.each([
    { what: 'an investigation', facts: { ...WORKING, ...project({ type: 'bug' }) }, task: 'investigation' },
    { what: 'a bug whose fix was chosen', facts: { ...WORKING, ...project({ type: 'bug', chosenFixId: 'raise' }) }, task: null },
    { what: 'a bug whose investigation is done', facts: { ...WORKING, ...project({ type: 'bug' }), ...DONE }, task: null },
    {
      what: 'a review of a bug',
      facts: { ...project({ type: 'bug' }), activity: { ...WORKING.activity, reviewId: 'fresh-review' } },
      task: 'review',
    },
  ] as const)('tells that the agent works on $what', ({ facts, task }) => {
    expect(statusOf(facts)).toEqual({ kind: 'working', since: SINCE, task });
  });

  it.each([
    { what: 'was chosen on the dashboard', facts: project({ type: 'bug', chosenFixId: 'raise' }) },
    { what: 'was asked for in a message, as its pull request shows', facts: { ...project({ type: 'bug' }), ...pullRequests(APPROVED) } },
    { what: 'had a pull request that was closed', facts: { ...project({ type: 'bug' }), ...pullRequests(CLOSED) } },
    { what: 'was merged, and the branch went on', facts: { ...project({ type: 'bug' }), hasHadPullRequest: true } },
    { what: 'is for another type of project', facts: project({ type: 'feature' }) },
  ])('has no fix to pick once it $what', ({ facts }) => {
    expect(kindOf(DONE, facts)).not.toBe('fix-to-pick');
  });
});

describe('findLiveStatus, of a project with several branches', () => {
  it('gives the most urgent pull request, with the worktree of its branch', () => {
    expect([
      statusOf(pullRequests(APPROVED, REFUSED, CHECKS_FAILED)),
      statusOf(pullRequests(APPROVED, REFUSED)),
      statusOf(pullRequests(APPROVED, generateBranchPullRequest())),
    ]).toEqual([
      { kind: 'checks-failed', pullRequest: CHECKS_FAILED, worktreePath: buildWorktree(2) },
      { kind: 'changes-requested', pullRequest: REFUSED, worktreePath: buildWorktree(1) },
      { kind: 'in-review', pullRequest: APPROVED },
    ]);
  });

  it.each([
    { what: 'every branch is merged', branches: [MERGED, MERGED], commitCount: 1, kind: 'merged' },
    { what: 'the others have no commit', branches: [MERGED, null], commitCount: 0, kind: 'merged' },
    { what: 'another one has commits without a pull request', branches: [MERGED, null], commitCount: 1, kind: 'idle' },
    { what: 'another one is in review', branches: [MERGED, APPROVED], commitCount: 1, kind: 'in-review' },
    { what: 'another one was closed', branches: [MERGED, CLOSED], commitCount: 1, kind: 'idle' },
  ])('is $kind when $what', ({ branches, commitCount, kind }) => {
    expect(kindOf({ branches: branches.map((pullRequest) => ({ pullRequest, worktreePath: null, commitCount })) })).toBe(kind);
  });
});

describe('the groups', () => {
  const statuses: Record<LiveStatus['kind'], LiveStatus> = {
    'setup-failed': { kind: 'setup-failed' },
    'waiting-for-user': { kind: 'waiting-for-user', since: null, reviewId: null },
    'agent-failed': { kind: 'agent-failed', endedAt: SINCE },
    'checks-failed': { kind: 'checks-failed', pullRequest: CHECKS_FAILED, worktreePath: null },
    'changes-requested': { kind: 'changes-requested', pullRequest: REFUSED, worktreePath: null },
    'fix-to-pick': { kind: 'fix-to-pick', confidence: null },
    'open-questions': { kind: 'open-questions', count: 1 },
    'agent-finished': { kind: 'agent-finished', endedAt: SINCE },
    working: { kind: 'working', since: null, task: null },
    'setting-up': { kind: 'setting-up' },
    'in-review': { kind: 'in-review', pullRequest: APPROVED },
    'pages-copied': { kind: 'pages-copied', haveLocalChanges: false, idleSince: null },
    idle: { kind: 'idle', idleSince: null },
    merged: { kind: 'merged', pullRequest: MERGED, idleSince: null },
  };
  const kindsOf = (group: string) => Object.values(statuses).flatMap((status) => (findGroup(status) === group ? [status.kind] : []));

  it('hold each status once', () => {
    expect({ attention: kindsOf('attention'), working: kindsOf('working'), ready: kindsOf('ready') }).toEqual({
      attention: [
        ...['setup-failed', 'waiting-for-user', 'agent-failed', 'checks-failed', 'changes-requested'],
        ...['fix-to-pick', 'open-questions', 'agent-finished'],
      ],
      working: ['working', 'setting-up'],
      ready: ['in-review', 'pages-copied', 'idle', 'merged'],
    });
  });

  it('come with the most urgent first, and two projects of the same status in the order given', () => {
    const scrambled = [
      ...['merged', 'agent-finished', 'idle', 'open-questions', 'setting-up', 'in-review', 'checks-failed'],
      ...['pages-copied', 'waiting-for-user', 'working', 'fix-to-pick', 'setup-failed', 'changes-requested', 'agent-failed'],
    ] as const;
    const items = [...scrambled.map((kind) => ({ id: 'one', status: statuses[kind] })), { id: 'two', status: statuses['checks-failed'] }];

    const sorted = sortByUrgency(items);

    expect({
      kinds: sorted.filter(({ id }) => id === 'one').map(({ status }) => status.kind),
      sameKind: sorted.filter(({ status }) => status.kind === 'checks-failed').map(({ id }) => id),
    }).toEqual({ kinds: Object.keys(statuses), sameKind: ['one', 'two'] });
  });
});

describe('a project that nothing happened to', () => {
  it.each<Project['type']>(['bug', 'dri', 'feature', 'free'])('is idle, when it is a %s project', (type) => {
    expect(kindOf(project({ type }))).toBe('idle');
  });
});
