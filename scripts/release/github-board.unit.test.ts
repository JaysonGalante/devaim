import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ReleaseOption } from './board.ts';
import { createGithubBoard } from './github-board.ts';

const REPOSITORY = 'JaysonGalante/devaim';
const PROJECT = {
  id: 'board',
  field: { id: 'release-field', options: [{ id: 'waiting', name: 'Not released yet', color: 'YELLOW', description: '' }] },
};

interface SentRequest {
  query: string;
  variables: Record<string, unknown>;
  authorization: string | null;
}

// Keeps only the fields the query asks for, as GitHub does: a field dropped from a query is missing from its answer.
// Arguments and variables are not fields: `fieldValueByName(name: ...)` does not ask for `name`.
function keepAskedFields(value: unknown, query: string): unknown {
  return keepFields(value, query.replace(/\([^()]*\)/g, '').replace(/\$\w+/g, ''));
}

function keepFields(value: unknown, fields: string): unknown {
  if (Array.isArray(value)) return value.map((item) => keepFields(item, fields));
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => new RegExp(`\\b${key}\\b`).test(fields))
      .map(([key, field]) => [key, keepFields(field, fields)]),
  );
}

// A GraphQL endpoint that answers each request with the next answer whose key the query holds, and records the requests.
// It refuses a variable that the query does not both declare and use.
function createFakeGithub(answers: Array<[string, unknown]>, { status = 200 }: { status?: number } = {}) {
  const requests: SentRequest[] = [];
  const pending = [...answers];
  const fetch: typeof globalThis.fetch = (_url, init) => {
    const { query, variables } = JSON.parse(String(init?.body)) as { query: string; variables: Record<string, unknown> };
    requests.push({ query, variables, authorization: new Headers(init?.headers).get('authorization') });
    const index = pending.findIndex(([key]) => query.includes(key));
    if (index === -1) throw new Error(`No answer for ${query}`);
    for (const name of Object.keys(variables)) {
      if ((query.match(new RegExp(`\\$${name}\\b`, 'g')) ?? []).length < 2) throw new Error(`The query does not declare and use $${name}.`);
    }
    const [[, answer]] = pending.splice(index, 1) as [[string, { data?: unknown }]];
    const asked = answer.data ? { ...answer, data: keepAskedFields(answer.data, query) } : answer;
    return Promise.resolve(new Response(JSON.stringify(asked), { status }));
  };
  return {
    requests,
    board: createGithubBoard({ token: 'secret', repository: REPOSITORY, owner: 'JaysonGalante', projectNumber: 1, fetch }),
  };
}

function projectAnswer(project: unknown = PROJECT) {
  return ['repositoryOwner', { data: { repositoryOwner: { projectV2: project } } }] as [string, unknown];
}

function itemsPage(nodes: unknown[], endCursor: string | null) {
  return ['items(first', { data: { node: { items: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } } } }] as [
    string,
    unknown,
  ];
}

function issueItem(number: number, release: string | null, repository = REPOSITORY) {
  return {
    id: `item-${String(number)}`,
    fieldValueByName: release ? { name: release } : null,
    content: {
      number,
      state: 'CLOSED',
      stateReason: 'COMPLETED',
      closedAt: '2026-12-20T18:04:06Z',
      repository: { nameWithOwner: repository },
    },
  };
}

