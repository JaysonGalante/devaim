import type { AgentHandlers, RunningAgent } from '#main/conversations/application/ports.ts';
import type { ModelList, QuickPromptSettings } from '#shared/contract';
import type { PromptToolCall } from '../domain/prompt-tools.ts';

export interface PromptAgent {
  start(
    launch: { sessionId: string | null; settings: QuickPromptSettings; runTool(call: PromptToolCall): Promise<string> },
    handlers: AgentHandlers,
  ): Promise<{ agent: RunningAgent; sessionId: string }>;
  removeSession(sessionId: string): Promise<void>;
  cancelQueuedQuestion(sessionId: string, messageId: string): Promise<void>;
  listModels(): Promise<ModelList>;
  close(): Promise<void>;
}
