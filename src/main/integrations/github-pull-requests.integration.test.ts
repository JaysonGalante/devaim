import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { type RecordedGhCall, readRecordedGhCalls } from '#test-support/fake-gh-calls.ts';
import { useFakeGhVariables } from '#test-support/fake-release.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { createGithubPullRequests } from './github-pull-requests.ts';

useFakeBinaries();

const query = fs.readFileSync(path.join(import.meta.dirname, 'project-pull-requests.graphql'), 'utf8');
const ANSWERED = {
  number: 7,
  title: 'feat: archive',
  headRefName: 'dev-1',
  baseRefName: 'dev',
  url: 'https://github.com/acme/demo/pull/7',
  isDraft: false,
  reviewDecision: null as string | null,
  state: 'OPEN',
  headRefOid: 'c'.repeat(40),
  createdAt: '2026-01-05T10:00:00Z',
  closedAt: null as string | null,
  headRepository: { nameWithOwner: 'acme/demo' } as { nameWithOwner: string } | null,
  latestOpinionatedReviews: { nodes: [] as Array<{ state: string; isWriter?: boolean }> },
  statusCheckRollup: { state: 'SUCCESS' } as { state: string } | null,
  isInParent: false,
  isMine: true,
  inRepository: undefined as string | undefined,
};

// Has GitHub answer these pull requests, then reads those of the branches.
function findPullRequests(
  pullRequests: Array<Partial<typeof ANSWERED>>,
  { headRepos = ['acme/demo'], branches = ['dev-1'] }: { headRepos?: string[]; branches?: string[] } = {},
) {
  const filePath = path.join(createTemporaryDirectory(), 'pull-requests.json');
  fs.writeFileSync(filePath, JSON.stringify(pullRequests.map((pullRequest) => ({ ...ANSWERED, ...pullRequest }))));
  useFakeGhVariables({ DEVAIM_FAKE_GH_PULL_REQUESTS: filePath });
  return createGithubPullRequests({ query }).findPullRequests({ repo: 'acme/demo', headRepos, branches });
}

const readPullRequests = async (...parameters: Parameters<typeof findPullRequests>) => (await findPullRequests(...parameters)).ofBranches;
const listNumbers = (pullRequests: ReadonlyArray<{ number: number }>) => pullRequests.map(({ number }) => number);

