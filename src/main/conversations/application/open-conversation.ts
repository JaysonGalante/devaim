import {
  type AgentSession,
  type AgentSessionDependencies,
  assertModelCanBeUsed,
  prepareAgentSession,
} from '#main/agents/application/agent-launch.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import type {
  Conversation,
  ConversationChange,
  DevaimEvents,
  EndedTurn,
  OpenedConversation,
  PlanResultReference,
  Project,
  ProjectPromptHandoff,
} from '#shared/contract';
import { EMPTY_CONVERSATION, applyConversationChange, findImplementationRequest, isPendingHandoff } from '#shared/conversation-changes.ts';
import { UserFacingError } from '#shared/errors.ts';
import { type Text, text } from '#shared/i18n/text.ts';
import { type AgentMessage, FIRST_MESSAGE } from '../domain/agent-message.ts';
import { RESTING_ACTIVITY, findEndedTurn, followActivity } from '../domain/conversation-activity.ts';
import { createAutoMode } from './auto-mode.ts';
import type { OpenConversation, OpenConversations } from './open-conversations.ts';
import type { AgentHarness, ConversationListener } from './ports.ts';
import { deliverQuickPrompts, forgetCancelledQuickPrompt, queueQuickPrompt } from './receive-quick-prompt.ts';

export interface ConversationDependencies extends AgentSessionDependencies {
  projects: ProjectRepository;
  harness: AgentHarness;
  openConversations: OpenConversations;
  conversationListener: ConversationListener;
  notify(event: 'projectUpdated', project: DevaimEvents['projectUpdated']): void;
}

// Gives the conversation of a project with its agent, which starts unless it runs already.
export async function openConversation(dependencies: ConversationDependencies, projectId: string): Promise<OpenedConversation> {
  const opened = await openProjectAgent(dependencies, projectId);
  // The pending handoff reports its own failure. Opening the conversation must not depend on its delivery.
  void deliverQuickPrompts(dependencies, projectId, opened).catch(() => {});
  return opened.read();
}

export async function sendQuickPromptHandoffs(
  dependencies: ConversationDependencies,
  projectId: string,
  handoff: ProjectPromptHandoff,
): Promise<void> {
  const { projects, openConversations } = dependencies;
  const project = projects.fetch(projectId);
  if (project.status !== 'ready') {
    queueQuickPrompt(projects, projectId, handoff);
    dependencies.notify('projectUpdated', projects.fetch(projectId));
    return;
  }
  // A failed startup must not leave a new share waiting for the next time the project opens.
  const opening = openProjectAgent(dependencies, projectId, { isBriefGiven: project.type !== 'free' });
  const opened = await opening;
  // If an older delivery fails, the new one has not been attempted and should stay with its sender.
  if (projects.fetch(projectId).quickPromptHandoffs?.some((item) => item.id !== handoff.id && isPendingHandoff(item))) {
    await deliverQuickPrompts(dependencies, projectId, opened);
  }
  if (opening !== openConversations.find(projectId)) throw new UserFacingError('errors.agents.agentEnded');
  const retryId = queueQuickPrompt(projects, projectId, handoff);
  await deliverQuickPrompts(dependencies, projectId, opened, retryId);
}

function openProjectAgent(
  dependencies: ConversationDependencies,
  projectId: string,
  options?: { isBriefGiven: boolean },
): Promise<OpenConversation> {
  return dependencies.openConversations.open(projectId, () => startConversation(dependencies, projectId, options));
}

// Starts another agent in place of the one that runs, for what it reads only when it starts, or because it hangs.
export async function restartAgent(dependencies: ConversationDependencies, projectId: string): Promise<OpenedConversation> {
  dependencies.openConversations.restart(projectId, () => startConversation(dependencies, projectId));
  return openConversation(dependencies, projectId);
}

// Leaves the conversation of the project for a new one, where nothing runs until the user says so. OpenCode keeps the last one, unless it
// is what is gone. The project does too, when the new one cannot start.
export async function startNewConversation(dependencies: ConversationDependencies, projectId: string): Promise<OpenedConversation> {
  const { projects, openConversations } = dependencies;
  openConversations.restart(projectId, async () => {
    const { agentSessionId: lastSessionId } = projects.fetch(projectId);
    changeAgentSession(dependencies, projectId, null);
    try {
      return await startConversation(dependencies, projectId, { isBriefGiven: false });
    } catch (error) {
      if (projects.has(projectId) && projects.fetch(projectId).agentSessionId === null) {
        changeAgentSession(dependencies, projectId, lastSessionId);
      }
      throw error;
    }
  });
  return openConversation(dependencies, projectId);
}

