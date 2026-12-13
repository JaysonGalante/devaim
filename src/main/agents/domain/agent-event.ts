export const AGENT_EVENT_FILE = 'agent-event.json';

export interface AgentEvent {
  type: 'idle' | 'error';
  at: string;
  sessionId: string | null;
  message: string;
}

export function parseAgentEvent(eventContent: string | null): AgentEvent | null {
  try {
    const event = JSON.parse(eventContent ?? '') as Partial<Record<keyof AgentEvent, unknown>>;
    if ((event.type !== 'idle' && event.type !== 'error') || typeof event.at !== 'string') return null;
    return {
      type: event.type,
      at: event.at,
      sessionId: typeof event.sessionId === 'string' ? event.sessionId : null,
      message: typeof event.message === 'string' ? event.message : '',
    };
  } catch {
    return null;
  }
}

export function isMainAgentEvent(event: AgentEvent, agentSessionId: string | null): boolean {
  return agentSessionId === null || event.sessionId === agentSessionId;
}
