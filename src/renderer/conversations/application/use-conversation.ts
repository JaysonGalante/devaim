import { type Ref, inject, onScopeDispose, shallowRef } from 'vue';
import type { Conversation, NumberedChange } from '#shared/contract';
import { applyConversationChange } from '#shared/conversation-changes.ts';
import { describeError } from '#shared/errors.ts';
import type { Text } from '#shared/i18n/text.ts';
import { CONVERSATION_GATEWAY, type ConversationGateway } from './ports.ts';

// Where the agent of a conversation stands. It has not started before the first opening, and when it could not start.
export type AgentState = 'not-started' | 'starting' | 'running' | 'ended';

export interface OpenedConversation {
  // What was said so far. Null until the first opening. It stays on screen once the agent has ended.
  readonly conversation: Readonly<Ref<Conversation | null>>;
  readonly state: Readonly<Ref<AgentState>>;
  // Why the agent could not start.
  readonly error: Readonly<Ref<Text | null>>;
  // Starts the agent, unless it starts or runs already. The conversation goes on where it was.
  readonly open: () => Promise<void>;
}

interface EarlyEvents {
  changes: NumberedChange[];
  hasEnded: boolean;
}

// The conversation of a project, as the main process follows it. The changes can come before the answer to the opening: they
// wait for it, and those that the answer holds already are left out.
export function useConversation(projectId: string): OpenedConversation {
  const conversations = injectConversations();
  const conversation = shallowRef<Conversation | null>(null);
  const state = shallowRef<AgentState>('not-started');
  const error = shallowRef<Text | null>(null);
  let lastNumber = 0;
  // What came before the answer to the opening.
  let early: EarlyEvents = { changes: [], hasEnded: false };

  onScopeDispose(
    conversations.onConversationChanged((event) => {
      if (event.projectId !== projectId) return;
      if (state.value === 'starting') early.changes.push(...event.changes);
      else apply(event.changes);
    }),
  );
  onScopeDispose(
    conversations.onConversationEnded((event) => {
      if (event.projectId !== projectId) return;
      if (state.value === 'starting') early.hasEnded = true;
      else if (state.value === 'running') end();
    }),
  );

  return { conversation, state, error, open };

  async function open(): Promise<void> {
    if (state.value === 'starting' || state.value === 'running') return;
    state.value = 'starting';
    error.value = null;
    early = { changes: [], hasEnded: false };
    try {
      const opened = await conversations.openConversation(projectId);
      conversation.value = opened.conversation;
      lastNumber = opened.changeNumber;
      state.value = 'running';
      apply(early.changes);
      if (early.hasEnded) end();
    } catch (failure) {
      state.value = 'not-started';
      error.value = describeError(failure);
    }
  }

  function apply(changes: readonly NumberedChange[]): void {
    if (!conversation.value) return;
    const next = changes.filter(({ changeNumber }) => changeNumber > lastNumber);
    conversation.value = next.reduce((current, { change }) => applyConversationChange(current, change), conversation.value);
    lastNumber = next.at(-1)?.changeNumber ?? lastNumber;
  }

  // An agent that has ended works no more, and asks nothing.
  function end(): void {
    state.value = 'ended';
    if (conversation.value) conversation.value = { ...conversation.value, isWorking: false, requests: [] };
  }
}

function injectConversations(): ConversationGateway {
  const conversations = inject(CONVERSATION_GATEWAY);
  if (!conversations) throw new Error('The conversations gateway is not provided: createRendererApp() provides it.');
  return conversations;
}
