import { assertModelCanBeUsed } from '#main/agents/application/agent-launch.ts';
import { buildSessionModel } from '#main/agents/domain/session-model.ts';
import type { Project } from '#shared/contract';
import { findModelProviderId } from '#shared/turned-off-models.ts';
import type { ConversationDependencies } from './open-conversation.ts';
import type { OpenConversation } from './open-conversations.ts';

type AgentSettings = Pick<Project, 'model' | 'variant' | 'isAutoMode' | 'disabledConnectors'>;

// Gives the agent of a project the settings that the user has just changed. A model of the same provider and the auto mode
// hold at once. The provider and the connectors are in the config, which the agent reads only when it starts: it starts again
// once it rests, and the conversation goes on.
export async function applyAgentSettings(dependencies: ConversationDependencies, before: AgentSettings, project: Project): Promise<void> {
  const isAllowing = project.isAutoMode && !before.isAutoMode;
  const isRestartNeeded =
    findProvider(before) !== findProvider(project) || listConnectorIds(before).join() !== listConnectorIds(project).join();
  const isModelChanged = project.model !== before.model || project.variant !== before.variant;
  if (!isAllowing && !isRestartNeeded && !isModelChanged) return;
  // The user hears of an agent that cannot start where they opened it.
  const opened = await dependencies.openConversations.find(project.id)?.catch(() => null);
  if (!opened) return;
  if (isAllowing) await allowWaitingPermissions(opened);
  if (isRestartNeeded) opened.restartOnceIdle();
  else if (isModelChanged) await switchModel(dependencies, opened, project.id);
}

async function allowWaitingPermissions({ agent, read }: OpenConversation): Promise<void> {
  const permissions = read().conversation.requests.filter(({ kind }) => kind === 'permission');
  // The user answers what devaim could not. One can have an answer already.
  await Promise.allSettled(permissions.map(({ id }) => agent.answerPermission(id, { kind: 'once' })));
}

// The user can change the model again while devaim checks it: the last one holds.
async function switchModel(
  dependencies: ConversationDependencies,
  { agent, hasRestart }: OpenConversation,
  projectId: string,
): Promise<void> {
  const fetchProject = () => dependencies.projects.fetch(projectId);
  const models = await assertModelCanBeUsed(dependencies, fetchProject);
  // The next agent starts on the last model. This one may not be able to use it: its config allows one provider.
  if (hasRestart()) return;
  const model = buildSessionModel(fetchProject(), models ?? []);
  if (model) await agent.switchModel(model);
}

function findProvider({ model }: AgentSettings): string | null {
  return model === null ? null : findModelProviderId(model);
}

function listConnectorIds({ disabledConnectors }: AgentSettings): string[] {
  return [...disabledConnectors].sort();
}
