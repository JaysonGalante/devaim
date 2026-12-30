import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { generateOpencodeSession } from '#test-support/generators/opencode-api.ts';
import { itParam } from '#test-support/it-param.ts';
import { fetchSubAgentCosts, fetchSubAgentSession, isSessionOfAgent } from './opencode-sub-agents.ts';

// The agent asked a sub-agent, which asked another one. The last two are those of another project.
const SESSIONS = new Map(
  Object.entries({ agent: undefined, helper: 'agent', deepHelper: 'helper', stranger: undefined, strangerHelper: 'stranger' }).map(
    ([id, parentID], index) => [id, generateOpencodeSession({ id, cost: index, ...(parentID && { parentID }) })],
  ),
);
const API = {
  session: {
    async get({ sessionID }: { sessionID: string }) {
      const session = SESSIONS.get(sessionID);
      if (!session) throw new UserFacingError('errors.agents.conversationGone');
      return session;
    },
    list: async ({ parentID }: { parentID?: string | null } = {}) => ({
      data: [...SESSIONS.values()].filter((session) => session.parentID === parentID),
      cursor: {},
    }),
  },
};

describe('fetchSubAgentCosts', () => {
  it('gives the cost of each sub-agent, with those that a sub-agent asked', async () => {
    const costs = await fetchSubAgentCosts(API, 'agent');

    assert.deepEqual(Object.fromEntries(costs), { helper: 1, deepHelper: 2 });
  });
});

describe('isSessionOfAgent', () => {
  itParam(
    'says ${value.expected} for the session "${value.id}"',
    [
      { id: 'agent', expected: true },
      { id: 'helper', expected: true },
      { id: 'deepHelper', expected: true },
      { id: 'stranger', expected: false },
      { id: 'strangerHelper', expected: false },
      { id: 'gone', expected: false },
    ],
    async ({ id, expected }) => {
      assert.equal(await isSessionOfAgent(API, id, 'agent'), expected);
    },
  );
});

describe('fetchSubAgentSession', () => {
  it('gives the session of a sub-agent, even one that another sub-agent asked', async () => {
    const session = await fetchSubAgentSession(API, 'deepHelper', 'agent');

    assert.equal(session.id, 'deepHelper');
  });

  itParam(
    'fails for a session that is not the one of a sub-agent: "${value}"',
    ['agent', 'stranger', 'strangerHelper', 'gone'],
    async (id) => {
      await assert.rejects(() => fetchSubAgentSession(API, id, 'agent'), new UserFacingError('errors.agents.conversationGone'));
    },
  );
});
