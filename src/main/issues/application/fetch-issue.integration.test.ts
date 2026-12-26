import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { createGithubCli } from '#main/integrations/github-cli.ts';
import { createTrelloClient } from '#main/integrations/trello-client.ts';
import { UserFacingError } from '#shared/errors.ts';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { useFakeGhVariables } from '#test-support/fake-release.ts';
import { SAMPLE_PNG, VALID_TOKEN, startFakeServices } from '#test-support/fake-services.ts';
import { createTestSettings, refuseNetwork } from '#test-support/fakes.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { fetchAssignedIssues, fetchIssue } from './fetch-issue.ts';

useFakeBinaries();

async function setUpIssueSources() {
  const services = await startFakeServices();
  after(() => services.close());
  const settings = createTestSettings(createTemporaryDirectory(), { trelloApiKey: 'key', secrets: { trelloToken: VALID_TOKEN } });
  return {
    services,
    settings,
    github: createGithubCli({ fetchUrl: refuseNetwork }),
    trello: createTrelloClient(
      () => ({ apiKey: settings.fetch().trelloApiKey, token: settings.fetchSecret('trelloToken') }),
      services.trelloUrl,
    ),
  };
}

function useEmptyPath(): void {
  const { PATH } = process.env;
  process.env.PATH = createTemporaryDirectory();
  after(() => {
    process.env.PATH = PATH;
  });
}

