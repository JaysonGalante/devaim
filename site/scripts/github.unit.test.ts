import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '../../test/support/it-param.ts';
import { findToken, readIssues } from './github.ts';

const CLOSED = new Set([128]);
const MISSING = new Set([404]);
// GitHub never does this; the build must still not crash on it.
const SILENTLY_MISSING = new Set([410]);

function generateIssueNode(number: number, { withBoard }: { withBoard: boolean }) {
  return {
    number,
    title: `Issue ${String(number)}`,
    url: `https://github.com/JaysonGalante/devaim/issues/${String(number)}`,
    state: CLOSED.has(number) ? 'CLOSED' : 'OPEN',
    stateReason: CLOSED.has(number) ? 'NOT_PLANNED' : null,
    body: `Text\n\n<img alt="Mockup of ${String(number)}" src="https://github.com/user-attachments/assets/${String(number)}" />`,
    labels: { nodes: [{ name: 'enhancement' }, { name: 'P2' }] },
    ...(withBoard
      ? {
          projectItems: {
            nodes: [
              { project: { number: 7 }, fieldValueByName: { name: 'Other board' } },
              { project: { number: 1 }, fieldValueByName: { name: 'On hold' } },
            ],
          },
        }
      : {}),
  };
}

// A GitHub that answers each query with the issues it asks for, as the real one does. A missing issue is null, with
// a NOT_FOUND error whose path names its alias.
function createFakeGithub({
  boardError,
  otherError,
  aliasError,
  refusal,
  status = 200,
}: { boardError?: string; otherError?: string; aliasError?: string; refusal?: string; status?: number } = {}) {
  const queries: string[] = [];
  const fetch = (_url: string | URL | Request, init?: RequestInit) => {
    const { query } = JSON.parse(String(init?.body)) as { query: string };
    queries.push(query);
    const withBoard = query.includes('projectItems');
    if (withBoard && boardError)
      return Promise.resolve(Response.json({ data: null, errors: [{ type: 'FORBIDDEN', message: boardError }] }));
    const numbers = [...query.matchAll(/issue\(number: (\d+)\)/g)].map((match) => Number(match[1]));
    const repository = Object.fromEntries(
      numbers.map((number) => [
        `issue${String(number)}`,
        MISSING.has(number) || SILENTLY_MISSING.has(number) ? null : generateIssueNode(number, { withBoard }),
      ]),
    );
    const errors = numbers
      .filter((number) => MISSING.has(number))
      .map((number) => ({
        type: 'NOT_FOUND',
        path: ['repository', `issue${String(number)}`],
        message: `Could not resolve to an Issue with the number of ${String(number)}.`,
      }));
    if (refusal) return Promise.resolve(Response.json({ message: refusal, documentation_url: 'https://docs.github.com' }, { status }));
    if (aliasError) errors.push({ type: 'FORBIDDEN', path: ['repository', `issue${String(numbers[0])}`], message: aliasError });
    if (otherError) errors.push({ type: 'RATE_LIMITED', path: ['repository'], message: otherError });
    return Promise.resolve(Response.json({ data: { repository }, ...(errors.length > 0 ? { errors } : {}) }, { status }));
  };
  return { fetch: fetch as typeof globalThis.fetch, queries };
}

describe('readIssues', () => {
  it('reads each issue, its status on board 1 and the images of its body', async () => {
    const github = createFakeGithub();

    const result = await readIssues([155, 180], { token: 'token', withBoard: true, fetch: github.fetch });

    assert.equal(github.queries.length, 1);
    assert.match(github.queries[0] ?? '', /labels\(first: 20\)/);
    assert.match(github.queries[0] ?? '', /\bstateReason\b/);
    assert.equal(result.hasBoard, true);
    assert.deepEqual(result.issues[0], {
      number: 155,
      title: 'Issue 155',
      url: 'https://github.com/JaysonGalante/devaim/issues/155',
      state: 'OPEN',
      stateReason: null,
      labels: ['enhancement', 'P2'],
      status: 'On hold',
      images: [{ src: 'https://github.com/user-attachments/assets/155', alt: 'Mockup of 155' }],
    });
  });

  it('reads a closed issue as closed, with its reason', async () => {
    const github = createFakeGithub();

    const result = await readIssues([128], { token: 'token', withBoard: true, fetch: github.fetch });

    assert.deepEqual([result.issues[0]?.state, result.issues[0]?.stateReason], ['CLOSED', 'NOT_PLANNED']);
  });

  it('does not ask for the board without it, as a pull request builds', async () => {
    const github = createFakeGithub({ boardError: 'Resource not accessible by integration' });

    const result = await readIssues([155], { token: 'token', withBoard: false, fetch: github.fetch });

    assert.equal(result.hasBoard, false);
    assert.equal(result.issues[0]?.status, undefined);
    assert.doesNotMatch(github.queries[0] ?? '', /projectItems/);
  });

  itParam(
    'fails when ${value.label}',
    [
      {
        label: 'the token cannot read the board',
        fake: { boardError: 'Resource not accessible by integration' },
        numbers: [155],
        error: /Resource not accessible by integration/,
      },
      {
        label: 'ROADMAP.md names an issue that GitHub does not have',
        fake: {},
        numbers: [155, 404],
        error: /ROADMAP\.md names #404, which is not an issue on GitHub: it does not exist, or it is a pull request/,
      },
      {
        label: 'GitHub sends the data with an error',
        fake: { otherError: 'API rate limit exceeded' },
        numbers: [155],
        error: /API rate limit exceeded/,
      },
      {
        label: 'GitHub refuses an issue, which is not a missing issue',
        fake: { aliasError: 'Resource not accessible by integration' },
        numbers: [155],
        error: /^Error: GitHub answered 200 .*Resource not accessible by integration/,
      },
      {
        label: 'GitHub refuses the token',
        fake: { refusal: 'Bad credentials', status: 401 },
        numbers: [155],
        error: /GitHub answered 401 for the issues of Coming soon: Bad credentials/,
      },
      { label: 'GitHub does not answer with data', fake: { status: 502 }, numbers: [155], error: /GitHub answered 502/ },
      { label: 'GitHub sends neither the issue nor an error', fake: {}, numbers: [410], error: /GitHub sent no issue #410 and no error/ },
    ],
    async ({ fake, numbers, error }) => {
      const github = createFakeGithub(fake);

      const act = readIssues(numbers, { token: 'token', withBoard: true, fetch: github.fetch });

      await assert.rejects(act, error);
    },
  );
});

describe('findToken', () => {
  itParam(
    'takes ${value.expected} first',
    [
      { environment: { BOARD_TOKEN: 'board', GH_TOKEN: 'gh', GITHUB_TOKEN: 'workflow' }, expected: 'board' },
      { environment: { BOARD_TOKEN: '', GH_TOKEN: 'gh', GITHUB_TOKEN: 'workflow' }, expected: 'gh' },
      { environment: { BOARD_TOKEN: '', GITHUB_TOKEN: 'workflow' }, expected: 'workflow' },
      { environment: {}, expected: 'from gh' },
    ],
    ({ environment, expected }) => {
      const token = findToken(environment, () => 'from gh');

      assert.equal(token, expected);
    },
  );

  it('says how to give a token when there is none', () => {
    const act = () =>
      findToken({}, () => {
        throw new Error('gh: not logged in');
      });

    assert.throws(act, /set BOARD_TOKEN or GH_TOKEN, or sign in with gh auth login/);
  });
});
