import { type Ref, shallowRef, watch } from 'vue';
import type { PermissionAnswer, QuestionAnswers } from '#shared/contract';
import { injectConversations } from './inject-conversations.ts';
import { useAnswerGuard } from './use-answer-guard.ts';
import type { OpenedConversation } from './use-conversation.ts';
import type { MessageDraftState } from './use-message-draft.ts';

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
  readonly retryPromptHandoff: (deliveryId: string) => Promise<void>;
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
  const { isAnswering, answerOnce } = useAnswerGuard();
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

  function answer(action: () => Promise<void>): Promise<void> {
    return answerOnce(async () => {
      const count = failures.value;
      await attempt(action);
      return failures.value === count;
    });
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

  function send(): Promise<void> {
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
  }

  async function stop(): Promise<void> {
    if (isStopping.value) return;
    isStopping.value = true;
    await attempt(() => conversations.stopAgent(projectId));
    isStopping.value = false;
  }

  const startOnBrief = () => sendOnce(() => conversations.startOnBrief(projectId));
  const retryPromptHandoff = (deliveryId: string) => sendOnce(() => conversations.retryQuickPromptHandoff(projectId, deliveryId));
  const switchAgent = (agentId: string) => attempt(() => conversations.switchAgent(projectId, agentId));
  const attach = (files: readonly File[]) => attempt(() => draft.attach(files));
  const takeBack = (messageId: string) => attempt(() => conversations.takeBackMessage(projectId, messageId));
  const answerPermission = (id: string, given: PermissionAnswer) => answer(() => conversations.answerPermission(projectId, id, given));
  const answerQuestions = (id: string, given: QuestionAnswers | null) => answer(() => conversations.answerQuestions(projectId, id, given));

  return {
    isSending,
    isStopping,
    isAnswering,
    error,
    failures,
    send,
    startOnBrief,
    retryPromptHandoff,
    switchAgent,
    attach,
    stop,
    takeBack,
    answerPermission,
    answerQuestions,
  };
}
