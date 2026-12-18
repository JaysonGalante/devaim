import type { QueryClient } from '@tanstack/vue-query';
import { markModelsStale, markSessionHistoryStale } from '#renderer/agents/index.ts';
import { runChange } from '#renderer/shared/cache/index.ts';
import type { TerminalStartRequest, TerminalStartResult } from '#shared/contract';
import type { TerminalGateway } from './ports.ts';

export interface TerminalData {
  queryClient: QueryClient;
  terminals: TerminalGateway;
}

// The terminals keep no data: stopping a terminal, writing to it, resizing it and sending a message to the agent go to
// the gateway itself, and their output and their exit stay subscriptions of the port.

// Starting the terminal of the agent of a project creates an OpenCode session when the project has none yet, and the
// terminal of a review creates one each time, which the history lists. Before either, the main process lists the models
// again when the model of the project is missing from those it keeps. The window cannot tell whether it did either, so
// it always marks the history and the models stale, and also when the start fails, as the main process may fail after.
export async function startTerminal({ queryClient, terminals }: TerminalData, request: TerminalStartRequest): Promise<TerminalStartResult> {
  if (!isAgentTerminal(request.kind)) return terminals.startTerminal(request);
  const markAgentData = () => Promise.all([markSessionHistoryStale(queryClient), markModelsStale(queryClient)]);
  const result = await runChange(() => terminals.startTerminal(request), markAgentData);
  await markAgentData();
  return result;
}

function isAgentTerminal(kind: string): boolean {
  return kind === 'agent' || kind.startsWith('review:');
}
