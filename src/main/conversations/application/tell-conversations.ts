import { type NotificationDependencies, notifyUserOfTurn } from '#main/notifications/application/notify-user.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import { type TrackedBranchesDependencies, handleAgentSessionMoved } from '#main/projects/application/tracked-branches.ts';
import { type ActivityDependencies, tellProjectActivity } from '#main/terminals/application/project-activities.ts';
import type { DevaimEvents, NumberedChange } from '#shared/contract';
import type { ConversationListener } from './ports.ts';

// The window draws 60 times a second at most, and an answer that streams changes more often.
const FRAME_MS = 16;

type TellingDependencies = ActivityDependencies & NotificationDependencies & TrackedBranchesDependencies & { projects: ProjectRepository };

// Tells the window, and the user, what happens in the conversations.
export function createConversationListener(dependencies: TellingDependencies): ConversationListener {
  const { notify } = dependencies;
  const changes = groupChanges((event) => notify('conversationChanged', event));
  return {
    onChange: changes.add,
    onActivityChange: (projectId) => tellProjectActivity(dependencies, projectId),
    onTurnEnd: (projectId, { outcome }, reason) => notifyUserOfTurn(dependencies, projectId, { outcome, reason }),
    onMove(projectId, directory) {
      handleAgentSessionMoved(dependencies, projectId, directory).catch((error: unknown) => {
        console.warn(`Could not follow the agent of ${projectId} to ${directory}:`, error);
      });
    },
    onEnd(projectId) {
      changes.send(projectId);
      notify('conversationEnded', { projectId });
      tellProjectActivity(dependencies, projectId);
    },
  };
}

function groupChanges(tell: (event: DevaimEvents['conversationChanged']) => void) {
  const groups = new Map<string, NumberedChange[]>();
  const send = (projectId: string) => {
    const changes = groups.get(projectId);
    if (!changes) return;
    groups.delete(projectId);
    tell({ projectId, changes });
  };
  return {
    send,
    add(projectId: string, change: NumberedChange) {
      const group = groups.get(projectId);
      if (group) {
        group.push(change);
        return;
      }
      groups.set(projectId, [change]);
      setTimeout(() => send(projectId), FRAME_MS);
    },
  };
}
