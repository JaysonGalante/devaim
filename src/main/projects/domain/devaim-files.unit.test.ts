import assert from 'node:assert/strict';
import { describe } from 'node:test';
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

  itParam(
    'refuses to let the user edit ${value}',
    ['brief.md', '../.git/config', 'reviews/fresh-review.md', 'reviews/functional-review.activity.json'],
    (relativePath) => {
      const act = () => assertEditableByUser(relativePath);

      assert.throws(act);
    },
  );
});

describe('assertReadableByUser', () => {
  itParam('hides ${value}', ['confluence/tree.json', 'reviews/functional-review.published.json'], (relativePath) => {
    const act = () => assertReadableByUser(relativePath);

    assert.throws(act);
  });
});

describe('isWatchedDevaimFile', () => {
  itParam(
    'watches ${value}',
    ['dri-status.json', 'agent-activity.json', 'reviews/fresh-review.md', 'reviews/a11y-check.md', 'reviews/a11y-check.activity.json'],
    (relativePath) => {
      const isWatched = isWatchedDevaimFile(relativePath);

      assert.equal(isWatched, true);
    },
  );
});
