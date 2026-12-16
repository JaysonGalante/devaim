import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { createGithubCli } from '#main/integrations/github-cli.ts';
import { createTrelloClient } from '#main/integrations/trello-client.ts';
import { UserFacingError } from '#shared/errors.ts';
import { useFakeBinaries } from '#test-support/fake-binaries.ts';
import { SAMPLE_PNG, VALID_TOKEN, startFakeServices } from '#test-support/fake-services.ts';
import { createTestSettings } from '#test-support/fakes.ts';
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
    github: createGithubCli(),
    trello: createTrelloClient(
      () => ({ apiKey: settings.fetch().trelloApiKey, token: settings.fetchSecret('trelloToken') }),
      services.trelloUrl,
    ),
  };
}

describe('fetchIssue', () => {
  it('reads a GitHub issue with its labels and comments', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://github.com/acme/demo/issues/101');

    assert.equal(issue.key, 'acme/demo#101');
    assert.equal(issue.title, 'CSV invite ignores the new users limit');
    assert.deepEqual(issue.labels, ['bug', 's:paths']);
    assert.deepEqual(issue.comments, [{ author: 'alex', createdAt: '2026-12-10T09:00:00Z', body: 'Seen on two customer platforms.' }]);
  });

  it('reads a Trello card with its checklists, its named labels and its comments from the oldest', async () => {
    const dependencies = await setUpIssueSources();

    const issue = await fetchIssue(dependencies, 'https://trello.com/c/Rem1/1-learner-reminders');

    assert.equal(issue.key, 'trello:Rem1');
    assert.deepEqual(issue.labels, ['DRI']);
    assert.match(issue.body, /### Specs\n- \[x\] Rights\n- \[ \] Rate limit/);
    assert.deepEqual(
      issue.comments.map((comment) => comment.body),
      ['First comment', 'Second comment'],
    );
  });

  it('reads Trello card attachments and downloads image attachments with auth', async () => {
    const dependencies = await setUpIssueSources();
    const card = dependencies.services.trelloCards.get('Rem1');
    if (card) {
      card.attachments = [{ id: 'att-1', name: 'mockup.png', mimeType: 'image/png', content: SAMPLE_PNG }];
    }

    const issue = await fetchIssue(dependencies, 'https://trello.com/c/Rem1/1-learner-reminders');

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
      assignedIssues.github.items.map((item) => item.context),
      ['acme/demo #101', 'acme/demo #102', 'acme/demo #103'],
    );
    assert.deepEqual(assignedIssues.trello.items, [
      {
        reference: 'https://trello.com/c/Rem1',
        title: 'Learner reminders by manager',
        context: 'Paths squad',
        updatedAt: '2026-12-12T10:00:00.000Z',
      },
      { reference: 'https://trello.com/c/Old1', title: 'Older card', context: 'Paths squad', updatedAt: '2026-12-01T10:00:00.000Z' },
    ]);
  });

  it('still lists the GitHub issues when Trello fails', async () => {
    const dependencies = await setUpIssueSources();
    dependencies.settings.update({ secrets: { trelloToken: 'wrong-token' } });

    const assignedIssues = await fetchAssignedIssues(dependencies);

    assert.equal(assignedIssues.github.items.length, 3);
    assert.deepEqual(assignedIssues.trello.items, []);
    assert.equal(assignedIssues.trello.error?.key, 'errors.trello.httpError');
  });
});
