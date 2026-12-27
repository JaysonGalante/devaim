import { describe, expect, it } from 'vitest';
import type { BranchChanges, BranchPullRequest, DiffScope, ProjectType } from '#shared/contract';
import { createTextRenderer } from '#shared/i18n/render-text.ts';
import { generateBranchChanges, generateBranchCommit } from '#test-support/generators/branch-changes.ts';
import { generateChangedFile } from '#test-support/generators/changed-file.ts';
import { generateBranchPullRequest } from '#test-support/generators/pull-request.ts';
import { type PullRequestOffer, canComment, describePullRequest, findPullRequestOffer } from './pull-requests.ts';

const BEFORE = '2026-01-05T10:00:00Z';
const CLOSED_AT = '2026-01-05T12:00:00Z';
const AFTER = '2026-01-05T14:00:00Z';
const [FIRST, SECOND] = [generateBranchCommit({ committedAt: BEFORE }), generateBranchCommit({ committedAt: BEFORE })];
const OPEN = generateBranchPullRequest();
const MERGED = generateBranchPullRequest({ state: 'merged', closedAt: CLOSED_AT, headHash: SECOND.hash });
const CLOSED = generateBranchPullRequest({ state: 'closed', closedAt: CLOSED_AT, headHash: SECOND.hash });
const FILE = generateChangedFile();

function withCommits(...commits: Array<ReturnType<typeof generateBranchCommit>>): BranchChanges {
  return generateBranchChanges({ committed: { files: [FILE], commits, hasOlderCommits: false } });
}

describe('the pull request of a branch', () => {
  it.each<{ what: string; pullRequests: BranchPullRequest[]; changes?: BranchChanges; expected: BranchPullRequest | null }>([
    { what: 'its open one', pullRequests: [OPEN], changes: withCommits(FIRST), expected: OPEN },
    { what: 'its open one, before the changes are read', pullRequests: [OPEN], expected: OPEN },
    { what: 'its open one, over a newer one that is closed', pullRequests: [CLOSED, OPEN], changes: withCommits(FIRST), expected: OPEN },
    {
      what: 'the newest open one',
      pullRequests: [OPEN, generateBranchPullRequest()],
      changes: withCommits(FIRST),
      expected: OPEN,
    },
    { what: 'its last one, once merged', pullRequests: [MERGED, CLOSED], changes: withCommits(FIRST, SECOND), expected: MERGED },
    { what: 'its last one, once closed', pullRequests: [CLOSED, MERGED], changes: withCommits(FIRST, SECOND), expected: CLOSED },
    { what: 'the merged one, once the base branch has its commits', pullRequests: [MERGED], changes: withCommits(), expected: MERGED },
    {
      what: 'the merged one, when files are not committed yet',
      pullRequests: [MERGED],
      changes: { ...withCommits(FIRST, SECOND), uncommitted: [FILE] },
      expected: MERGED,
    },
    {
      what: 'the merged one, whose last commit was made on GitHub',
      pullRequests: [{ ...MERGED, headHash: 'f'.repeat(40) }],
      changes: withCommits(FIRST, SECOND),
      expected: MERGED,
    },
    {
      what: 'no more the merged one, once the branch has a commit after it, even one written before the merge',
      pullRequests: [MERGED],
      changes: withCommits(FIRST, SECOND, generateBranchCommit({ committedAt: BEFORE })),
      expected: null,
    },
    {
      what: 'no more the one whose last commit was made on GitHub, once a commit is newer than the merge',
      pullRequests: [{ ...MERGED, headHash: 'f'.repeat(40) }],
      changes: withCommits(FIRST, generateBranchCommit({ committedAt: AFTER })),
      expected: null,
    },
    {
      what: 'no more the merged one, once an amend wrote its last commit again',
      pullRequests: [MERGED],
      changes: withCommits(FIRST, generateBranchCommit({ authoredAt: BEFORE, committedAt: AFTER })),
      expected: null,
    },
    {
      what: 'the merged one, whatever the time zone of the commits',
      pullRequests: [{ ...MERGED, headHash: 'f'.repeat(40) }],
      changes: withCommits(generateBranchCommit({ committedAt: '2026-01-05T13:00:00+02:00' })),
      expected: MERGED,
    },
    {
      what: 'no more the merged one, whatever the time zone of the commits',
      pullRequests: [{ ...MERGED, headHash: 'f'.repeat(40) }],
      changes: withCommits(generateBranchCommit({ committedAt: '2026-01-05T11:00:00-02:00' })),
      expected: null,
    },
  ])('is $what', ({ pullRequests, changes, expected }) => {
    const offer = findPullRequestOffer(pullRequests, changes, 'feature');

    expect(offer?.kind === 'opened' ? offer.pullRequest.number : offer?.kind).toBe(expected?.number ?? 'missing');
  });

  it.each<{ what: string; changes?: BranchChanges; type?: ProjectType; isOffered: boolean }>([
    { what: 'a commit', changes: withCommits(FIRST), isOffered: true },
    { what: 'a file not committed yet', changes: generateBranchChanges({ uncommitted: [FILE] }), isOffered: true },
    {
      what: 'the files of a merge commit only',
      changes: generateBranchChanges({ committed: { files: [FILE], commits: [], hasOlderCommits: false } }),
      isOffered: true,
    },
    { what: 'no change', changes: generateBranchChanges(), isOffered: false },
    { what: 'no change, and no base branch', changes: generateBranchChanges({ committed: null }), isOffered: false },
    { what: 'changes not read yet', isOffered: false },
    { what: 'a commit, in a DRI project', changes: withCommits(FIRST), type: 'dri', isOffered: false },
  ])('can be opened by the agent for $what: $isOffered', ({ changes, type = 'free', isOffered }) => {
    const offer = findPullRequestOffer([], changes, type);

    expect(offer).toEqual(isOffered ? { kind: 'missing' } : null);
  });

  it('is not known before the changes are read, once merged: the branch may have gone on', () => {
    const offer = findPullRequestOffer([MERGED], undefined, 'feature');

    expect(offer).toBeNull();
  });

  it('shows in a DRI project too, once there is one', () => {
    const offer = findPullRequestOffer([OPEN], withCommits(FIRST), 'dri');

    expect(offer).toEqual({ kind: 'opened', pullRequest: OPEN });
  });
});

