import type { SessionInfo } from '@opencode/client';
import { UserFacingError } from '#shared/errors.ts';
import type { OpencodeServerApi } from './opencode-server.ts';

type SessionReader = { session: Pick<OpencodeServerApi['session'], 'get'> };

// The session of a sub-agent, which works for the agent of the other one. It fails for any other session: OpenCode has those of all the
// projects.
export async function fetchSubAgentSession(api: SessionReader, subAgentID: string, agentSessionID: string): Promise<SessionInfo> {
  const session = await api.session.get({ sessionID: subAgentID });
  if (session.parentID === undefined || !(await isSessionOfAgent(api, session.parentID, agentSessionID))) {
    throw new UserFacingError('errors.agents.conversationGone');
  }
  return session;
}

// Whether a session is the one of the agent, or of a sub-agent. A sub-agent can have sub-agents too.
export async function isSessionOfAgent(api: SessionReader, sessionID: string, agentSessionID: string): Promise<boolean> {
  if (sessionID === agentSessionID) return true;
  const parentID = await findParent(api, sessionID);
  return parentID !== undefined && isSessionOfAgent(api, parentID, agentSessionID);
}

async function findParent(api: SessionReader, sessionID: string): Promise<string | undefined> {
  try {
    return (await api.session.get({ sessionID })).parentID;
  } catch (error) {
    // The user can delete it, such as in OpenCode.
    if (error instanceof UserFacingError && error.text.key === 'errors.agents.conversationGone') return undefined;
    throw error;
  }
}