async function startConversation(
  dependencies: ConversationDependencies,
  projectId: string,
  { isBriefGiven = true }: { isBriefGiven?: boolean } = {},
): Promise<OpenConversation> {
  const fetchProject = () => dependencies.projects.fetch(projectId);
  const models = await assertModelCanBeUsed(dependencies, fetchProject);
  const project = fetchProject();
  const session = await prepareAgentSession(dependencies, project, models);
  if (!session.isNew) return startAgent(dependencies, project, session);
  // To create a project says to start on it. Once an agent has worked on it, the user says it again, such as after they deleted its
  // conversation.
  const isFirstConversation = project.lastTurn === undefined;
  const hasFreePrompt = project.type === 'free' && project.quickPromptHandoffs?.some(({ transcript }) => transcript !== null);
  return startSession(dependencies, project, session, {
    firstMessage: isBriefGiven && isFirstConversation && !hasFreePrompt ? FIRST_MESSAGE : null,
  });
}

// A session that does not start, or does not get its first message, is no use: the next opening makes another one.
async function startSession(
  dependencies: ConversationDependencies,
  project: Project,
  session: AgentSession,
  { firstMessage }: { firstMessage: AgentMessage | null },
): Promise<OpenConversation> {
  let opened: OpenConversation | null = null;
  try {
    saveAgentSession(dependencies, project, session.sessionId);
    opened = await startAgent(dependencies, project, session);
    if (firstMessage) await opened.agent.send(firstMessage);
    return opened;
  } catch (error) {
    await opened?.agent.close();
    forgetAgentSession(dependencies, project.id, session.sessionId);
    throw error;
  }
}

async function startAgent(
  dependencies: ConversationDependencies,
  project: Project,
  { sessionId, configContent, hasSteps }: AgentSession,
): Promise<OpenConversation> {
  const { projects, harness, openConversations, conversationListener } = dependencies;
  const latest = projects.fetch(project.id);
  assertProjectStayed(latest, project);
  let opened: OpenedConversation = { conversation: EMPTY_CONVERSATION, changeNumber: openConversations.numberChange() };
  let restart: 'none' | 'due' | 'started' = 'none';
  let stopping: Promise<void> | null = null;
  let hasEnded = false;
  const restartIfDue = () => {
    if (restart !== 'due' || hasEnded || stopping || opened.conversation.isWorking) return;
    restart = 'started';
    openConversations.restart(project.id, () => startConversation(dependencies, project.id));
  };
  const show = (change: ConversationChange) => {
    opened = { conversation: applyConversationChange(opened.conversation, change), changeNumber: openConversations.numberChange() };
    if (change.kind === 'message-taken-back') forgetCancelledQuickPrompt(dependencies, project.id, change.messageId);
    if (change.kind === 'implementation-changed' && (change.state === 'finished' || change.state === 'interrupted')) {
      saveImplementationOutcome(dependencies, project.id, sessionId, change.implementationId, change.state);
    }
    conversationListener.onChange(project.id, { change, changeNumber: opened.changeNumber });
    followConversation(dependencies, project.id, opened.conversation);
    restartIfDue();
  };
  const autoMode = createAutoMode({
    isOn: () => projects.fetch(project.id).isAutoMode,
    allow: (requestId) => agent.answerPermission(requestId, { kind: 'once' }),
    show,
  });
  const agent = await harness.start(
    {
      directory: project.worktreePath,
      sessionId,
      configContent,
      ...(latest.queuedPlanResults?.length && { queuedPlanResults: latest.queuedPlanResults }),
    },
    {
      onChange(change) {
        // Without the tool, a model can still copy a call that it made before.
        if (hasSteps || change.kind !== 'todo-list-changed') autoMode.follow(change);
      },
      onPlanResult: (result, isQueued) => saveQueuedPlanResult(projects, project.id, sessionId, result, isQueued),
      onMove: (directory) => conversationListener.onMove(project.id, directory),
      onEnd,
    },
  );
  opened = { ...opened, conversation: restoreImplementation(dependencies, project.id, sessionId, agent.conversation) };
  openConversations.keepActivity(project.id, RESTING_ACTIVITY);
  // The last agent may have worked until its end.
  conversationListener.onActivityChange(project.id);
  // The user turned the steps off since the last agent left some. The window still shows them when this agent starts by itself.
  if (!hasSteps && agent.conversation.todoList.length > 0) show({ kind: 'todo-list-changed', todoList: [] });
  return {
    agent,
    read: () => opened,
    hasRestart: () => restart !== 'none',
    restartOnceIdle,
    stop,
    waitForStop: async () => stopping?.catch(() => {}),
  };

  function restartOnceIdle(): void {
    if (restart === 'none') restart = 'due';
    restartIfDue();
  }

  function stop(): Promise<void> {
    stopping ??= agent.stop().finally(() => {
      stopping = null;
      restartIfDue();
    });
    return stopping;
  }

  function onEnd(): void {
    hasEnded = true;
    const saved = findSessionApproval(projects, project.id, sessionId);
    if (saved) {
      const { implementationId } = saved.approval;
      const state = findImplementationRequest(opened.conversation, implementationId);
      if (state === 'started' || state === 'delivered') show({ kind: 'implementation-changed', implementationId, state: 'interrupted' });
    }
    if (opened.conversation.isWorking) {
      const turn: EndedTurn = { endedAt: new Date().toISOString(), outcome: 'failed' };
      endTurn(dependencies, project.id, turn, text('notifications.agentError.ended'));
    }
    openConversations.forget(project.id);
  }
}