describe('the pull requests of the branches of a project', () => {
  it('come with their checks and their last commit', async () => {
    const { ofBranches } = await createGithubPullRequests({ query }).findPullRequests({
      repo: 'acme/demo',
      headRepos: [],
      branches: ['dev-103-bulk-archive-board-cards'],
    });

    assert.deepEqual(ofBranches, [
      {
        number: 201,
        title: 'Bulk archive: domain and API',
        headRefName: 'dev-103-bulk-archive-board-cards',
        baseRefName: 'dev',
        url: 'https://github.com/acme/demo/pull/201',
        isDraft: false,
        reviewDecision: 'APPROVED',
        state: 'open',
        checks: 'passed',
        headHash: 'a'.repeat(40),
        closedAt: null,
      },
    ]);
  });

  it('are those merged and closed too, the newest first, also when the branch is on a fork', async () => {
    const closedAt = '2026-01-07T12:00:00Z';

    const pullRequests = await readPullRequests([
      { number: 9, state: 'CLOSED', closedAt, createdAt: '2026-01-06T10:00:00Z' },
      { number: 8, state: 'MERGED', closedAt, createdAt: '2026-01-04T10:00:00Z' },
      { number: 5000, isInParent: true },
    ]);

    assert.deepEqual(
      pullRequests.map(({ number, state, closedAt: end }) => ({ number, state, end })),
      [
        { number: 9, state: 'closed', end: closedAt },
        { number: 5000, state: 'open', end: null },
        { number: 8, state: 'merged', end: closedAt },
      ],
    );
  });

  it('are never those of another branch, nor of a branch of the same name in another repository', async () => {
    const elsewhere = { headRepository: { nameWithOwner: 'someone/demo' } };

    const pullRequests = await readPullRequests([
      { number: 9, ...elsewhere },
      { number: 8, headRepository: null },
      { number: 5000, isInParent: true, ...elsewhere },
      { number: 7, headRefName: 'dev-2' },
      { number: 6 },
    ]);

    assert.deepEqual(
      pullRequests.map(({ number }) => number),
      [6],
    );
  });

  itParam(
    'have checks that GitHub says are ${value.state}: ${value.expected}',
    [
      { state: 'SUCCESS', expected: 'passed' },
      { state: 'FAILURE', expected: 'failed' },
      { state: 'ERROR', expected: 'failed' },
      { state: 'PENDING', expected: 'running' },
      { state: 'EXPECTED', expected: 'running' },
      { state: null, expected: null },
    ],
    async ({ state, expected }) => {
      const [pullRequest] = await readPullRequests([{ statusCheckRollup: state === null ? null : { state } }]);

      assert.equal(pullRequest?.checks, expected);
    },
  );

  itParam(
    'have the review that ${value.what}: ${value.expected}',
    [
      { what: 'the repository requires', reviewDecision: 'REVIEW_REQUIRED', reviews: ['APPROVED'], expected: 'REVIEW_REQUIRED' },
      {
        what: 'the last reviews give when none is required',
        reviewDecision: null,
        reviews: ['DISMISSED', 'APPROVED'],
        expected: 'APPROVED',
      },
      {
        what: 'asks for changes, over an approval',
        reviewDecision: null,
        reviews: ['APPROVED', 'CHANGES_REQUESTED'],
        expected: 'CHANGES_REQUESTED',
      },
      { what: 'nobody gave', reviewDecision: null, reviews: [], expected: null },
    ],
    async ({ reviewDecision, reviews, expected }) => {
      const [pullRequest] = await readPullRequests([
        { reviewDecision, latestOpinionatedReviews: { nodes: reviews.map((state) => ({ state })) } },
      ]);

      assert.equal(pullRequest?.reviewDecision, expected);
    },
  );

  it('have no review from someone who cannot write to the repository', async () => {
    const [pullRequest] = await readPullRequests([{ latestOpinionatedReviews: { nodes: [{ state: 'APPROVED', isWriter: false }] } }]);

    assert.equal(pullRequest?.reviewDecision, null);
  });

  it('are found on a fork that is another remote, whatever the case of its name', async () => {
    const onFork = { headRepository: { nameWithOwner: 'Someone/demo' } };

    const pullRequests = await readPullRequests([{ number: 9, ...onFork }], { headRepos: ['acme/demo', 'someone/Demo'] });

    assert.deepEqual(
      pullRequests.map(({ number }) => number),
      [9],
    );
  });

  it('are the newest ones, when there are more than devaim asks for', async () => {
    const many = Array.from({ length: 40 }, (_, index) => ({
      number: index + 1,
      createdAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
    }));

    const pullRequests = await readPullRequests(many);

    assert.deepEqual({ newest: pullRequests[0]?.number, count: pullRequests.length }, { newest: 40, count: 30 });
  });

  it('come for each branch, however many there are, the newest first', async () => {
    const branches = Array.from({ length: 23 }, (_, index) => `dev-${String(index + 1)}`);
    const answered = branches.map((headRefName, index) => ({
      number: index + 1,
      headRefName,
      createdAt: new Date(Date.UTC(2026, 0, (index % 10) + 1)).toISOString(),
    }));

    const pullRequests = await readPullRequests(answered, { branches });

    const inEachRead = [
      listNumbers(pullRequests.slice(0, 10)),
      listNumbers(pullRequests.slice(10, 20)),
      listNumbers(pullRequests.slice(20)),
    ];
    assert.deepEqual(inEachRead, [
      [10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
      [20, 19, 18, 17, 16, 15, 14, 13, 12, 11],
      [23, 22, 21],
    ]);
  });

  it('come with those that the user has open in the repository, or in the one that it is a fork of', async () => {
    const { mine } = await findPullRequests([
      { number: 1, headRefName: 'dev-2' },
      { number: 2, headRefName: 'dev-3', isInParent: true, createdAt: '2026-01-06T10:00:00Z' },
      { number: 3, headRefName: 'dev-4', state: 'MERGED' },
      { number: 4, headRefName: 'dev-5', isMine: false },
      { number: 5, headRefName: 'dev-6', inRepository: 'acme/other' },
      { number: 6, headRefName: 'dev-7', headRepository: { nameWithOwner: 'someone/demo' } },
    ]);

    assert.deepEqual(listNumbers(mine), [2, 1]);
  });

  it('come without their checks when the token cannot read those', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_GH_REFUSED_FIELD: 'statusCheckRollup' });

    const { ofBranches, mine } = await findPullRequests([{ number: 7 }]);

    delete process.env.DEVAIM_FAKE_GH_REFUSED_FIELD;
    const [ofBranch, own] = [ofBranches, mine].map((found) => found.map(({ number, checks }) => ({ number, checks })));
    assert.deepEqual({ ofBranch, own }, { ofBranch: [{ number: 7, checks: null }], own: [{ number: 7, checks: null }] });
  });
});

