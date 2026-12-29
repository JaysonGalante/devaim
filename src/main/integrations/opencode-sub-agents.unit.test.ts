import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { generateOpencodeSession } from '#test-support/generators/opencode-api.ts';
import { itParam } from '#test-support/it-param.ts';
import { fetchSubAgentSession, isSessionOfAgent } from './opencode-sub-agents.ts';

// The agent asked a sub-agent, which asked another one. The last two are those of another project.
const SESSIONS = new Map(
  Object.entries({ agent: undefined, helper: 'agent', deepHelper: 'helper', stranger: undefined, strangerHelper: 'stranger' }).map(
    ([id, parentID]) => [id, generateOpencodeSession({ id, ...(parentID && { parentID }) })],
  ),
);
const API = {
  session: {
    async get({ sessionID }: { sessionID: string }) {
      const session = SESSIONS.get(sessionID);
      if (!session) throw new UserFacingError('errors.agents.conversationGone');
      return session;
    },
  },
};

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
