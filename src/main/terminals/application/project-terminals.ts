import os from 'node:os';
import type { AgentConfigDependencies } from '#main/agents/application/agent-config.ts';
import {
  type AgentLaunchDependencies,
  type PreparedOpencodeLaunch,
  type ReviewLaunchDependencies,
  type TerminalLaunch,
  assertModelCanBeUsed,
  prepareAgentLaunch,
  prepareReviewLaunch,
} from '#main/agents/application/agent-launch.ts';
import type { AgentInbox, ClaudeCodeGateway } from '#main/agents/application/ports.ts';
import { buildOpencodeArgs } from '#main/agents/domain/opencode-command.ts';
import { sendMessage } from '#main/conversations/application/act-on-conversation.ts';
import type { OpenConversations } from '#main/conversations/application/open-conversations.ts';
import { type NotificationDependencies, notifyUser } from '#main/notifications/application/notify-user.ts';
import { buildSetupFailedNotificationDraft } from '#main/notifications/domain/notification.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import { type DevaimEvents, type Project, type TerminalStartRequest, type TerminalStartResult, buildSessionId } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { buildClaudeInstallCommand, buildInstallCommand } from '../domain/install-commands.ts';
import { type GlobalTerminalKind, type TerminalTarget, parseTerminalKind } from '../domain/terminal-kinds.ts';
import type { TerminalSessions } from './ports.ts';
import { type ActivityDependencies, tellProjectActivity } from './project-activities.ts';

const inFlightStarts = new WeakMap<TerminalSessions, Map<string, Promise<TerminalStartResult>>>();

export type Notify = <Event extends keyof DevaimEvents>(event: Event, payload: DevaimEvents[Event]) => void;

interface TerminalDependencies extends AgentLaunchDependencies, ReviewLaunchDependencies, NotificationDependencies {
  projects: ProjectRepository;
  terminals: TerminalSessions;
  devaimFiles: AgentLaunchDependencies['devaimFiles'] & ActivityDependencies['devaimFiles'];
  openConversations: ActivityDependencies['openConversations'];
  notify: Notify;
  claude: AgentConfigDependencies['claude'] & Pick<ClaudeCodeGateway, 'findExecutable' | 'installerUrl'>;
}

export async function startTerminal(dependencies: TerminalDependencies, request: TerminalStartRequest): Promise<TerminalStartResult> {
  const sessionId = buildSessionId(request.projectId, request.kind);
  const attach = () => ({ sessionId, ...dependencies.terminals.attach(sessionId, request.cols, request.rows) });
  const starts = getInFlightStarts(dependencies.terminals);
  while (true) {
    if (dependencies.terminals.isRunning(sessionId)) return attach();
    const inFlight = starts.get(sessionId);
    if (inFlight) {
      await inFlight;
      continue;
    }
    const starting = launchTerminal(dependencies, request, sessionId, attach);
    starts.set(sessionId, starting);
    try {
      const started = await starting;
      if (request.projectId) tellProjectActivity(dependencies, request.projectId);
      return started;
    } finally {
      if (starts.get(sessionId) === starting) starts.delete(sessionId);
    }
  }
}

interface SendingDependencies {
  projects: Pick<ProjectRepository, 'fetch'>;
  terminals: Pick<TerminalSessions, 'isRunning'>;
  agentInbox: Pick<AgentInbox, 'send'>;
  openConversations: Pick<OpenConversations, 'find'>;
}

// Gives a message of devaim to the agent of the project, in its conversation or in its terminal. It never types the message in the
// terminal: the Enter key would answer a permission that the agent asks for.
export async function sendToAgent(dependencies: SendingDependencies, projectId: string, message: string): Promise<void> {
  const { projects, terminals, agentInbox, openConversations } = dependencies;
  if (openConversations.find(projectId)) return sendMessage(dependencies, projectId, message);
  if (!terminals.isRunning(buildSessionId(projectId, 'agent'))) throw new UserFacingError('errors.terminals.agentNotRunning');
  await agentInbox.send(projectId, { sessionId: projects.fetch(projectId).agentSessionId, text: message });
}

// Ends the agents of the projects, and all that runs in their terminals.
export async function stopProjectPrograms(
  {
    terminals,
    openConversations,
  }: { terminals: Pick<TerminalSessions, 'stopWithPrefix'>; openConversations: Pick<OpenConversations, 'close'> },
  projectIds: string[],
): Promise<void> {
  await Promise.all([openConversations.close(projectIds), ...projectIds.map((projectId) => terminals.stopWithPrefix(`${projectId}:`))]);
}

