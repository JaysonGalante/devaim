import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { logFailedCall } from './log-failed-call.ts';

describe('logFailedCall', () => {
  it('keeps the name of the call and an error that devaim does not foresee, and leaves out the others', () => {
    const written: unknown[][] = [];
    const log = { write: (...entry: unknown[]) => written.push(entry) };
    const unexpected = new Error('No project with id 3.');

    logFailedCall(log, 'fetchBranches', new UserFacingError('errors.trello.notConfigured'));
    logFailedCall(log, 'updateProject', unexpected);
    logFailedCall(log, 'runTask', 'not an error');

    assert.deepEqual(written, [
      ['error', 'updateProject() failed:', unexpected],
      ['error', 'runTask() failed:', 'not an error'],
    ]);
  });
});