function saveQueuedPlanResult(
  projects: ProjectRepository,
  projectId: string,
  sessionId: string,
  result: PlanResultReference,
  isQueued: boolean,
): void {
  if (!projects.has(projectId)) return;
  const project = projects.fetch(projectId);
  if (project.agentSessionId !== sessionId) return;
  const queued = project.queuedPlanResults ?? [];
  const isSame = ({ sessionId, inboxId }: PlanResultReference) => sessionId === result.sessionId && inboxId === result.inboxId;
  if (isQueued === queued.some(isSame)) return;
  const next = isQueued ? [...queued, result] : queued.filter((one) => !isSame(one));
  projects.update(projectId, { queuedPlanResults: next.length ? next : undefined });
}

function restoreImplementation(
  dependencies: ConversationDependencies,
  projectId: string,
  sessionId: string,
  conversation: Conversation,
): Conversation {
  const saved = findSessionApproval(dependencies.projects, projectId, sessionId);
  if (!saved) return conversation;
  const { implementationId, outcome } = saved.approval;
  // A new server has no running turn. An earlier delivered request without an observed outcome was interrupted.
  if (!outcome && findImplementationRequest(conversation, implementationId) !== 'delivered') return conversation;
  const state = outcome ?? 'interrupted';
  saveImplementationOutcome(dependencies, projectId, sessionId, implementationId, state);
  return applyConversationChange(conversation, { kind: 'implementation-changed', implementationId, state });
}

function saveImplementationOutcome(
  { projects, notify }: ConversationDependencies,
  projectId: string,
  sessionId: string,
  implementationId: string,
  outcome: 'finished' | 'interrupted',
): void {
  const saved = findSessionApproval(projects, projectId, sessionId);
  if (!saved) return;
  const { project, approval } = saved;
  if (project.agentSessionId !== sessionId || approval.implementationId !== implementationId) return;
  if (approval.outcome !== outcome) notify('projectUpdated', projects.update(projectId, { planApproval: { ...approval, outcome } }));
}

function findSessionApproval(projects: ProjectRepository, projectId: string, sessionId: string) {
  if (!projects.has(projectId)) return;
  const project = projects.fetch(projectId);
  const approval = project.planApproval;
  if (approval?.sessionId === sessionId) return { project, approval };
}

// Tells when the agent begins to do something else.
function followConversation(dependencies: ConversationDependencies, projectId: string, conversation: Conversation): void {
  const { openConversations, conversationListener } = dependencies;
  const activity = openConversations.readActivity(projectId);
  // devaim has just closed the conversation.
  if (!activity) return;
  const now = new Date().toISOString();
  const next = followActivity(activity, conversation, now);
  if (next === activity) return;
  openConversations.keepActivity(projectId, next);
  const ended = findEndedTurn(activity, conversation, now);
  if (ended) endTurn(dependencies, projectId, ended.turn, ended.reason);
  conversationListener.onActivityChange(projectId);
}

// The project keeps its last turn, which the user may not have seen when devaim quits.
function endTurn(
  { projects, conversationListener }: ConversationDependencies,
  projectId: string,
  lastTurn: EndedTurn,
  reason: Text | string,
): void {
  projects.update(projectId, { lastTurn });
  conversationListener.onTurnEnd(projectId, lastTurn, reason);
}

// The user can move the project while devaim prepares its agent, which would then run in the old folder.
function assertProjectStayed(latest: Project, project: Project): void {
  if (latest.worktreePath !== project.worktreePath) throw new Error(`Project ${project.id} moved while its agent was starting.`);
}

function saveAgentSession(dependencies: ConversationDependencies, { id }: Project, sessionId: string): void {
  if (dependencies.projects.fetch(id).agentSessionId) throw new Error(`Project ${id} already has an agent session.`);
  changeAgentSession(dependencies, id, sessionId);
}

function forgetAgentSession(dependencies: ConversationDependencies, projectId: string, sessionId: string): void {
  const { projects, opencode } = dependencies;
  if (projects.has(projectId) && projects.fetch(projectId).agentSessionId === sessionId) changeAgentSession(dependencies, projectId, null);
  opencode.deleteSession(sessionId).catch(() => {});
}

function changeAgentSession({ projects, notify }: ConversationDependencies, projectId: string, agentSessionId: string | null): void {
  notify('projectUpdated', projects.update(projectId, { agentSessionId }));
}
