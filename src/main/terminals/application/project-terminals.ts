import os from 'node:os';
import type { AgentConfigDependencies } from '#main/agents/application/agent-config.ts';
import { type TerminalLaunch, assertModelIsOn, buildAgentLaunch, buildReviewLaunch } from '#main/agents/application/agent-launch.ts';
import { waitForAgentSessionId } from '#main/agents/application/agent-services.ts';
import { alignResumedSessionModel } from '#main/agents/application/resumed-session.ts';
import type { ClaudeCodeGateway, OpencodeGateway } from '#main/agents/application/ports.ts';
import { buildOpencodeArgs } from '#main/agents/domain/opencode-command.ts';
import { type NotificationDependencies, notifyUser } from '#main/notifications/application/notify-user.ts';
import { buildSetupFailedNotificationDraft } from '#main/notifications/domain/notification.ts';
import type { ProjectRepository } from '#main/projects/application/ports.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import type { SkillFinderDependencies } from '#main/skills/application/find-core-skills.ts';
import { type DevaimEvents, type Project, type TerminalStartRequest, type TerminalStartResult, buildSessionId } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { buildClaudeInstallCommand, buildInstallCommand } from '../domain/install-commands.ts';
import { type GlobalTerminalKind, type TerminalTarget, parseTerminalKind } from '../domain/terminal-kinds.ts';
import type { TerminalSessions } from './ports.ts';

const SUBMIT_DELAY_MS = 150;

export type Notify = <Event extends keyof DevaimEvents>(event: Event, payload: DevaimEvents[Event]) => void;

interface TerminalDependencies extends AgentConfigDependencies, NotificationDependencies, SkillFinderDependencies {
  projects: ProjectRepository;
  terminals: TerminalSessions;
  notify: Notify;
  claude: AgentConfigDependencies['claude'] & Pick<ClaudeCodeGateway, 'findExecutable' | 'installerUrl'>;
}

export async function startTerminal(
  dependencies: TerminalDependencies,
  { projectId, kind, cols, rows }: TerminalStartRequest,
): Promise<TerminalStartResult> {
  const target = parseTerminalKind(kind);
  const sessionId = buildSessionId(projectId, kind);
  const attach = () => ({ sessionId, ...dependencies.terminals.attach(sessionId, cols, rows) });
  if (dependencies.terminals.isRunning(sessionId)) return attach();

  const project = projectId ? dependencies.projects.fetch(projectId) : null;
  const launch = await buildTerminalLaunch(dependencies, target, project);
  if (launch.command === dependencies.opencode.binaryPath) await dependencies.opencode.waitForDatabase();
  if (dependencies.terminals.isRunning(sessionId)) return attach();
  const launchedAt = Date.now();
  const result = dependencies.terminals.start(
    sessionId,
    { ...launch, cols, rows },
    {
      onData: (launchId, data) => dependencies.notify('terminalData', { sessionId, launchId, data }),
      onExit: (launchId, { exitCode, isStoppedByDevaim }) => {
        dependencies.notify('terminalExit', { sessionId, launchId, exitCode });
        if (project && kind === 'setup' && !isStoppedByDevaim) finishSetup(dependencies, project.id, exitCode);
      },
    },
  );
  if (project && kind === 'agent' && !project.agentSessionId) recordAgentSessionId(dependencies, project, launchedAt);
  return { sessionId, ...result };
}

export async function sendToAgent(
  { terminals }: { terminals: Pick<TerminalSessions, 'write'> },
  projectId: string,
  message: string,
): Promise<void> {
  const sessionId = buildSessionId(projectId, 'agent');
  if (!terminals.write(sessionId, message)) throw new UserFacingError('errors.terminals.agentNotRunning');
  await new Promise((resolve) => setTimeout(resolve, SUBMIT_DELAY_MS));
  terminals.write(sessionId, '\r');
}

export async function stopProjectTerminals(
  { terminals }: { terminals: Pick<TerminalSessions, 'stopWithPrefix'> },
  projectIds: string[],
): Promise<void> {
  await Promise.all(projectIds.map((projectId) => terminals.stopWithPrefix(`${projectId}:`)));
}

async function buildTerminalLaunch(
  dependencies: TerminalDependencies,
  target: TerminalTarget,
  project: Project | null,
): Promise<TerminalLaunch> {
  const { settings, opencode, claude, system } = dependencies;
  if (target.scope === 'global') return { ...buildGlobalCommand(target.kind, { opencode, claude }), cwd: os.homedir() };
  if (target.scope === 'mcp-auth')
    return {
      command: opencode.binaryPath,
      args: buildOpencodeArgs(['mcp', 'auth', target.serverName]),
      cwd: settings.fetch().repoPath,
      env: opencode.environment(),
    };
  if (!project) throw new Error('This terminal needs a project.');
  if (target.scope === 'review' || target.kind === 'agent') await assertModelIsOn(dependencies, project.model);
  if (target.scope === 'review') return buildReviewLaunch(dependencies, project, target.reviewId);
  if (target.kind === 'agent') {
    await alignResumedSessionModel(dependencies, project);
    return buildAgentLaunch(dependencies, dependencies.projects.fetch(project.id));
  }
  if (target.kind === 'setup')
    return {
      command: system.userShell,
      args: ['-l', '-i', '-c', findProjectRepository(settings.fetch(), project).setupCommand],
      cwd: project.worktreePath,
    };
  return { command: system.userShell, args: ['-l'], cwd: project.worktreePath };
}

function buildGlobalCommand(
  kind: GlobalTerminalKind,
  {
    opencode,
    claude,
  }: { opencode: Pick<OpencodeGateway, 'binaryPath' | 'environment'>; claude: Pick<ClaudeCodeGateway, 'findExecutable' | 'installerUrl'> },
): { command: string; args: string[]; env?: Record<string, string> } {
  const commands: Record<GlobalTerminalKind, { command: string; args: string[]; env?: Record<string, string> }> = {
    'provider-login': { command: opencode.binaryPath, args: buildOpencodeArgs(['auth', 'login']), env: opencode.environment() },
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

function recordAgentSessionId(dependencies: TerminalDependencies, project: Project, launchedAt: number): void {
  waitForAgentSessionId(dependencies, project.worktreePath, launchedAt)
    .then((agentSessionId) => {
      if (!agentSessionId || !dependencies.projects.has(project.id)) return;
      if (dependencies.projects.fetch(project.id).worktreePath !== project.worktreePath) return;
      dependencies.notify('projectUpdated', dependencies.projects.update(project.id, { agentSessionId }));
    })
    .catch((error: Error) => console.warn(`Could not record the agent session of ${project.id}: ${error.message}`));
}