describe('createGithubBoard', () => {
  it('sends the token, and reads the Release field of the board', async () => {
    const { board, requests } = createFakeGithub([projectAnswer()]);

    const field = await board.fetchReleaseField();

    assert.deepEqual(field, PROJECT.field);
    assert.deepEqual(requests[0]?.variables, { owner: 'JaysonGalante', number: 1 });
    assert.match(requests[0]?.query ?? '', /field\(name: "Release"\)/, 'the options of the Release field, not of Status');
    assert.equal(requests[0]?.authorization, 'bearer secret');
  });

  it('says when the token cannot see the board', async () => {
    const { board } = createFakeGithub([projectAnswer(null)]);

    const act = board.fetchReleaseField();

    await assert.rejects(act, { message: 'The board 1 of JaysonGalante is not found, or the token cannot read it.' });
  });

  it('says when the board has no Release field', async () => {
    const { board } = createFakeGithub([projectAnswer({ id: 'board', field: null })]);

    const act = board.fetchReleaseField();

    await assert.rejects(act, { message: 'The board has no single-select field Release.' });
  });

  it('reads every page of the board, and keeps only the issues of the repository', async () => {
    const { board, requests } = createFakeGithub([
      projectAnswer(),
      itemsPage([issueItem(1, '0.2.0'), { id: 'draft', fieldValueByName: null, content: {} }], 'page-2'),
      itemsPage([issueItem(2, null, 'someone/devaim'), issueItem(3, 'Not released yet')], null),
    ]);

    const issues = await board.listIssues();

    assert.deepEqual(issues, [
      { itemId: 'item-1', number: 1, state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-12-20T18:04:06Z', release: '0.2.0' },
      {
        itemId: 'item-3',
        number: 3,
        state: 'CLOSED',
        stateReason: 'COMPLETED',
        closedAt: '2026-12-20T18:04:06Z',
        release: 'Not released yet',
      },
    ]);
    assert.deepEqual(
      requests.slice(1).map(({ variables }) => variables.cursor),
      [null, 'page-2'],
    );
    assert.match(requests[1]?.query ?? '', /fieldValueByName\(name: "Release"\)/, 'the release of each item, not its status');
  });

  it('finds an issue through its item on this board', async () => {
    const { board, requests } = createFakeGithub([
      projectAnswer(),
      [
        'issue(number',
        {
          data: {
            repository: {
              issue: {
                number: 221,
                state: 'OPEN',
                stateReason: 'REOPENED',
                closedAt: null,
                projectItems: {
                  nodes: [
                    { id: 'elsewhere', project: { id: 'another-board' }, fieldValueByName: { name: '0.6.0' } },
                    { id: 'here', project: { id: 'board' }, fieldValueByName: {} },
                  ],
                },
              },
            },
          },
        },
      ],
    ]);

    const issue = await board.findIssue(221);

    assert.deepEqual(issue, { itemId: 'here', number: 221, state: 'OPEN', stateReason: 'REOPENED', closedAt: null, release: null });
    assert.deepEqual(requests[1]?.variables, { owner: 'JaysonGalante', name: 'devaim', number: 221 });
    assert.match(
      requests[1]?.query ?? '',
      /projectItems\(first: \d+, includeArchived: false\)/,
      'an archived item is off the board, as in listIssues',
    );
  });

  it('gives no issue when it is not on this board', async () => {
    const { board } = createFakeGithub([
      projectAnswer(),
      [
        'issue(number',
        {
          data: {
            repository: { issue: { number: 35, state: 'CLOSED', stateReason: 'NOT_PLANNED', closedAt: null, projectItems: { nodes: [] } } },
          },
        },
      ],
    ]);

    const issue = await board.findIssue(35);

    assert.equal(issue, null);
  });

  it('sends the options with their ID, so the issues keep their release', async () => {
    const options: ReleaseOption[] = [PROJECT.field.options[0]!, { name: '0.7.0', color: 'GREEN', description: 'Released on 2026-12-21' }];
    const saved = [options[0], { ...options[1], id: 'seven' }];
    const { board, requests } = createFakeGithub([
      ['updateProjectV2Field', { data: { updateProjectV2Field: { projectV2Field: { options: saved } } } }],
    ]);

    const result = await board.replaceReleaseOptions('release-field', options);

    assert.deepEqual(result, saved);
    assert.deepEqual(requests[0]?.variables, { fieldId: 'release-field', options });
  });

  it('sets and clears the release of an item of the board', async () => {
    const { board, requests } = createFakeGithub([
      projectAnswer(),
      ['updateProjectV2ItemFieldValue', { data: { updateProjectV2ItemFieldValue: { projectV2Item: { id: 'item-1' } } } }],
      ['clearProjectV2ItemFieldValue', { data: { clearProjectV2ItemFieldValue: { projectV2Item: { id: 'item-2' } } } }],
    ]);

    await board.setRelease('item-1', 'release-field', 'seven');
    await board.clearRelease('item-2', 'release-field');

    assert.deepEqual(
      requests.slice(1).map(({ variables }) => variables),
      [
        { projectId: 'board', itemId: 'item-1', fieldId: 'release-field', optionId: 'seven' },
        { projectId: 'board', itemId: 'item-2', fieldId: 'release-field' },
      ],
    );
  });

  it('lists the published releases of every page, with the date of the commit they ship, without the drafts', async () => {
    const page = (nodes: unknown[], endCursor: string | null) =>
      ['releases(first', { data: { repository: { releases: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } } } }] as [
        string,
        unknown,
      ];
    const { board, requests } = createFakeGithub([
      page(
        [
          { tagName: 'v0.7.0', isDraft: true, tagCommit: { committedDate: '2026-12-21T06:20:00Z' } },
          { tagName: 'v0.6.1', isDraft: false, tagCommit: null },
          { tagName: 'v0.6.0', isDraft: false, tagCommit: { committedDate: '2026-12-17T12:49:00Z' } },
        ],
        'page-2',
      ),
      page([{ tagName: 'v0.5.0', isDraft: false, tagCommit: { committedDate: '2026-12-16T16:59:07Z' } }], null),
    ]);

    const releases = await board.listReleases();

    assert.deepEqual(releases, [
      { tag: 'v0.6.0', releasedAt: '2026-12-17T12:49:00Z' },
      { tag: 'v0.5.0', releasedAt: '2026-12-16T16:59:07Z' },
    ]);
    assert.deepEqual(
      requests.map(({ variables }) => variables.cursor),
      [null, 'page-2'],
    );
    assert.match(
      requests[0]?.query ?? '',
      /tagCommit \{ committedDate \}/,
      'the date the released commit reached main, not when its author wrote it',
    );
  });

  it('says what GitHub answered when it refuses the token', async () => {
    const { board } = createFakeGithub([['releases(first', { message: 'Bad credentials' }]], { status: 401 });

    const act = board.listReleases();

    await assert.rejects(act, { message: 'GitHub answered 401: {"message":"Bad credentials"}' });
  });

  it('fails when GitHub refuses part of a request, even with the data of the rest', async () => {
    const { board } = createFakeGithub([
      [
        'releases(first',
        { data: { repository: { releases: { nodes: [] } } }, errors: [{ message: 'Resource not accessible by personal access token.' }] },
      ],
    ]);

    const act = board.listReleases();

    await assert.rejects(act, { message: 'GitHub refused the request: Resource not accessible by personal access token.' });
  });

  it('says what GitHub refused in a request', async () => {
    const { board } = createFakeGithub([
      ['releases(first', { data: null, errors: [{ message: 'Your token has not been granted the required scopes.' }] }],
    ]);

    const act = board.listReleases();

    await assert.rejects(act, { message: 'GitHub refused the request: Your token has not been granted the required scopes.' });
  });
});
