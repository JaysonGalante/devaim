import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { capitalize } from './capitalize.ts';

describe('capitalize', () => {
  itParam(
    'gives $value with its first letter in capitals',
    [
      { value: 'xhigh', expected: 'Xhigh' },
      { value: 'max', expected: 'Max' },
      { value: 'Pro', expected: 'Pro' },
      { value: '', expected: '' },
    ],
    ({ value, expected }) => {
      assert.equal(capitalize(value), expected);
    },
  );
});
