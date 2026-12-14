import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { assertEditableByUser, assertReadableByUser, isWatchedDevaimFile } from './devaim-files.ts';

describe('assertEditableByUser', () => {
  itParam(
    'lets the user edit ${value}',
    ['investigation.md', 'confluence/pages/123.md', 'reviews/functional-review.md'],
    (relativePath) => {
      const act = () => assertEditableByUser(relativePath);

      assert.doesNotThrow(act);
    },
  );

  itParam('refuses to let the user edit ${value}', ['brief.md', '../.git/config', 'reviews/fresh-review.md'], (relativePath) => {
    const act = () => assertEditableByUser(relativePath);

    assert.throws(act);
  });
});

describe('assertReadableByUser', () => {
  it('hides the Confluence tree file', () => {
    const act = () => assertReadableByUser('confluence/tree.json');

    assert.throws(act);
  });
});

describe('isWatchedDevaimFile', () => {
  itParam('watches ${value}', ['dri-status.json', 'reviews/fresh-review.md', 'reviews/a11y-check.md'], (relativePath) => {
    const isWatched = isWatchedDevaimFile(relativePath);

    assert.equal(isWatched, true);
  });
});