async function launchTerminal(
  dependencies: TerminalDependencies,
  { projectId, kind, cols, rows }: TerminalStartRequest,
  sessionId: string,
  attach: () => TerminalStartResult,
): Promise<TerminalStartResult> {
  const target = parseTerminalKind(kind);
  const project = projectId ? dependencies.projects.fetch(projectId) : null;
  const { launch, createdSessionId, createdAgentSessionId } = await buildTerminalLaunch(dependencies, target, project);
  const discardCreatedSession = () => {
    if (createdSessionId) dependencies.opencode.deleteSession?.(createdSessionId).catch(() => {});
  };
  let isAgentSessionSaved = false;
  try {
    if (launch.command === dependencies.opencode.binaryPath) await dependencies.opencode.waitForDatabase();
    if (dependencies.terminals.isRunning(sessionId)) {
      discardCreatedSession();
      return attach();
    }
    if (project) {
      const latestProject = dependencies.projects.fetch(project.id);
      if (latestProject.worktreePath !== launch.cwd) throw new Error(`Project ${project.id} moved while starting its terminal.`);
      if (createdAgentSessionId && latestProject.agentSessionId) {
        throw new Error(`Project ${project.id} already has an agent session.`);
      }
      if (createdAgentSessionId) {
        dependencies.notify('projectUpdated', dependencies.projects.update(project.id, { agentSessionId: createdAgentSessionId }));
        isAgentSessionSaved = true;
      }
    }
    const result = dependencies.terminals.start(
      sessionId,
      { ...launch, cols, rows },
      {
        onData: (launchId, data) => dependencies.notify('terminalData', { sessionId, launchId, data }),
        onExit: (launchId, { exitCode, isStoppedByDevaim }) => {
          dependencies.notify('terminalExit', { sessionId, launchId, exitCode });
          if (project && kind === 'setup' && !isStoppedByDevaim) finishSetup(dependencies, project.id, exitCode);
          if (project) tellProjectActivity(dependencies, project.id);
        },
      },
    );
    return { sessionId, ...result };
  } catch (error) {
    if (isAgentSessionSaved && project && dependencies.projects.has(project.id)) {
      dependencies.notify('projectUpdated', dependencies.projects.update(project.id, { agentSessionId: null }));
    }
    discardCreatedSession();
    throw error;
  }
}

async function buildTerminalLaunch(
  dependencies: TerminalDependencies,
  target: TerminalTarget,
  project: Project | null,
): Promise<PreparedOpencodeLaunch> {
  const { settings, opencode, claude, system } = dependencies;
  const withoutSession = (launch: TerminalLaunch): PreparedOpencodeLaunch => ({
    launch,
    createdSessionId: null,
    createdAgentSessionId: null,
  });
  if (target.scope === 'global') return withoutSession({ ...buildGlobalCommand(target.kind, { claude }), cwd: os.homedir() });
  if (target.scope === 'mcp-auth')
    return withoutSession({
      command: opencode.binaryPath,
      args: buildOpencodeArgs(['mcp', 'auth', target.serverName]),
      cwd: settings.fetch().repoPath,
      env: opencode.environment(),
    });
  if (!project) throw new Error('This terminal needs a project.');
  if (target.scope === 'review' || target.kind === 'agent') {
    const models = await assertModelCanBeUsed(dependencies, () => dependencies.projects.fetch(project.id));
    if (target.scope === 'review') {
      return prepareReviewLaunch(dependencies, dependencies.projects.fetch(project.id), target.reviewId, models);
    }
    return prepareAgentLaunch(dependencies, dependencies.projects.fetch(project.id), models);
  }
  if (target.kind === 'setup')
    return withoutSession({
      command: system.userShell,
      args: ['-l', '-i', '-c', findProjectRepository(settings.fetch(), project).setupCommand],
      cwd: project.worktreePath,
    });
  return withoutSession({ command: system.userShell, args: ['-l'], cwd: project.worktreePath });
}

function getInFlightStarts(terminals: TerminalSessions): Map<string, Promise<TerminalStartResult>> {
  let starts = inFlightStarts.get(terminals);
  if (!starts) {
    starts = new Map();
    inFlightStarts.set(terminals, starts);
  }
  return starts;
}

function buildGlobalCommand(
  kind: GlobalTerminalKind,
  { claude }: { claude: Pick<ClaudeCodeGateway, 'findExecutable' | 'installerUrl'> },
): { command: string; args: string[]; env?: Record<string, string> } {
  const commands: Record<GlobalTerminalKind, { command: string; args: string[]; env?: Record<string, string> }> = {
    'claude-install': buildClaudeInstallCommand(process.platform, claude.installerUrl),
    'claude-login': { command: claude.findExecutable() ?? 'claude', args: ['auth', 'login', '--claudeai'] },
    'gh-login': { command: 'gh', args: ['auth', 'login'] },
    'gcloud-install': buildInstallCommand('gcloud-install', process.platform),
    'gcloud-login': { command: 'gcloud', args: ['auth', 'application-default', 'login'] },
    'ollama-install': buildInstallCommand('ollama-install', process.platform),
    'ollama-serve': { command: 'ollama', args: ['serve'] },
  };
  return commands[kind];
}

function finishSetup(dependencies: TerminalDependencies, projectId: string, exitCode: number): void {
  if (!dependencies.projects.has(projectId)) return;
  const project = dependencies.projects.update(projectId, { status: exitCode === 0 ? 'ready' : 'setup-failed' });
  dependencies.notify('projectUpdated', project);
  if (exitCode !== 0) notifyUser(dependencies, buildSetupFailedNotificationDraft(project));
}
