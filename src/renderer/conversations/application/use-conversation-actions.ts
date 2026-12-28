import { type Ref, shallowRef, watch } from 'vue';
import type { PermissionAnswer, QuestionAnswers } from '#shared/contract';
import { injectConversations } from './inject-conversations.ts';
import type { OpenedConversation } from './use-conversation.ts';
import type { MessageDraftState } from './use-message-draft.ts';

// Longer than a double click.
const NEXT_ANSWER_MS = 500;

export interface ConversationActions {
  readonly isSending: Readonly<Ref<boolean>>;
  readonly isStopping: Readonly<Ref<boolean>>;
  // Whether an answer is on its way.
  readonly isAnswering: Readonly<Ref<boolean>>;
  // Why the last action failed. failures counts them, to say again one in the same words.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // Sends the draft. Starts the agent first, when it does not run.
  readonly send: () => Promise<void>;
  // Starts an empty conversation on the brief of the project.
  readonly startOnBrief: () => Promise<void>;
  readonly switchAgent: (agentId: string) => Promise<void>;
  readonly attach: (files: readonly File[]) => Promise<void>;
  readonly stop: () => Promise<void>;
  readonly takeBack: (messageId: string) => Promise<void>;
  readonly answerPermission: (requestId: string, answer: PermissionAnswer) => Promise<void>;
  readonly answerQuestions: (requestId: string, answers: QuestionAnswers | null) => Promise<void>;
}

// What the user does in the conversation of a project. The conversation shows the outcome, as a change of the main process.
export function useConversationActions(
  projectId: string,
  { state, startCount, open }: OpenedConversation,
  draft: MessageDraftState,
): ConversationActions {
  const conversations = injectConversations();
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

  // One message at a time, so that they arrive in order. The agent starts first, when it does not run.
  async function sendOnce(action: () => Promise<void>): Promise<void> {
    if (isSending.value) return;
    isSending.value = true;
    await open();
    // Otherwise, the conversation says why the agent could not start.
    if (state.value === 'running') await attempt(action);
    isSending.value = false;
  }

  return {
    isSending,
    isStopping,
    isAnswering,
    error,
    failures,
    send: () => {
      const building = draft.build();
      // Its failure shows once the message goes, or not at all when another one is on its way.
      building.catch(() => {});
      return sendOnce(async () => {
        const message = await building;
        // The user removed its only file while devaim read it.
        if (message.text === '' && message.files.length === 0) return;
        await conversations.sendMessage(projectId, message);
        draft.forget(message);
      });
    },
    startOnBrief: () => sendOnce(() => conversations.startOnBrief(projectId)),
    switchAgent: (agentId) => attempt(() => conversations.switchAgent(projectId, agentId)),
    attach: (files) => attempt(() => draft.attach(files)),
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
