import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { parseIssueReference } from './issue-reference.ts';

describe('parseIssueReference', () => {
  itParam(
    'reads "${value.input}"',
    [
      { input: ' #4242 ', defaultRepo: 'acme/app', expected: { source: 'github', repo: 'acme/app', number: 4242 } },
      { input: 'acme/other#12', defaultRepo: 'acme/app', expected: { source: 'github', repo: 'acme/other', number: 12 } },
      { input: 'https://trello.com/c/AbC123xy/1122-some-card', defaultRepo: null, expected: { source: 'trello', cardId: 'AbC123xy' } },
    ],
    ({ input, defaultRepo, expected }) => {
      const reference = parseIssueReference(input, defaultRepo);

      assert.deepEqual(reference, expected);
    },
  );

  it('refuses a text that names no issue, with a translatable error', () => {
    const act = () => parseIssueReference('Refactor the CSV import', 'acme/app');

    assert.throws(act, (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.issues.invalidReference');
  });

  it('refuses a bare number without a default repository, with a translatable error', () => {
    const act = () => parseIssueReference('12', null);

    assert.throws(act, (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.issues.noGithubRemote');
  });
});
