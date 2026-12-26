import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { type IssueReference, isAddress, readIssueReference } from './issue-reference.ts';

describe('readIssueReference', () => {
  itParam<{ value: string; expected: IssueReference }>(
    'reads "${value.value}"',
    [
      {
        value: 'https://github.com/acme/app/issues/4242#issuecomment-1',
        expected: { source: 'github', repo: 'acme/app', number: 4242 },
      },
      { value: ' acme/my.app-2#12 ', expected: { source: 'github', repo: 'acme/my.app-2', number: 12 } },
      { value: ' #4242 ', expected: { source: 'github', repo: null, number: 4242 } },
      { value: '4242', expected: { source: 'github', repo: null, number: 4242 } },
      { value: 'https://trello.com/c/AbC123xy/1122-some-card', expected: { source: 'trello', cardId: 'AbC123xy' } },
      { value: 'http://www.github.com/acme/app/issues/12', expected: { source: 'github', repo: 'acme/app', number: 12 } },
      { value: 'GitHub.com/acme/app/issues/12', expected: { source: 'github', repo: 'acme/app', number: 12 } },
      { value: 'trello.com/c/AbC123xy', expected: { source: 'trello', cardId: 'AbC123xy' } },
    ],
    ({ value, expected }) => {
      const reference = readIssueReference(value);

      assert.deepEqual(reference, expected);
    },
  );

  it('takes any other text for something else, such as a title that ends with a number', () => {
    const texts = [
      ...['', 'Refactor the CSV import', 'auth/oauth2', 'Upgrade to Node 26', '# 12', 'https://github.com/acme/app/pull/12'],
      ...['Follow https://github.com/acme/app/issues/12', 'See https://trello.com/c/AbC123xy'],
    ];

    const references = texts.map(readIssueReference);

    assert.deepEqual(
      references,
      texts.map(() => null),
    );
  });
});

describe('isAddress', () => {
  itParam(
    'tells whether "${value.value}" is an address alone: ${value.expected}',
    [
      { value: ' https://github.com/acme/app/pull/12 ', expected: true },
      { value: 'http://example.com/board', expected: true },
      { value: 'www.example.com', expected: true },
      { value: 'trello.com/b/Board1', expected: true },
      { value: 'github.com/acme', expected: true },
      { value: 'Read https://github.com/acme/app/pull/12', expected: false },
      { value: 'https://github.com/acme/app/pull/12 again', expected: false },
      { value: 'Upgrade example.com', expected: false },
      { value: '', expected: false },
    ],
    ({ value, expected }) => {
      const isAlone = isAddress(value);

      assert.equal(isAlone, expected);
    },
  );
});
