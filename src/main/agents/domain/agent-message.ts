// How devaim gives a message to the agent of a project: as a file in the inbox of that agent, a folder that a plugin of
// devaim reads inside the agent (infrastructure/plugins/agent-message-plugin.ts). The plugin queues the message in the
// session, then answers with another file. Nothing is typed in the terminal, where the Enter key would answer a permission
// that the agent asks for.
export interface AgentMessage {
  // The session of the project, for an agent that the user has not written to since it started. Null once the user deleted
  // that session.
  sessionId: string | null;
  text: string;
}

export interface AgentMessageAnswer {
  // Why no session took the message. Null once the message is in a session.
  error: string | null;
}
