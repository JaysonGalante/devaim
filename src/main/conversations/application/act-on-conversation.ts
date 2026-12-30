import type { ConversationEntry, FoundFile, MessageDraft, PermissionAnswer, QuestionAnswers } from '#shared/contract';
import { isUnstarted } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { type AgentMessage, FIRST_MESSAGE, buildOutgoingMessage } from '../domain/agent-message.ts';
import type { OpenConversation, OpenConversations } from './open-conversations.ts';

interface ActingDependencies {
  openConversations: Pick<OpenConversations, 'find'>;
}

export async function sendMessage(dependencies: ActingDependencies, projectId: string, draft: MessageDraft): Promise<void> {
  const { agent, read } = await findRestedConversation(dependencies, projectId);
  const outgoing = buildOutgoingMessage(draft, read().conversation);
  if (outgoing.kind === 'command') await agent.runCommand(outgoing.command);
  else await agent.send(outgoing.message);
}

// A message of devaim, such as a fix to implement. It says all that the agent needs, and names no command.
export async function sendToAgent(
  dependencies: ActingDependencies,
  projectId: string,
  message: Required<Pick<AgentMessage, 'text' | 'request'>>,
): Promise<void> {
  const { agent } = await findRestedConversation(dependencies, projectId);
  await agent.send(message);
}

export async function startOnBrief(dependencies: ActingDependencies, projectId: string): Promise<void> {
  const { agent, read } = await findRestedConversation(dependencies, projectId);
  // The user can have written a message just before.
  if (isUnstarted(read().conversation)) await agent.send(FIRST_MESSAGE);
}

// OpenCode takes the name of an agent that does not exist, and each run then fails.
export async function switchAgent(dependencies: ActingDependencies, projectId: string, agentId: string): Promise<void> {
  const { agent, read } = await findConversation(dependencies, projectId);
  if (!read().conversation.choices.agents.some(({ id }) => id === agentId)) {
    throw new UserFacingError('errors.agents.agentGone', { agent: agentId });
  }
  await agent.switchAgent(agentId);
}

export async function findProjectFiles(dependencies: ActingDependencies, projectId: string, query: string): Promise<FoundFile[]> {
  return (await findConversation(dependencies, projectId)).agent.findFiles(query);
}

export async function readSubAgent(dependencies: ActingDependencies, projectId: string, subAgentId: string): Promise<ConversationEntry[]> {
  return (await findConversation(dependencies, projectId)).agent.readSubAgent(subAgentId);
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

// A stop would stop what comes with a message too. Another agent can start just after it.
export async function findRestedConversation(dependencies: ActingDependencies, projectId: string): Promise<OpenConversation> {
  await (await findConversation(dependencies, projectId)).waitForStop();
  return findConversation(dependencies, projectId);
}

// An agent that starts again is about to run: what the user does meanwhile waits for it.
async function findConversation({ openConversations }: ActingDependencies, projectId: string): Promise<OpenConversation> {
  const opened = await openConversations.find(projectId);
  if (!opened) throw new UserFacingError('errors.terminals.agentNotRunning');
  return opened;
}
