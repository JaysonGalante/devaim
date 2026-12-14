import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { listProcessGroupIds } from './terminal-processes.ts';

const LEADER_ID = 4242;

describe('listProcessGroupIds', () => {
  it('falls back to the process group of the leader when ps cannot run', async (t) => {
    t.mock.method(console, 'warn', () => {});
    const inheritedPath = process.env.PATH;
    process.env.PATH = createTemporaryDirectory();
    after(() => (process.env.PATH = inheritedPath));

    const groupIds = await listProcessGroupIds(LEADER_ID);

    assert.deepEqual(groupIds, [LEADER_ID]);
  });
});
