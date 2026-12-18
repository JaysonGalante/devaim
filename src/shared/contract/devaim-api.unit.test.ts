import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { generateIssue } from '#test-support/generators/issue.ts';
import { type DevaimApi, pickDevaimMethods } from './devaim-api.ts';

function createRecordingApi() {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const record =
    (method: string, result: unknown) =>
    (...args: unknown[]) => {
      calls.push({ method, args });
      return result;
    };
  const unsubscribe = () => {};
  const api = {
    suggestBranches: record('suggestBranches', Promise.resolve({ bug: 'dev-1' })),
    removeTrackedBranch: record('removeTrackedBranch', Promise.resolve(null)),
    onProjectUpdated: record('onProjectUpdated', unsubscribe),
  } as unknown as DevaimApi;
  return { api, calls, unsubscribe };
}

describe('pickDevaimMethods', () => {
  it('passes each call to the same method, with all its arguments in their order, and returns its result', async () => {
    const { api, calls } = createRecordingApi();
    const gateway = pickDevaimMethods(api, ['suggestBranches', 'removeTrackedBranch']);
    const issue = generateIssue();

    const suggestions = await gateway.suggestBranches(issue, 'repository-1');
    await gateway.removeTrackedBranch('project-1', '/worktrees/1');

    assert.deepEqual(suggestions, { bug: 'dev-1' });
    assert.deepEqual(calls, [
      { method: 'suggestBranches', args: [issue, 'repository-1'] },
      { method: 'removeTrackedBranch', args: ['project-1', '/worktrees/1'] },
    ]);
  });

  it('passes the listener of an event, and returns what stops it', () => {
    const { api, calls, unsubscribe } = createRecordingApi();
    const listener = () => {};

    const stop = pickDevaimMethods(api, ['onProjectUpdated']).onProjectUpdated(listener);

    assert.equal(stop, unsubscribe);
    assert.deepEqual(calls, [{ method: 'onProjectUpdated', args: [listener] }]);
  });

  it('offers only the methods of its port', () => {
    const { api } = createRecordingApi();

    const gateway = pickDevaimMethods(api, ['removeTrackedBranch']);

    assert.deepEqual(Object.keys(gateway), ['removeTrackedBranch']);
  });
});
