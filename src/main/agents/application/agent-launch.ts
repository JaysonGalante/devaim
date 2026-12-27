import type { DevaimFileStore } from '#main/projects/application/ports.ts';
import { AGENT_FIRST_PROMPT } from '#main/projects/domain/project-brief.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import { type SkillFinderDependencies, findProjectSkills } from '#main/skills/application/find-core-skills.ts';
import type { ModelInfo, Project, ReviewSummary } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { AGENT_ACTIVITY_FILE, type AgentActivity, buildReviewActivityFile } from '#shared/agent-activity.ts';
import { ACTIVITY_FILE_VARIABLE } from '../domain/agent-event.ts';
import { findModelInfo, isVariantOffered } from '../domain/model-catalog.ts';
import { buildOpencodeArgs } from '../domain/opencode-command.ts';
import { buildReview, buildReviewPrompt } from '../domain/reviews.ts';
import { buildSessionModel } from '../domain/session-model.ts';
import { type AgentConfigDependencies, buildProjectConfigContent } from './agent-config.ts';
import { fetchModelCatalogForCheck, findTurnedOffSwitchNow } from './model-catalog.ts';
import type { AgentInbox } from './ports.ts';
import { alignResumedSessionModel } from './resumed-session.ts';

export interface TerminalLaunch {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
}

export interface PreparedOpencodeLaunch {
  launch: TerminalLaunch;
  createdSessionId: string | null;
  createdAgentSessionId: string | null;
}

export interface AgentSession {
  sessionId: string;
  configContent: string;
  // The agent has not read the brief of the project yet.
  isNew: boolean;
}

interface ActivityFileDependencies {
  devaimFiles: Pick<DevaimFileStore, 'buildPath' | 'write'>;
}

export interface AgentLaunchDependencies extends AgentConfigDependencies, ActivityFileDependencies {
  agentInbox: Pick<AgentInbox, 'open'>;
}

export interface ReviewLaunchDependencies extends AgentConfigDependencies, SkillFinderDependencies, ActivityFileDependencies {
  // The plugin that tells devaim whether a review works.
  reviewPluginUrl: string;
}

export async function prepareAgentLaunch(
  dependencies: AgentLaunchDependencies,
  project: Project,
  models: ModelInfo[] | null,
): Promise<PreparedOpencodeLaunch> {
  // A new agent reads its brief at once. One that goes on with its session waits for the user. The file comes before the session:
  // when devaim cannot write it, no session stays behind.
  const activityEnv = openActivity(dependencies, project, AGENT_ACTIVITY_FILE, { isWorking: project.agentSessionId === null });
  const prepared = await prepareSessionLaunch(dependencies, project, models);
  const env = { ...prepared.launch.env, ...dependencies.agentInbox.open(project.id), ...activityEnv };
  return { ...prepared, launch: { ...prepared.launch, env } };
}

async function prepareSessionLaunch(
  dependencies: AgentConfigDependencies,
  project: Project,
  models: ModelInfo[] | null,
): Promise<PreparedOpencodeLaunch> {
  const { sessionId, configContent, isNew } = await prepareAgentSession(dependencies, project, models, {
    pluginUrls: dependencies.agentPluginUrls,
  });
  const firstPrompt = isNew ? ['--prompt', AGENT_FIRST_PROMPT] : [];
  return {
    launch: buildOpencodeLaunch(dependencies, project, configContent, ['--session', sessionId, ...firstPrompt]),
    createdSessionId: isNew ? sessionId : null,
    createdAgentSessionId: isNew ? sessionId : null,
  };
}

// The session of the project, with the model that the project has now, or a new one when it has none yet.
export async function prepareAgentSession(
  dependencies: AgentConfigDependencies,
  project: Project,
  models: ModelInfo[] | null,
  { pluginUrls }: { pluginUrls: string[] },
): Promise<AgentSession> {
  const { agentSessionId } = project;
  if (agentSessionId) {
    const [configContent] = await Promise.all([
      buildProjectConfigContent(dependencies, project, { pluginUrls }),
      alignResumedSessionModel(dependencies, project, models),
    ]);
    return { sessionId: agentSessionId, configContent, isNew: false };
  }
  const configContent = await buildProjectConfigContent(dependencies, project, { pluginUrls });
  const sessionId = await dependencies.opencode.createSession(project.worktreePath, buildSessionModel(project, models ?? []));
  return { sessionId, configContent, isNew: true };
}