describe('fetchIssue', () => {
  it('reads a GitHub issue with its labels and comments', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/101');

    assert.equal(issue.key, 'acme/demo#101');
    assert.equal(issue.title, 'CSV import ignores the row limit');
    assert.deepEqual(issue.labels, ['bug', 's:import']);
    assert.deepEqual(issue.comments, [{ author: 'alex', createdAt: '2026-12-10T09:00:00Z', body: 'Seen on two customer platforms.' }]);
  });

  it('reads the facts of a GitHub issue', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/101');

    assert.deepEqual(issue.facts, {
      type: 'Bug',
      state: 'open',
      author: 'sam',
      assignees: ['alex', 'kim'],
      milestone: 'December release',
      createdAt: '2026-12-09T15:30:00Z',
      updatedAt: '2026-12-10T09:00:00Z',
    });
  });

  it('reads why a GitHub issue was closed, and leaves out the facts it does not have', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/104');

    assert.deepEqual(issue.facts, {
      state: 'closed',
      closedReason: 'not planned',
      author: 'kim',
      createdAt: '2026-12-01T08:00:00Z',
      updatedAt: '2026-12-02T10:15:00Z',
    });
  });

  it('reads the parent, the sub-issues, the blocking issues and the linked pull requests of a GitHub issue', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/101');

    assert.deepEqual(issue.relations, {
      needsNewerGh: false,
      readError: null,
      parent: { number: 90, title: 'Invite users from a CSV file', state: 'open', url: 'https://github.com/acme/demo/issues/90' },
      subIssues: {
        issues: [
          {
            number: 105,
            title: 'Count the users of the CSV before the invite',
            state: 'closed',
            url: 'https://github.com/acme/demo/issues/105',
          },
          { number: 106, title: 'Show the limit in the invite dialog', state: 'open', url: 'https://github.com/acme/demo/issues/106' },
        ],
        totalCount: 2,
      },
      blockedBy: {
        issues: [
          { number: 88, title: 'Read the user limit of the platform', state: 'open', url: 'https://github.com/acme/demo/issues/88' },
        ],
        totalCount: 1,
      },
      blocking: { issues: [], totalCount: 0 },
      pullRequests: [{ reference: 'acme/demo#120', url: 'https://github.com/acme/demo/pull/120' }],
    });
  });

  it('reads no relation of a GitHub issue that has none', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/104');

    assert.deepEqual(issue.relations, {
      needsNewerGh: false,
      readError: null,
      parent: null,
      subIssues: { issues: [], totalCount: 0 },
      blockedBy: { issues: [], totalCount: 0 },
      blocking: { issues: [], totalCount: 0 },
      pullRequests: [],
    });
  });

  it('asks an older gh again for the fields it knows, and reads the issue without the others', async () => {
    useFakeGhVariables({
      DEVAIM_FAKE_GH_KNOWN_ISSUE_FIELDS: 'assignees,author,body,comments,createdAt,labels,milestone,number,state,title,updatedAt,url',
    });
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/104');

    assert.equal(issue.title, 'Export the members of a board as CSV');
    assert.deepEqual(issue.facts, { state: 'closed', author: 'kim', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-02T10:15:00Z' });
    assert.deepEqual(issue.relations, {
      needsNewerGh: true,
      readError: null,
      parent: null,
      subIssues: { issues: [], totalCount: 0 },
      blockedBy: { issues: [], totalCount: 0 },
      blocking: { issues: [], totalCount: 0 },
      pullRequests: [],
    });
  });

  it('reads the linked pull requests with a gh that knows them but not the other relations', async () => {
    useFakeGhVariables({
      DEVAIM_FAKE_GH_KNOWN_ISSUE_FIELDS:
        'assignees,author,body,closedByPullRequestsReferences,comments,createdAt,labels,milestone,number,state,stateReason,title,updatedAt,url',
    });
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/101');

    assert.equal(issue.facts?.type, undefined);
    assert.deepEqual(issue.relations, {
      needsNewerGh: true,
      readError: null,
      parent: null,
      subIssues: { issues: [], totalCount: 0 },
      blockedBy: { issues: [], totalCount: 0 },
      blocking: { issues: [], totalCount: 0 },
      pullRequests: [{ reference: 'acme/demo#120', url: 'https://github.com/acme/demo/pull/120' }],
    });
  });

  it('reads the issue as before, and says what gh answered, when gh fails on a field it knows', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_GH_REFUSED_ISSUE_FIELD: 'closedByPullRequestsReferences' });
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/101');

    assert.equal(issue.title, 'CSV import ignores the row limit');
    assert.deepEqual(issue.labels, ['bug', 's:import']);
    assert.equal(issue.comments.length, 1);
    assert.deepEqual(issue.facts, {});
    assert.deepEqual(issue.relations, {
      needsNewerGh: false,
      readError: 'GraphQL: Resource not accessible by personal access token (repository.issue.closedByPullRequestsReferences)',
      parent: null,
      subIssues: { issues: [], totalCount: 0 },
      blockedBy: { issues: [], totalCount: 0 },
      blocking: { issues: [], totalCount: 0 },
      pullRequests: [],
    });
  });

  it('shows the gh error of an issue it cannot read', async () => {
    const dependencies = await setUpIssueSources();

    const act = () => fetchIssue(dependencies, 'https://github.com/acme/demo/issues/999');

    await assert.rejects(act, /issue-999\.json/);
  });

  it('shows the error of the last gh call when it cannot read the issue even as before', async () => {
    useFakeGhVariables({ DEVAIM_FAKE_GH_REFUSED_ISSUE_FIELD: 'closedByPullRequestsReferences' });
    const dependencies = await setUpIssueSources();

    const act = () => fetchIssue(dependencies, 'https://github.com/acme/demo/issues/999');

    await assert.rejects(
      act,
      (error: unknown) => error instanceof Error && /issue-999\.json/.test(error.message) && !/Resource not accessible/.test(error.message),
    );
  });

  it('gives no reason for an issue that is open again', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/102');

    assert.deepEqual(issue.facts, { state: 'open' });
  });

  it('reads a Trello card with its checklists, its named labels and its comments from the oldest', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://trello.com/c/Rem1/1-weekly-reminders');

    assert.equal(issue.key, 'trello:Rem1');
    assert.deepEqual(issue.labels, ['DRI']);
    assert.match(issue.body, /### Specs\n- \[x\] Rights\n- \[ \] Rate limit/);
    assert.deepEqual(
      issue.comments.map((comment) => comment.body),
      ['First comment', 'Second comment'],
    );
  });

  it('reads the list, the members and the due date of a Trello card', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://trello.com/c/Rem1/1-weekly-reminders');

    assert.deepEqual(issue.facts, { list: 'In progress', members: ['Al', 'Bea'], due: { at: '2026-12-20T17:00:00.000Z', isDone: false } });
  });

  it('reads a due date marked done, and leaves out the facts a Trello card does not have', async () => {
    const dependencies = await setUpIssueSources();
    dependencies.services.trelloCards.set('Bare1', {
      name: 'Bare card',
      desc: '',
      url: 'https://trello.com/c/Bare1/2-bare-card',
      labels: [],
      due: '2026-12-01T09:00:00.000Z',
      dueComplete: true,
      list: { name: 'Done' },
      checklists: [],
      actions: [],
    });

    const issue = await fetchIssue(dependencies, 'https://trello.com/c/Bare1');

    assert.deepEqual(issue.facts, { list: 'Done', due: { at: '2026-12-01T09:00:00.000Z', isDone: true } });
  });

  itParam(
    'reads every one of the ${value.count} comments of a Trello card, from the oldest',
    [{ count: 999 }, { count: 1000 }, { count: 1001 }, { count: 2345 }],
    async ({ count }) => {
      const dependencies = await setUpIssueSources();
      const card = dependencies.services.trelloCards.get('Rem1');
      assert.ok(card);
      card.actions = Array.from({ length: count }, (_, index) => ({
        id: `comment-${count - index}`,
        memberCreator: { fullName: 'Al' },
        date: '2026-12-10',
        data: { text: `Comment ${count - index}` },
      }));

      const issue = await fetchIssue(dependencies, 'https://trello.com/c/Rem1');

      assert.deepEqual(
        issue.comments.map((comment) => comment.body),
        Array.from({ length: count }, (_, index) => `Comment ${index + 1}`),
      );
    },
  );

  it('stops reading the comments of a Trello card when a page brings no new one', async () => {
    const dependencies = await setUpIssueSources();
    const card = dependencies.services.trelloCards.get('Rem1');
    assert.ok(card);
    card.ignoresBefore = true;
    card.actions = Array.from({ length: 1500 }, (_, index) => ({
      id: `comment-${1500 - index}`,
      memberCreator: { fullName: 'Al' },
      date: '2026-12-10',
      data: { text: `Comment ${1500 - index}` },
    }));

    const issue = await fetchIssue(dependencies, 'https://trello.com/c/Rem1');

    assert.deepEqual(
      issue.comments.map((comment) => comment.body),
      Array.from({ length: 1000 }, (_, index) => `Comment ${index + 501}`),
    );
  });

  it('reads Trello card attachments and downloads image attachments with auth', async () => {
    const dependencies = await setUpIssueSources();
    const card = dependencies.services.trelloCards.get('Rem1');
    if (card) {
      card.attachments = [{ id: 'att-1', name: 'mockup.png', mimeType: 'image/png', content: SAMPLE_PNG }];
    }

    const issue = await fetchIssue(dependencies, 'https://trello.com/c/Rem1/1-weekly-reminders');

    assert.equal(issue.attachments?.length, 1);
    assert.equal(issue.attachments?.[0]?.name, 'mockup.png');
    assert.equal(issue.attachments?.[0]?.isImage, true);
    const bytes = await dependencies.trello.downloadAttachment(issue.attachments?.[0]?.url ?? '');
    assert.deepEqual(bytes, SAMPLE_PNG);
  });

  it('shows the Trello answer when the token is wrong', async () => {
    const dependencies = await setUpIssueSources();
    dependencies.settings.update({ secrets: { trelloToken: 'wrong-token' } });

    const act = () => fetchIssue(dependencies, 'https://trello.com/c/Rem1');

    await assert.rejects(act, (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.trello.httpError');
  });
});

