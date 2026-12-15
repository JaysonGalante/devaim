import { AGENT_FIRST_PROMPT } from '#main/projects/domain/project-brief.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import { type SkillFinderDependencies, findProjectSkills } from '#main/skills/application/find-core-skills.ts';
import type { Project, ReviewSummary } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { buildOpencodeArgs } from '../domain/opencode-command.ts';
import { buildReview, buildReviewPrompt } from '../domain/reviews.ts';
import { type AgentConfigDependencies, buildProjectConfigContent } from './agent-config.ts';
import { findTurnedOffSwitchNow } from './agent-services.ts';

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

export async function assertModelIsOn(dependencies: Parameters<typeof findTurnedOffSwitchNow>[0], model: string | null): Promise<void> {
  if (model && (await findTurnedOffSwitchNow(dependencies, model))) throw new UserFacingError('errors.agents.modelOff', { model });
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
