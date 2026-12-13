import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import { parseIssueReference } from './issue-reference.ts';

describe('parseIssueReference', () => {
  itParam(
    'reads "${value.input}"',
    [
      {
        input: 'https://github.com/acme/platform/issues/92900#issuecomment-1',
        defaultRepo: null,
        expected: { source: 'github', repo: 'acme/platform', number: 92900 },
      },
      { input: ' #92900 ', defaultRepo: 'acme/platform', expected: { source: 'github', repo: 'acme/platform', number: 92900 } },
      { input: 'acme/other#12', defaultRepo: 'acme/platform', expected: { source: 'github', repo: 'acme/other', number: 12 } },
      { input: 'https://trello.com/c/AbC123xy/1122-some-card', defaultRepo: null, expected: { source: 'trello', cardId: 'AbC123xy' } },
    ],
    ({ input, defaultRepo, expected }) => {
      const reference = parseIssueReference(input, defaultRepo);

      assert.deepEqual(reference, expected);
    },
  );

  it('refuses a bare number without a default repository, with a translatable error', () => {
    const act = () => parseIssueReference('12', null);

    assert.throws(
      act,
      (error: unknown) => error instanceof UserFacingError && error.text.key.startsWith('Paste the full GitHub issue URL'),
    );
  });
});
