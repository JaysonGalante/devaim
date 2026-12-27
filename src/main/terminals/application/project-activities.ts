import { AGENT_EVENT_FILE, parseAgentEvent } from '#main/agents/domain/agent-event.ts';
import type { OpenConversations } from '#main/conversations/application/open-conversations.ts';
import type { ConversationActivity } from '#main/conversations/domain/conversation-activity.ts';
import type { NotificationDependencies } from '#main/notifications/application/notify-user.ts';
import type { DevaimFileStore, ProjectRepository } from '#main/projects/application/ports.ts';
import { AGENT_ACTIVITY_FILE, buildReviewActivityFile, isActivityFile, parseAgentActivity } from '#shared/agent-activity.ts';
import { type DevaimFileChange, type Project, type ProjectActivity, buildSessionId } from '#shared/contract';
import { type RunningAgent, describeEventTurn, describeProjectActivity, findLatestTurn } from '../domain/project-activity.ts';
import { parseTerminalKind } from '../domain/terminal-kinds.ts';
import type { TerminalSessions } from './ports.ts';

export interface ActivityDependencies {
  projects: Pick<ProjectRepository, 'fetch' | 'fetchAll' | 'has'>;
  terminals: Pick<TerminalSessions, 'listRunning'>;
  devaimFiles: Pick<DevaimFileStore, 'read'>;
  openConversations: Pick<OpenConversations, 'readActivity'>;
}

type TellingDependencies = ActivityDependencies & Pick<NotificationDependencies, 'notify'>;

// What the agents of each project do, by the id of the project.
export function fetchProjectActivities(dependencies: ActivityDependencies): Record<string, ProjectActivity> {
  return Object.fromEntries(dependencies.projects.fetchAll().map((project) => [project.id, readProjectActivity(dependencies, project)]));
}

// Tells the window what the agents of a project do, such as once one starts or ends.
export function tellProjectActivity(dependencies: TellingDependencies, projectId: string): void {
  const { projects, notify } = dependencies;
  // The terminals of a project end while devaim deletes it.
  if (projects.has(projectId)) {
    notify('projectActivityChanged', { projectId, activity: readProjectActivity(dependencies, projects.fetch(projectId)) });
  }
}

// An agent tells what it does in files of the .devaim folder.
export function tellActivityOfFileChange(
  dependencies: TellingDependencies,
  { projectId, fileName }: Pick<DevaimFileChange, 'projectId' | 'fileName'>,
): void {
  if (fileName === AGENT_EVENT_FILE || isActivityFile(fileName)) tellProjectActivity(dependencies, projectId);
}

function readProjectActivity(dependencies: ActivityDependencies, project: Project): ProjectActivity {
  const conversation = dependencies.openConversations.readActivity(project.id);
  const agents = [...(conversation ? [describeConversationAgent(conversation)] : []), ...listTerminalAgents(dependencies, project)];
  const lastEvent = parseAgentEvent(readFile(dependencies, project, AGENT_EVENT_FILE));
  return describeProjectActivity(agents, findLatestTurn(project.lastTurn ?? null, describeEventTurn(lastEvent, project.agentSessionId)));
}

function describeConversationAgent({ workingSince, waitingSince }: ConversationActivity): RunningAgent {
  return {
    reviewId: null,
    isWorking: workingSince !== null,
    isWaitingForUser: waitingSince !== null,
    since: waitingSince ?? workingSince,
  };
}

// The agents that run in a terminal. The terminals of a project also run its shell and its setup, which are no agents.
function listTerminalAgents(dependencies: ActivityDependencies, project: Project): RunningAgent[] {
  const prefix = buildSessionId(project.id, '');
  const buildAgent = (reviewId: string | null, activityFile: string): RunningAgent => ({
    reviewId,
    ...parseAgentActivity(readFile(dependencies, project, activityFile)),
  });
  return dependencies.terminals.listRunning(prefix).flatMap((sessionId) => {
    const target = parseTerminalKind(sessionId.slice(prefix.length));
    if (target.scope === 'review') return [buildAgent(target.reviewId, buildReviewActivityFile(target.reviewId))];
    return target.scope === 'project' && target.kind === 'agent' ? [buildAgent(null, AGENT_ACTIVITY_FILE)] : [];
  });
}

// A file that devaim cannot read says nothing. It must hide neither the other projects, nor the start of a terminal that works.
function readFile({ devaimFiles }: ActivityDependencies, project: Project, fileName: string): string | null {
  try {
    return devaimFiles.read(project, fileName);
  } catch (error) {
    console.warn(`Could not read ${fileName} of the project ${project.id}:`, error);
    return null;
  }
}
