import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { isReviewWorking } from './review-activity.ts';

describe('isReviewWorking', () => {
  itParam(
    'is ${value.expected} for ${value.label}',
    [
      { label: 'a review whose agent works', content: '{"isWorking":true,"owner":42}', expected: true },
      { label: 'a review whose agent has finished', content: '{"isWorking":false,"owner":42}', expected: false },
      { label: 'a file not read yet', content: undefined, expected: true },
      { label: 'a file that does not exist', content: null, expected: true },
      { label: 'a file that cannot be read', content: '{"isWorking":', expected: true },
      { label: 'a file that says nothing of it', content: '{}', expected: true },
    ],
    ({ content, expected }) => {
      const isWorking = isReviewWorking(content);

      assert.equal(isWorking, expected);
    },
  );
});
