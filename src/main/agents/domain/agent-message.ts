// How devaim gives a message to the agent of a project: as a file in the inbox of that agent, a folder that the plugin of
// devaim reads inside the agent. The plugin queues the message in the session, then answers with another file. Nothing is
// typed in the terminal, where the Enter key would answer a permission that the agent asks for.

// The variable that gives the agent its inbox.
export const AGENT_INBOX_VARIABLE = 'DEVAIM_AGENT_INBOX';

// The files of a message share its id. The plugin renames the first to the second, so that only one takes it.
export const MESSAGE_EXTENSION = '.json';
export const TAKEN_EXTENSION = '.taken';
export const ANSWER_EXTENSION = '.answer';

export interface AgentMessage {
  // The session of the project, for an agent that the user has not written to since it started. Null once the user deleted
  // that session.
  sessionId: string | null;
  text: string;
}

// The error of a message that no session can take: the user deleted them all, and has not written in a new one.
export const NO_SESSION_ERROR = 'no-session';

export interface AgentMessageAnswer {
  // NO_SESSION_ERROR, or why OpenCode refused the message. Null once the message is in the session.
  error: string | null;
}
