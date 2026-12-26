import type { DevaimFileStore } from '#main/projects/application/ports.ts';
import { AGENT_FIRST_PROMPT } from '#main/projects/domain/project-brief.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import { type SkillFinderDependencies, findProjectSkills } from '#main/skills/application/find-core-skills.ts';
import type { ModelInfo, Project, ReviewSummary } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { type ReviewActivity, buildReviewActivityFile } from '#shared/review-activity.ts';
import { findModelInfo, isVariantOffered } from '../domain/model-catalog.ts';
import { buildOpencodeArgs } from '../domain/opencode-command.ts';
import { REVIEW_ACTIVITY_VARIABLE, buildReview, buildReviewPrompt } from '../domain/reviews.ts';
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

export interface ReviewLaunchDependencies extends AgentConfigDependencies, SkillFinderDependencies {
  // The plugin that tells devaim whether a review works.
  reviewPluginUrl: string;
  devaimFiles: Pick<DevaimFileStore, 'buildPath' | 'write'>;
}

export async function buildReviewLaunch(
  dependencies: AgentConfigDependencies & SkillFinderDependencies,
  project: Project,
  reviewId: string,
): Promise<TerminalLaunch> {
  const prompt = resolveReviewPrompt(dependencies, project, reviewId);
  return buildOpencodeLaunch(dependencies, project, { pluginUrls: [], sessionArgs: ['--prompt', prompt] });
}

export async function prepareAgentLaunch(
  dependencies: AgentConfigDependencies & { agentInbox: Pick<AgentInbox, 'open'> },
  project: Project,
  models: ModelInfo[] | null,
): Promise<PreparedOpencodeLaunch> {
  const prepared = await prepareSessionLaunch(dependencies, project, models);
  const env = { ...prepared.launch.env, ...dependencies.agentInbox.open(project.id) };
  return { ...prepared, launch: { ...prepared.launch, env } };
}

async function prepareSessionLaunch(
  dependencies: AgentConfigDependencies,
  project: Project,
  models: ModelInfo[] | null,
): Promise<PreparedOpencodeLaunch> {
  if (project.agentSessionId) {
    const [launch] = await Promise.all([
      buildOpencodeLaunch(dependencies, project, {
        pluginUrls: dependencies.agentPluginUrls,
        sessionArgs: ['--session', project.agentSessionId],
      }),
      alignResumedSessionModel(dependencies, project, models),
    ]);
    return { launch, createdSessionId: null, createdAgentSessionId: null };
  }
  const configContent = await buildProjectConfigContent(dependencies, project, { pluginUrls: dependencies.agentPluginUrls });
  const createdSessionId = await dependencies.opencode.createSession(project.worktreePath, buildSessionModel(project, models ?? []));
  return {
    launch: buildOpencodeLaunchWithConfig(dependencies, project, configContent, [
      '--session',
      createdSessionId,
      '--prompt',
      AGENT_FIRST_PROMPT,
    ]),
    createdSessionId,
    createdAgentSessionId: createdSessionId,
  };
}

export async function prepareReviewLaunch(
  dependencies: ReviewLaunchDependencies,
  project: Project,
  reviewId: string,
  models: ModelInfo[] | null,
): Promise<PreparedOpencodeLaunch> {
  const prompt = resolveReviewPrompt(dependencies, project, reviewId);
  const configContent = await buildProjectConfigContent(dependencies, project, { pluginUrls: [dependencies.reviewPluginUrl] });
  const activityEnv = openReviewActivity(dependencies, project, reviewId);
  const createdSessionId = await dependencies.opencode.createSession(project.worktreePath, buildSessionModel(project, models ?? []));
  const launch = buildOpencodeLaunchWithConfig(dependencies, project, configContent, ['--session', createdSessionId, '--prompt', prompt]);
  return { launch: { ...launch, env: { ...launch.env, ...activityEnv } }, createdSessionId, createdAgentSessionId: null };
}

// Says that the review works from its start on, whatever its last run left, and gives the variable that its plugin needs to
// find the file.
function openReviewActivity(
  { devaimFiles }: Pick<ReviewLaunchDependencies, 'devaimFiles'>,
  project: Project,
  reviewId: string,
): Record<string, string> {
  const file = buildReviewActivityFile(reviewId);
  devaimFiles.write(project, file, JSON.stringify({ isWorking: true } satisfies ReviewActivity));
  return { [REVIEW_ACTIVITY_VARIABLE]: devaimFiles.buildPath(project, file) };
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

async function buildOpencodeLaunch(
  dependencies: AgentConfigDependencies,
  project: Project,
  { pluginUrls, sessionArgs }: { pluginUrls: string[]; sessionArgs: string[] },
): Promise<TerminalLaunch> {
  const configContent = await buildProjectConfigContent(dependencies, project, { pluginUrls });
  return buildOpencodeLaunchWithConfig(dependencies, project, configContent, sessionArgs);
}

function buildOpencodeLaunchWithConfig(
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
