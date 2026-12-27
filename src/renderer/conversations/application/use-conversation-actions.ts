import { type Ref, shallowRef } from 'vue';
import type { PermissionAnswer, QuestionAnswers } from '#shared/contract';
import { injectConversations } from './inject-conversations.ts';
import type { OpenedConversation } from './use-conversation.ts';

export interface ConversationActions {
  // What the user writes. It stays until the agent has it.
  readonly draft: Ref<string>;
  readonly isSending: Readonly<Ref<boolean>>;
  readonly isStopping: Readonly<Ref<boolean>>;
  // The request that has an answer on its way.
  readonly answeredId: Readonly<Ref<string | null>>;
  // Why the last action failed. failures counts them, to say again one in the same words.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // Starts the agent first, when it does not run.
  readonly send: (message: string) => Promise<void>;
  readonly stop: () => Promise<void>;
  readonly takeBack: (messageId: string) => Promise<void>;
  readonly answerPermission: (requestId: string, answer: PermissionAnswer) => Promise<void>;
  readonly answerQuestions: (requestId: string, answers: QuestionAnswers | null) => Promise<void>;
}

// What the user does in the conversation of a project. The conversation shows the outcome, as a change of the main process.
export function useConversationActions(projectId: string, { state, open }: OpenedConversation): ConversationActions {
  const conversations = injectConversations();
  const draft = shallowRef('');
  const isSending = shallowRef(false);
  const isStopping = shallowRef(false);
  const answeredId = shallowRef<string | null>(null);
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);

  async function attempt(action: () => Promise<void>): Promise<void> {
    error.value = null;
    try {
      await action();
    } catch (failure) {
      error.value = failure;
      failures.value += 1;
    }
  }

  async function answer(requestId: string, action: () => Promise<void>): Promise<void> {
    if (answeredId.value !== null) return;
    answeredId.value = requestId;
    await attempt(action);
    answeredId.value = null;
  }

  return {
    draft,
    isSending,
    isStopping,
    answeredId,
    error,
    failures,
    send: async (message) => {
      if (isSending.value) return;
      isSending.value = true;
      await attempt(async () => {
        await open();
        // The conversation says why the agent could not start.
        if (state.value !== 'running') return;
        await conversations.sendMessage(projectId, message);
        // The user can have written more meanwhile.
        if (draft.value.trim() === message) draft.value = '';
      });
      isSending.value = false;
    },
    stop: async () => {
      if (isStopping.value) return;
      isStopping.value = true;
      await attempt(() => conversations.stopAgent(projectId));
      isStopping.value = false;
    },
    takeBack: (messageId) => attempt(() => conversations.takeBackMessage(projectId, messageId)),
    answerPermission: (requestId, given) => answer(requestId, () => conversations.answerPermission(projectId, requestId, given)),
    answerQuestions: (requestId, given) => answer(requestId, () => conversations.answerQuestions(projectId, requestId, given)),
  };
}
