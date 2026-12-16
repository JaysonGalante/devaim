import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { DEVAIM_TERMINAL_OWNER_ENV, listProcessGroupIds, parseOwnedPsOutput, selectExitedLeaderSurvivors } from './process-groups.ts';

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

describe('parseOwnedPsOutput', () => {
  it('matches processes carrying the owner tag by exact session or project prefix', () => {
    const psOutput = [
      `  101   101 node server.js FOO=1 ${DEVAIM_TERMINAL_OWNER_ENV}=inst-1:proj-a:agent BAR=2`,
      `  102   102 node lsp.js ${DEVAIM_TERMINAL_OWNER_ENV}=inst-1:proj-a:shell`,
      `  103   103 node other.js ${DEVAIM_TERMINAL_OWNER_ENV}=inst-1:proj-b:agent`,
      `  104   104 node foreign.js ${DEVAIM_TERMINAL_OWNER_ENV}=inst-2:proj-a:agent`,
      `  ${process.pid} ${process.pid} node self.js ${DEVAIM_TERMINAL_OWNER_ENV}=inst-1:proj-a:agent`,
    ].join('\n');

    assert.deepEqual(parseOwnedPsOutput(psOutput, { value: 'inst-1:proj-a:agent', isExact: true }), [{ id: 101, groupId: 101 }]);
    assert.deepEqual(parseOwnedPsOutput(psOutput, { value: 'inst-1:proj-a:', isExact: false }), [
      { id: 101, groupId: 101 },
      { id: 102, groupId: 102 },
    ]);
  });
});

describe('selectExitedLeaderSurvivors', () => {
  it('ignores recycled PIDs and matches only orphaned members of an exited leader group or session', () => {
    const processes = [
      // Recycled PID 500: a brand-new unrelated process is alive with id === 500
      { id: 500, parentId: 1, groupId: 500, sessionId: 500 },
      { id: 501, parentId: 500, groupId: 500, sessionId: 500 },
      // Exited leader 600: no process has id === 600, but an orphan remains in its group/session
      { id: 605, parentId: 1, groupId: 600, sessionId: 600 },
      { id: 606, parentId: 1, groupId: 606, sessionId: 600 },
    ];

    assert.deepEqual(selectExitedLeaderSurvivors(processes, [500, 600]), [
      { id: 605, parentId: 1, groupId: 600, sessionId: 600 },
      { id: 606, parentId: 1, groupId: 606, sessionId: 600 },
    ]);
  });
});
