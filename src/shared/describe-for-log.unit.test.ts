import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { describeForLog } from './describe-for-log.ts';
import { UserFacingError } from './errors.ts';

describe('describeForLog', () => {
  itParam(
    'gives a simple value as it is, and only the type of what can hold anything: ${value.expected}',
    [
      { value: 'The update check failed:', expected: 'The update check failed:' },
      { value: 3, expected: '3' },
      { value: null, expected: 'null' },
      { value: undefined, expected: 'undefined' },
      { value: { body: 'the text of an issue' }, expected: '[object]' },
      { value: ['the text of an issue'], expected: '[object]' },
      { value: () => 'the text of an issue', expected: '[function]' },
    ],
    ({ value, expected }) => {
      const description = describeForLog(value);

      assert.equal(description, expected);
    },
  );

  it('gives an error with its stack and those of its causes, the last one of any type', () => {
    const refused = new TypeError('connect ECONNREFUSED', { cause: 'the port is closed' });
    const failed = new Error('fetch failed', { cause: refused });

    const description = describeForLog(failed);

    assert.equal(description, `${failed.stack}\ncaused by: ${refused.stack}\ncaused by: the port is closed`);
    assert.match(description, /^Error: fetch failed\n {4}at .+describe-for-log\.unit\.test\.ts/);
  });

  it('gives the message of each error of a group', () => {
    const error = new AggregateError([new Error('connect ECONNREFUSED ::1:11434'), 'closed', { body: 'the text of an issue' }]);
    error.stack = 'AggregateError';

    const description = describeForLog(error);

    assert.equal(description, 'AggregateError\n- connect ECONNREFUSED ::1:11434\n- closed\n- [object]');
  });

  it('gives the name and the message of an error without a stack', () => {
    const error = new RangeError('too far');
    error.stack = undefined;

    const description = describeForLog(error);

    assert.equal(description, 'RangeError: too far');
  });

  it('leaves out the other fields of an error, which can hold a text of the user', () => {
    const error = Object.assign(new UserFacingError('errors.projects.branchTaken', { branch: 'my-branch' }), { cmd: 'gh --body text' });

    const description = describeForLog(error);

    assert.match(description, /errors\.projects\.branchTaken/);
    assert.doesNotMatch(description, /my-branch|--body/);
  });

  it('stops at an error that is its own cause', () => {
    const error = new Error('again');
    error.cause = error;
    error.stack = 'again';

    const description = describeForLog(error);

    assert.equal(description, Array.from({ length: 6 }, () => 'again').join('\ncaused by: '));
  });
});
