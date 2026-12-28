import { type Ref, shallowRef, watch } from 'vue';
import type { PermissionAnswer, QuestionAnswers } from '#shared/contract';
import { injectConversations } from './inject-conversations.ts';
import type { OpenedConversation } from './use-conversation.ts';

// Longer than a double click.
const NEXT_ANSWER_MS = 500;

export interface ConversationActions {
  // What the user writes. It stays until the agent has it.
  readonly draft: Ref<string>;
  readonly isSending: Readonly<Ref<boolean>>;
  readonly isStopping: Readonly<Ref<boolean>>;
  // Whether an answer is on its way.
  readonly isAnswering: Readonly<Ref<boolean>>;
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
export function useConversationActions(projectId: string, { state, startCount, open }: OpenedConversation): ConversationActions {
  const conversations = injectConversations();
  const draft = shallowRef('');
  const isSending = shallowRef(false);
  const isStopping = shallowRef(false);
  const isAnswering = shallowRef(false);
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);

  watch(startCount, () => {
    error.value = null;
  });

  async function attempt(action: () => Promise<void>): Promise<void> {
    error.value = null;
    const agent = startCount.value;
    try {
      await action();
    } catch (failure) {
      // Such as a stop that the last agent never answered, before the user started it again.
      if (agent !== startCount.value) return;
      error.value = failure;
      failures.value += 1;
    }
  }

  async function answer(action: () => Promise<void>): Promise<void> {
    isAnswering.value = true;
    const count = failures.value;
    await attempt(action);
    // The next request takes the place of this one: a second click must not answer it too.
    if (failures.value === count) await new Promise((resolve) => setTimeout(resolve, NEXT_ANSWER_MS));
    isAnswering.value = false;
  }

  return {
    draft,
    isSending,
    isStopping,
    isAnswering,
    error,
    failures,
    send: async (message) => {
      if (isSending.value) return;
      isSending.value = true;
      await open();
      // Otherwise, the conversation says why the agent could not start.
      if (state.value === 'running') {
        await attempt(async () => {
          await conversations.sendMessage(projectId, { text: message, files: [] });
          // The user can have written more meanwhile.
          if (draft.value.trim() === message) draft.value = '';
        });
      }
      isSending.value = false;
    },
    stop: async () => {
      if (isStopping.value) return;
      isStopping.value = true;
      await attempt(() => conversations.stopAgent(projectId));
      isStopping.value = false;
    },
    takeBack: (messageId) => attempt(() => conversations.takeBackMessage(projectId, messageId)),
    answerPermission: (requestId, given) => answer(() => conversations.answerPermission(projectId, requestId, given)),
    answerQuestions: (requestId, given) => answer(() => conversations.answerQuestions(projectId, requestId, given)),
  };
}