describe('fetchAssignedIssues', () => {
  it('lists the GitHub issues and the Trello cards assigned to the user, the latest first', async () => {
    const dependencies = await setUpIssueSources();

    const assignedIssues = await fetchAssignedIssues(dependencies);

    assert.deepEqual(
      assignedIssues.github.items.map(({ context, labels }) => ({ context, labels })),
      [
        { context: 'acme/demo #101', labels: ['bug', 's:import'] },
        { context: 'acme/demo #102', labels: ['DRI'] },
        { context: 'acme/demo #103', labels: ['feature'] },
      ],
    );
    assert.deepEqual(assignedIssues.trello.items, [
      {
        reference: 'https://trello.com/c/Rem1',
        title: 'Weekly reminders by team lead',
        context: 'Boards squad',
        labels: ['DRI'],
        updatedAt: '2026-12-12T10:00:00.000Z',
      },
      {
        reference: 'https://trello.com/c/Old1',
        title: 'Older card',
        context: 'Boards squad',
        labels: [],
        updatedAt: '2026-12-01T10:00:00.000Z',
      },
    ]);
  });

  itParam(
    'says that GitHub is not connected when gh is ${value.reason}, and still lists the Trello cards',
    [
      { reason: 'signed out', useGh: () => useFakeGhVariables({ DEVAIM_FAKE_GH_SIGNED_OUT: '1' }) },
      { reason: 'not installed', useGh: () => useEmptyPath() },
    ],
    async ({ useGh }) => {
      const dependencies = await setUpIssueSources();
      useGh();

      const assignedIssues = await fetchAssignedIssues(dependencies);

      assert.deepEqual(assignedIssues.github, { items: [], error: { key: 'errors.github.notConnected', params: {} } });
      assert.equal(assignedIssues.trello.items.length, 2);
    },
  );

  it('still lists the GitHub issues when Trello fails', async () => {
    const dependencies = await setUpIssueSources();
    dependencies.settings.update({ secrets: { trelloToken: 'wrong-token' } });

    const assignedIssues = await fetchAssignedIssues(dependencies);

    assert.equal(assignedIssues.github.items.length, 3);
    assert.deepEqual(assignedIssues.trello.items, []);
    assert.equal(assignedIssues.trello.error?.key, 'errors.trello.httpError');
  });
});