export async function prepareReviewLaunch(
  dependencies: ReviewLaunchDependencies,
  project: Project,
  reviewId: string,
  models: ModelInfo[] | null,
): Promise<PreparedOpencodeLaunch> {
  const prompt = resolveReviewPrompt(dependencies, project, reviewId);
  const configContent = await buildProjectConfigContent(dependencies, project, { pluginUrls: [dependencies.reviewPluginUrl] });
  const activityEnv = openActivity(dependencies, project, buildReviewActivityFile(reviewId), { isWorking: true });
  const createdSessionId = await dependencies.opencode.createSession(project.worktreePath, buildSessionModel(project, models ?? []));
  const launch = buildOpencodeLaunch(dependencies, project, configContent, ['--session', createdSessionId, '--prompt', prompt]);
  return { launch: { ...launch, env: { ...launch.env, ...activityEnv } }, createdSessionId, createdAgentSessionId: null };
}

// Says whether the agent works from its start on, whatever its last run left, and gives the variable that its plugin needs to
// find the file.
function openActivity(
  { devaimFiles }: ActivityFileDependencies,
  project: Project,
  file: string,
  { isWorking }: Pick<AgentActivity, 'isWorking'>,
): Record<string, string> {
  const activity: AgentActivity = { isWorking, isWaitingForUser: false, since: new Date().toISOString() };
  devaimFiles.write(project, file, JSON.stringify(activity));
  return { [ACTIVITY_FILE_VARIABLE]: devaimFiles.buildPath(project, file) };
}

export async function assertModelCanBeUsed(
  dependencies: Parameters<typeof fetchModelCatalogForCheck>[0],
  target: { model: string | null; variant: string | null } | (() => { model: string | null; variant: string | null }),
): Promise<ModelInfo[] | null> {
  const readTarget = typeof target === 'function' ? target : () => target;
  const initial = readTarget();
  if (!initial.model) return null;
  if (await findTurnedOffSwitchNow(dependencies, initial.model)) {
    throw new UserFacingError('errors.agents.modelOff', { model: initial.model });
  }
  const models = await fetchModelCatalogForCheck(dependencies, (catalog) => {
    const current = readTarget();
    return Boolean(
      !current.model ||
        (findModelInfo(catalog, current.model) && (!current.variant || isVariantOffered(catalog, current.model, current.variant))),
    );
  });
  const latest = readTarget();
  if (!latest.model) return null;
  if (!models || !findModelInfo(models, latest.model)) {
    throw new UserFacingError('errors.agents.modelUnavailable', { model: latest.model });
  }
  if (latest.variant && !isVariantOffered(models, latest.model, latest.variant)) {
    throw new UserFacingError('errors.agents.variantUnavailable', { model: latest.model, variant: latest.variant });
  }
  return models;
}

export function listReviews(dependencies: SkillFinderDependencies, project: Project): ReviewSummary[] {
  return findProjectSkills(dependencies, project, 'review').map(({ skill, skillPath }) => {
    const review = buildReview(skill.name);
    return { id: review.id, label: review.label, focus: review.focus, isAvailable: skillPath !== null };
  });
}

function resolveReviewPrompt(dependencies: AgentConfigDependencies & SkillFinderDependencies, project: Project, reviewId: string): string {
  const skillPath = findProjectSkills(dependencies, project, 'review').find(({ skill }) => skill.name === reviewId)?.skillPath;
  if (!skillPath) throw new UserFacingError('errors.agents.skillNotFound', { skill: reviewId });
  const review = buildReview(reviewId);
  const { baseBranch } = findProjectRepository(dependencies.settings.fetch(), project);
  return buildReviewPrompt(review, { project, baseBranch, skillPath });
}

function buildOpencodeLaunch(
  dependencies: AgentConfigDependencies,
  project: Project,
  configContent: string,
  sessionArgs: string[],
): TerminalLaunch {
  return {
    command: dependencies.opencode.binaryPath,
    args: buildOpencodeArgs([project.worktreePath, ...(project.isAutoMode ? ['--auto'] : []), ...sessionArgs]),
    cwd: project.worktreePath,
    env: {
      ...dependencies.opencode.environment(),
      OPENCODE_CONFIG_CONTENT: configContent,
    },
  };
}
