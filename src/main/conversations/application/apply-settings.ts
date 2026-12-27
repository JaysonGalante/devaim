import { assertModelCanBeUsed } from '#main/agents/application/agent-launch.ts';
import { buildSessionModel } from '#main/agents/domain/session-model.ts';
import type { Project } from '#shared/contract';
import { findModelProviderId } from '#shared/turned-off-models.ts';
import type { ConversationDependencies } from './open-conversation.ts';

type AgentSettings = Pick<Project, 'model' | 'variant' | 'isAutoMode' | 'disabledConnectors'>;

// Gives the agent of a project the settings that the user has just changed. A model of the same provider and the auto mode
// hold at once. The provider and the connectors are in the config, which the agent reads only when it starts: it starts again
// once it rests, and the conversation goes on.
export async function applyAgentSettings(dependencies: ConversationDependencies, before: AgentSettings, project: Project): Promise<void> {
  const opened = await dependencies.openConversations.find(project.id);
  if (!opened) return;
  if (project.isAutoMode && !before.isAutoMode) {
    const permissions = opened.read().conversation.requests.filter(({ kind }) => kind === 'permission');
    // The user answers what devaim could not. One can have an answer already.
    await Promise.allSettled(permissions.map(({ id }) => opened.agent.answerPermission(id, { kind: 'once' })));
  }
  if (isRestartNeeded(before, project)) opened.restartOnceIdle();
  else if (project.model !== before.model || project.variant !== before.variant) {
    const models = await assertModelCanBeUsed(dependencies, project);
    const model = buildSessionModel(project, models ?? []);
    if (model) await opened.agent.switchModel(model);
  }
}

function isRestartNeeded(before: AgentSettings, after: AgentSettings): boolean {
  const findProvider = ({ model }: AgentSettings) => (model === null ? null : findModelProviderId(model));
  return (
    findProvider(before) !== findProvider(after) ||
    [...before.disabledConnectors].sort().join() !== [...after.disabledConnectors].sort().join()
  );
}
