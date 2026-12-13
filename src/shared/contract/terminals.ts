export interface TerminalStartRequest {
  projectId: string | null;
  kind: string;
  cols: number;
  rows: number;
}

export interface TerminalStartResult {
  sessionId: string;
  launchId: number;
  replay: string;
}

export interface TerminalDataEvent {
  sessionId: string;
  launchId: number;
  data: string;
}

export interface TerminalExitEvent {
  sessionId: string;
  launchId: number;
  exitCode: number;
}

export function buildSessionId(projectId: string | null, kind: string): string {
  return `${projectId ?? 'global'}:${kind}`;
}
