import type { AgentConfigDependencies } from '#main/agents/application/agent-config.ts';
import { type AgentSession, assertModelCanBeUsed, prepareAgentSession } from '#main/agents/application/agent-launch.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import { AGENT_FIRST_PROMPT } from '#main/projects/domain/project-brief.ts';
import type { Conversation, ConversationChange, DevaimEvents, Project } from '#shared/contract';
import { EMPTY_CONVERSATION, applyConversationChange } from '#shared/conversation-changes.ts';
import { createAutoMode } from './auto-mode.ts';
import type { OpenConversation, OpenConversations } from './open-conversations.ts';
import type { AgentHarness } from './ports.ts';

export interface ConversationDependencies extends AgentConfigDependencies {
  projects: ProjectRepository;
  harness: AgentHarness;
  openConversations: OpenConversations;
  // Hears what happens in the conversations.
  conversationListener: ConversationListener;
  notify(event: 'projectUpdated', project: DevaimEvents['projectUpdated']): void;
}

export interface ConversationListener {
  onChange(projectId: string, change: ConversationChange): void;
  // The agent ended by itself. The next opening starts it again.
  onEnd(projectId: string): void;
}

// Gives the conversation of a project with its agent, which starts unless it runs already.
export async function openConversation(dependencies: ConversationDependencies, projectId: string): Promise<Conversation> {
  const { read } = await dependencies.openConversations.open(projectId, () => startConversation(dependencies, projectId));
  return read();
}

async function startConversation(dependencies: ConversationDependencies, projectId: string): Promise<OpenConversation> {
  const fetchProject = () => dependencies.projects.fetch(projectId);
  const models = await assertModelCanBeUsed(dependencies, fetchProject);
  const project = fetchProject();
  const session = await prepareAgentSession(dependencies, project, models, { pluginUrls: [] });
  return session.isNew ? startNewConversation(dependencies, project, session) : startAgent(dependencies, project, session);
}

// The first message has the agent read the brief of the project. A session that does not get it is no use: the next opening
// makes another one.
async function startNewConversation(
  dependencies: ConversationDependencies,
  project: Project,
  session: AgentSession,
): Promise<OpenConversation> {
  let opened: OpenConversation | null = null;
  try {
    saveAgentSession(dependencies, project, session.sessionId);
    opened = await startAgent(dependencies, project, session);
    await opened.agent.send(AGENT_FIRST_PROMPT);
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
  { sessionId, configContent }: AgentSession,
): Promise<OpenConversation> {
  const { projects, harness, openConversations, conversationListener } = dependencies;
  assertProjectStayed(projects.fetch(project.id), project);
  let conversation = EMPTY_CONVERSATION;
  let isRestartDue = false;
  const restartIfDue = () => {
    if (!isRestartDue || conversation.isWorking) return;
    isRestartDue = false;
    void restartAgent(dependencies, project.id);
  };
  const autoMode = createAutoMode({
    isOn: () => projects.fetch(project.id).isAutoMode,
    allow: (requestId) => agent.answerPermission(requestId, { kind: 'once' }),
    show(change) {
      conversation = applyConversationChange(conversation, change);
      conversationListener.onChange(project.id, change);
      restartIfDue();
    },
  });
  const agent = await harness.start(
    { directory: project.worktreePath, sessionId, configContent },
    {
      onChange: autoMode.follow,
      onEnd() {
        openConversations.forget(project.id);
        conversationListener.onEnd(project.id);
      },
    },
  );
  conversation = agent.conversation;
  return {
    agent,
    read: () => conversation,
    restartOnceIdle() {
      isRestartDue = true;
      restartIfDue();
    },
  };
}

async function restartAgent(dependencies: ConversationDependencies, projectId: string): Promise<void> {
  const { openConversations, conversationListener } = dependencies;
  try {
    await openConversations.reopen(projectId, () => startConversation(dependencies, projectId));
  } catch (error) {
    console.warn(`Could not start the agent of ${projectId} again: ${(error as Error).message}`);
    conversationListener.onEnd(projectId);
  }
}

// The user can move the project while devaim prepares its agent, which would then run in the old folder.
function assertProjectStayed(latest: Project, project: Project): void {
  if (latest.worktreePath !== project.worktreePath) throw new Error(`Project ${project.id} moved while its agent was starting.`);
}

function saveAgentSession({ projects, notify }: ConversationDependencies, { id }: Project, sessionId: string): void {
  if (projects.fetch(id).agentSessionId) throw new Error(`Project ${id} already has an agent session.`);
  notify('projectUpdated', projects.update(id, { agentSessionId: sessionId }));
}

function forgetAgentSession({ projects, notify, opencode }: ConversationDependencies, projectId: string, sessionId: string): void {
  if (projects.has(projectId) && projects.fetch(projectId).agentSessionId === sessionId) {
    notify('projectUpdated', projects.update(projectId, { agentSessionId: null }));
  }
  opencode.deleteSession(sessionId).catch(() => {});
}
