import { AGENT_FIRST_PROMPT } from '#main/projects/domain/project-brief.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import { type SkillFinderDependencies, findProjectSkills } from '#main/skills/application/find-core-skills.ts';
import type { Project, ReviewSummary } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { findModelInfo, isVariantOffered } from '../domain/model-catalog.ts';
import { buildOpencodeArgs } from '../domain/opencode-command.ts';
import { buildReview, buildReviewPrompt } from '../domain/reviews.ts';
import { type AgentConfigDependencies, buildProjectConfigContent } from './agent-config.ts';
import { fetchModelCatalogForCheck, findTurnedOffSwitchNow } from './agent-services.ts';

export interface TerminalLaunch {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
}

export async function buildAgentLaunch(dependencies: AgentConfigDependencies, project: Project): Promise<TerminalLaunch> {
  const sessionArgs = project.agentSessionId ? ['--session', project.agentSessionId] : ['--prompt', AGENT_FIRST_PROMPT];
  return buildOpencodeLaunch(dependencies, project, { hasAgentEvents: true, sessionArgs });
}

export async function buildReviewLaunch(
  dependencies: AgentConfigDependencies & SkillFinderDependencies,
  project: Project,
  reviewId: string,
): Promise<TerminalLaunch> {
  const skillPath = findProjectSkills(dependencies, project, 'review').find(({ skill }) => skill.name === reviewId)?.skillPath;
  if (!skillPath) throw new UserFacingError('errors.agents.skillNotFound', { skill: reviewId });
  const review = buildReview(reviewId);
  const { baseBranch } = findProjectRepository(dependencies.settings.fetch(), project);
  const prompt = buildReviewPrompt(review, { project, baseBranch, skillPath });
  return buildOpencodeLaunch(dependencies, project, { hasAgentEvents: false, sessionArgs: ['--prompt', prompt] });
}

export async function assertModelCanBeUsed(
  dependencies: Parameters<typeof fetchModelCatalogForCheck>[0],
  target: { model: string | null; variant: string | null } | (() => { model: string | null; variant: string | null }),
): Promise<void> {
  const readTarget = typeof target === 'function' ? target : () => target;
  const initial = readTarget();
  if (!initial.model) return;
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
  if (!latest.model) return;
  if (!models || !findModelInfo(models, latest.model)) {
    throw new UserFacingError('errors.agents.modelUnavailable', { model: latest.model });
  }
  if (latest.variant && !isVariantOffered(models, latest.model, latest.variant)) {
    throw new UserFacingError('errors.agents.variantUnavailable', { model: latest.model, variant: latest.variant });
  }
}

export function listReviews(dependencies: SkillFinderDependencies, project: Project): ReviewSummary[] {
  return findProjectSkills(dependencies, project, 'review').map(({ skill, skillPath }) => {
    const review = buildReview(skill.name);
    return { id: review.id, label: review.label, focus: review.focus, isAvailable: skillPath !== null };
  });
}

async function buildOpencodeLaunch(
  dependencies: AgentConfigDependencies,
  project: Project,
  { hasAgentEvents, sessionArgs }: { hasAgentEvents: boolean; sessionArgs: string[] },
): Promise<TerminalLaunch> {
  return {
    command: dependencies.opencode.binaryPath,
    args: buildOpencodeArgs([project.worktreePath, ...(project.isAutoMode ? ['--auto'] : []), ...sessionArgs]),
    cwd: project.worktreePath,
    env: {
      ...dependencies.opencode.environment(),
      OPENCODE_CONFIG_CONTENT: await buildProjectConfigContent(dependencies, project, { hasAgentEvents }),
    },
  };
}
