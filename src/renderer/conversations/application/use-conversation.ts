import { useQueryClient } from '@tanstack/vue-query';
import { type Ref, onScopeDispose, shallowRef } from 'vue';
import { trackAgentStart } from '#renderer/agents/index.ts';
import type { Conversation, NumberedChange, OpenedConversation as Opening } from '#shared/contract';
import { applyConversationChange } from '#shared/conversation-changes.ts';
import { describeError } from '#shared/errors.ts';
import type { TranslatableText } from '#shared/i18n/text.ts';
import type { AgentState } from '../domain/agent-start.ts';
import { injectConversations } from './inject-conversations.ts';

export interface OpenedConversation {
  // What was said so far. Null until the first opening. It stays on screen once the agent has ended.
  readonly conversation: Readonly<Ref<Conversation | null>>;
  readonly state: Readonly<Ref<AgentState>>;
  // Why the agent could not start.
  readonly error: Readonly<Ref<TranslatableText | null>>;
  // How many times an agent started, or tried to. What the user asked of the last one no longer matters.
  readonly startCount: Readonly<Ref<number>>;
  // Starts the agent, unless it runs already. The conversation goes on where it was. A start in progress is shared.
  readonly open: () => Promise<void>;
  // Reads the current snapshot even if the agent was already running, and picks up shares queued during setup.
  readonly refresh: () => Promise<void>;
  // Ends the agent, whatever it does, and starts it again.
  readonly restart: () => Promise<void>;
  // Leaves the conversation for a new one.
  readonly startNew: () => Promise<void>;
}

interface EarlyEvents {
  changes: NumberedChange[];
  hasEnded: boolean;
}

// The conversation of a project, as the main process follows it. The changes can come before the answer to the opening: they
// wait for it, and those that the answer holds already are left out.
export function useConversation(projectId: string): OpenedConversation {
  const conversations = injectConversations();
  const queryClient = useQueryClient();
  const conversation = shallowRef<Conversation | null>(null);
  const state = shallowRef<AgentState>('not-started');
  const error = shallowRef<TranslatableText | null>(null);
  const startCount = shallowRef(0);
  let starting: Promise<void> | null = null;
  // The last change that the answer to the opening holds.
  let openedNumber = 0;
  // What came before the answer to the opening.
  let early: EarlyEvents = { changes: [], hasEnded: false };

  onScopeDispose(
    conversations.onConversationChanged((event) => {
      if (event.projectId !== projectId) return;
      if (state.value === 'starting') early.changes.push(...event.changes);
      else if (state.value === 'running') apply(event.changes);
    }),
  );
  onScopeDispose(
    conversations.onConversationEnded((event) => {
      if (event.projectId !== projectId) return;
      if (state.value === 'starting') early.hasEnded = true;
      else if (state.value === 'running') end();
    }),
  );

  const refresh = () => start(() => conversations.openConversation(projectId));
  const restart = () => start(() => conversations.restartAgent(projectId));
  const startNew = () => start(() => conversations.startNewConversation(projectId));
  return { conversation, state, error, startCount, open, refresh, restart, startNew };

  async function open(): Promise<void> {
    if (state.value !== 'running') await refresh();
  }

  function start(ask: () => Promise<Opening>): Promise<void> {
    starting ??= startAgent(ask).finally(() => {
      starting = null;
    });
    return starting;
  }

  async function startAgent(ask: () => Promise<Opening>): Promise<void> {
    state.value = 'starting';
    startCount.value += 1;
    error.value = null;
    early = { changes: [], hasEnded: false };
    try {
      const opened = await trackAgentStart(queryClient, ask);
      conversation.value = opened.conversation;
      openedNumber = opened.changeNumber;
      state.value = 'running';
      apply(early.changes);
      if (early.hasEnded) end();
    } catch (failure) {
      state.value = 'not-started';
      error.value = describeError(failure);
      // A restart has ended the last agent.
      rest();
    }
  }

  function apply(changes: readonly NumberedChange[]): void {
    if (!conversation.value) return;
    const next = changes.filter(({ changeNumber }) => changeNumber > openedNumber);
    conversation.value = next.reduce((current, { change }) => applyConversationChange(current, change), conversation.value);
  }

  function end(): void {
    state.value = 'ended';
    rest();
  }

  // An agent that has ended works no more, and asks nothing.
  function rest(): void {
    if (!conversation.value) return;
    const at = new Date().toISOString();
    const rested = applyConversationChange(conversation.value, { kind: 'work-changed', isWorking: false, at });
    conversation.value = { ...rested, workingSubAgentIds: [], requests: [] };
  }
}
