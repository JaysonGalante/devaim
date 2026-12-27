import type { PermissionAnswer, QuestionAnswers } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { OpenConversation, OpenConversations } from './open-conversations.ts';

interface ActingDependencies {
  openConversations: Pick<OpenConversations, 'find'>;
}

export async function sendMessage(dependencies: ActingDependencies, projectId: string, text: string): Promise<void> {
  // The stop would stop what comes with this message too. Another agent can start just after it.
  await (await findConversation(dependencies, projectId)).waitForStop();
  await (await findConversation(dependencies, projectId)).agent.send(text);
}

export async function takeBackMessage(dependencies: ActingDependencies, projectId: string, messageId: string): Promise<void> {
  await (await findConversation(dependencies, projectId)).agent.takeBack(messageId);
}

export async function stopAgent(dependencies: ActingDependencies, projectId: string): Promise<void> {
  await (await findConversation(dependencies, projectId)).stop();
}

export async function answerPermission(
  dependencies: ActingDependencies,
  projectId: string,
  { requestId, answer }: { requestId: string; answer: PermissionAnswer },
): Promise<void> {
  await (await findConversation(dependencies, projectId)).agent.answerPermission(requestId, answer);
}

export async function answerQuestions(
  dependencies: ActingDependencies,
  projectId: string,
  { requestId, answers }: { requestId: string; answers: QuestionAnswers | null },
): Promise<void> {
  await (await findConversation(dependencies, projectId)).agent.answerQuestions(requestId, answers);
}

// An agent that starts again is about to run: what the user does meanwhile waits for it.
async function findConversation({ openConversations }: ActingDependencies, projectId: string): Promise<OpenConversation> {
  const opened = await openConversations.find(projectId);
  if (!opened) throw new UserFacingError('errors.terminals.agentNotRunning');
  return opened;
}