describe('a new comment', () => {
  const COMMIT: DiffScope = { kind: 'commit', hash: FIRST.hash };
  const shown = (pullRequest: BranchPullRequest): PullRequestOffer => ({ kind: 'opened', pullRequest });

  it.each<{ what: string; offer: PullRequestOffer | null; expected: boolean[] }>([
    { what: 'without a pull request', offer: { kind: 'missing' }, expected: [true, true, true] },
    { what: 'while GitHub is read', offer: { kind: 'reading' }, expected: [true, true, true] },
    { what: 'when GitHub is not read', offer: null, expected: [true, true, true] },
    { what: 'on an open pull request', offer: shown(OPEN), expected: [true, true, true] },
    { what: 'once it is merged', offer: shown(MERGED), expected: [true, false, false] },
    { what: 'once it is closed', offer: shown(CLOSED), expected: [true, false, false] },
  ])('can be on the lines not committed yet, on those of the branch and on those of a commit, $what: $expected', ({ offer, expected }) => {
    const answers = [{ kind: 'uncommitted' } as const, { kind: 'committed' } as const, COMMIT].map((scope) => canComment(offer, scope));

    expect(answers).toEqual(expected);
  });
});

describe('the states of a pull request', () => {
  const render = createTextRenderer('en');

  it.each<{ pullRequest: Partial<BranchPullRequest>; expected: string[] }>([
    { pullRequest: {}, expected: [] },
    { pullRequest: { checks: 'passed', reviewDecision: 'APPROVED' }, expected: ['CI passed success', 'Approved success'] },
    { pullRequest: { checks: 'failed', reviewDecision: 'CHANGES_REQUESTED' }, expected: ['CI failed danger', 'Changes requested danger'] },
    {
      pullRequest: { isDraft: true, checks: 'running', reviewDecision: 'REVIEW_REQUIRED' },
      expected: ['Draft neutral', 'CI running neutral', 'Review required warning'],
    },
    { pullRequest: { state: 'merged', checks: 'failed', reviewDecision: 'APPROVED' }, expected: ['Merged accent'] },
    { pullRequest: { state: 'closed', isDraft: true, checks: 'passed' }, expected: ['Closed neutral'] },
  ])('are $expected for $pullRequest', ({ pullRequest, expected }) => {
    const states = describePullRequest(generateBranchPullRequest(pullRequest));

    expect(states.map(({ label, tone }) => `${render(label)} ${tone}`)).toEqual(expected);
  });
});
