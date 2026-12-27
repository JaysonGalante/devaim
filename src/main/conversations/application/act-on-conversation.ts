import type { PermissionAnswer, QuestionAnswers } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import type { OpenConversations } from './open-conversations.ts';
import type { RunningAgent } from './ports.ts';

interface ActingDependencies {
  openConversations: Pick<OpenConversations, 'find'>;
}

export async function sendMessage(dependencies: ActingDependencies, projectId: string, text: string): Promise<void> {
  await (await findAgent(dependencies, projectId)).send(text);
}

export async function takeBackMessage(dependencies: ActingDependencies, projectId: string, messageId: string): Promise<void> {
  await (await findAgent(dependencies, projectId)).takeBack(messageId);
}

export async function stopAgent(dependencies: ActingDependencies, projectId: string): Promise<void> {
  await (await findAgent(dependencies, projectId)).stop();
}

export async function answerPermission(
  dependencies: ActingDependencies,
  projectId: string,
  { requestId, answer }: { requestId: string; answer: PermissionAnswer },
): Promise<void> {
  await (await findAgent(dependencies, projectId)).answerPermission(requestId, answer);
}

export async function answerQuestions(
  dependencies: ActingDependencies,
  projectId: string,
  { requestId, answers }: { requestId: string; answers: QuestionAnswers | null },
): Promise<void> {
  await (await findAgent(dependencies, projectId)).answerQuestions(requestId, answers);
}

// An agent that starts again is about to run: what the user does meanwhile waits for it.
async function findAgent({ openConversations }: ActingDependencies, projectId: string): Promise<RunningAgent> {
  const opened = await openConversations.find(projectId);
  if (!opened) throw new UserFacingError('errors.terminals.agentNotRunning');
  return opened.agent;
}
