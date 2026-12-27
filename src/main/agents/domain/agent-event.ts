export const AGENT_EVENT_FILE = 'agent-event.json';
export const AGENT_LOCATION_FILE = 'agent-location.json';
// The variable that gives a program of OpenCode the path of its activity file (src/shared/agent-activity.ts).
export const ACTIVITY_FILE_VARIABLE = 'DEVAIM_ACTIVITY_FILE';

export interface AgentEvent {
  // A turn is stopped by the user, with Escape or by refusing a permission or a question, or cut by OpenCode.
  type: 'idle' | 'error' | 'stopped' | 'moved';
  at: string;
  sessionId: string | null;
  message: string;
  directory?: string | null;
}

export function parseAgentEvent(eventContent: string | null): AgentEvent | null {
  try {
    const event = JSON.parse(eventContent ?? '') as Partial<Record<keyof AgentEvent, unknown>>;
    if (!isEventType(event.type) || typeof event.at !== 'string') return null;
    return {
      type: event.type,
      at: event.at,
      sessionId: typeof event.sessionId === 'string' ? event.sessionId : null,
      message: typeof event.message === 'string' ? event.message : '',
      ...(event.type === 'moved' && { directory: typeof event.directory === 'string' ? event.directory : null }),
    };
  } catch {
    return null;
  }
}

function isEventType(type: unknown): type is AgentEvent['type'] {
  return type === 'idle' || type === 'error' || type === 'stopped' || type === 'moved';
}

export function isMainAgentEvent(event: AgentEvent, agentSessionId: string | null): boolean {
  return agentSessionId === null || event.sessionId === agentSessionId;
}