describe('the last pull requests of many branches', () => {
  const listExtents = (calls: readonly RecordedGhCall[]) =>
    calls.map(({ args }) => args.filter((arg) => /^(limit|hasMine|hasChecks)=/.test(arg)).join(' '));

  // Has GitHub answer these pull requests, then reads the last ones of the branches. Gives the calls of gh too.
  async function readLastPullRequests(pullRequests: Array<Partial<typeof ANSWERED>>, branches: string[]) {
    const directory = createTemporaryDirectory();
    const [filePath, recordPath] = [path.join(directory, 'pull-requests.json'), path.join(directory, 'calls.jsonl')];
    fs.writeFileSync(filePath, JSON.stringify(pullRequests.map((pullRequest) => ({ ...ANSWERED, ...pullRequest }))));
    useFakeGhVariables({ DEVAIM_FAKE_GH_PULL_REQUESTS: filePath, DEVAIM_FAKE_GH_QUERY_RECORD: recordPath });
    const found = await createGithubPullRequests({ query }).findLastPullRequests({ repo: 'acme/demo', headRepos: ['acme/demo'], branches });
    return { found, calls: readRecordedGhCalls(recordPath) };
  }

  it('come with their state, their checks and their review', async () => {
    const { found } = await readLastPullRequests(
      [{ number: 7, statusCheckRollup: { state: 'FAILURE' }, latestOpinionatedReviews: { nodes: [{ state: 'APPROVED' }] } }],
      ['dev-1'],
    );

    assert.deepEqual(
      found.map(({ number, state, checks, reviewDecision }) => ({ number, state, checks, reviewDecision })),
      [{ number: 7, state: 'open', checks: 'failed', reviewDecision: 'APPROVED' }],
    );
  });

  it('are the 5 newest ones of each branch, without the others that the user has open, which GitHub is not asked for', async () => {
    const ofOneBranch = Array.from({ length: 7 }, (_, index) => ({
      number: index + 1,
      createdAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
    }));

    const { found, calls } = await readLastPullRequests([...ofOneBranch, { number: 50, headRefName: 'dev-2' }], ['dev-1', 'dev-3']);

    assert.deepEqual(listNumbers(found), [7, 6, 5, 4, 3]);
    assert.deepEqual(listExtents(calls), ['limit=5 hasMine=false hasChecks=true']);
  });

  it('come although GitHub refuses the pull requests of the user, which are not asked for', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_GH_REFUSED_FIELD: 'viewer' });

    const { found } = await readLastPullRequests([{ number: 7 }], ['dev-1']);

    delete process.env.DEVAIM_FAKE_GH_REFUSED_FIELD;
    assert.deepEqual(listNumbers(found), [7]);
  });

  it('come without their checks when the token cannot read those, from a second read that is as light', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_GH_REFUSED_FIELD: 'statusCheckRollup' });

    const { found, calls } = await readLastPullRequests([{ number: 7 }], ['dev-1']);

    delete process.env.DEVAIM_FAKE_GH_REFUSED_FIELD;
    assert.deepEqual(
      { checks: found.map(({ checks }) => checks), extents: listExtents(calls) },
      { checks: [null], extents: ['limit=5 hasMine=false hasChecks=true', 'limit=5 hasMine=false hasChecks=false'] },
    );
  });

  itParam(
    'take ${value.calls} read for ${value.branches} branches',
    [
      { branches: 10, calls: 1 },
      { branches: 11, calls: 2 },
      { branches: 0, calls: 0 },
    ],
    async ({ branches, calls: expected }) => {
      const names = Array.from({ length: branches }, (_, index) => `dev-${index + 1}`);

      const { found, calls } = await readLastPullRequests(
        names.map((headRefName, index) => ({ number: index + 1, headRefName })),
        names,
      );

      assert.deepEqual({ found: found.length, calls: calls.length }, { found: branches, calls: expected });
    },
  );
});

describe('GitHub that cannot be read', () => {
  itParam(
    'says ${value.what}',
    [
      {
        what: 'where to sign in',
        variables: { DEVAIM_FAKE_GH_SIGNED_OUT: '1' } as Record<string, string>,
        expected: new UserFacingError('errors.github.signedOut'),
      },
      {
        what: 'where to sign in, once the sign-in expired',
        variables: { DEVAIM_FAKE_GH_PULL_REQUESTS_ERROR: 'gh: Bad credentials (HTTP 401)' } as Record<string, string>,
        expected: new UserFacingError('errors.github.signedOut'),
      },
      {
        what: 'its reason',
        variables: { DEVAIM_FAKE_GH_PULL_REQUESTS_ERROR: 'gh: HTTP 502' } as Record<string, string>,
        expected: new Error('gh: HTTP 502'),
      },
      {
        what: 'its reason, when it refuses the pull requests to the account',
        variables: { DEVAIM_FAKE_GH_PULL_REQUESTS_ERROR: 'gh: Forbidden (HTTP 403)' } as Record<string, string>,
        expected: new Error('gh: Forbidden (HTTP 403)'),
      },
      {
        what: 'its reason, when it refuses more than the checks to the token',
        variables: { DEVAIM_FAKE_GH_REFUSED_FIELD: 'pullRequests' } as Record<string, string>,
        expected: new Error('gh: Resource not accessible by personal access token'),
      },
      {
        what: 'that it does not answer, rather than wait',
        variables: { DEVAIM_FAKE_GH_PULL_REQUESTS_HANG: '1' } as Record<string, string>,
        expected: new UserFacingError('errors.github.tooSlow', { seconds: 1 }),
      },
    ],
    async ({ variables, expected }) => {
      Object.assign(process.env, variables);
      const reading = createGithubPullRequests({ query, timeoutMs: 1000 }).findPullRequests({
        repo: 'acme/demo',
        headRepos: [],
        branches: ['dev-103-bulk-archive-board-cards'],
      });

      const error = await reading.then(
        () => null,
        (reason: unknown) => reason,
      );

      for (const name of Object.keys(variables)) delete process.env[name];
      assert.deepEqual(error, expected);
    },
  );
});
