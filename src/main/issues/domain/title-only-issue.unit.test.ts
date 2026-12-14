import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { buildTitleOnlyIssue } from './title-only-issue.ts';

describe('buildTitleOnlyIssue', () => {
  it('builds an issue with no source from the trimmed title', () => {
    const issue = buildTitleOnlyIssue('  Spike on the cache layer ');

    assert.deepEqual(issue, {
      source: 'none',
      key: '',
      number: null,
      title: 'Spike on the cache layer',
      url: '',
      labels: [],
      body: '',
      comments: [],
    });
  });

  it('refuses a blank title', () => {
    const act = () => buildTitleOnlyIssue('   ');

    assert.throws(act, (error: unknown) => error instanceof UserFacingError && error.text.key === 'Enter a title for the project.');
  });
});
