import { AGENT_FIRST_PROMPT } from '#main/projects/domain/project-brief.ts';
import { type SkillFinderDependencies, findProjectSkills } from '#main/skills/application/find-core-skills.ts';
import type { Project, ReviewSummary } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { buildReview, buildReviewPrompt } from '../domain/reviews.ts';
import { type AgentConfigDependencies, buildProjectConfigContent } from './agent-config.ts';

export interface TerminalLaunch {
  command: string;
  args: string[];
  cwd: string;
  env?: Record<string, string>;
}

export async function buildAgentLaunch(dependencies: AgentConfigDependencies, project: Project): Promise<TerminalLaunch> {
  const launch = await buildOpencodeLaunch(dependencies, project, { hasAgentEvents: true });
  const sessionArgs = project.agentSessionId ? ['--session', project.agentSessionId] : ['--prompt', AGENT_FIRST_PROMPT];
  return { ...launch, args: [...launch.args, ...sessionArgs] };
}

export async function buildReviewLaunch(
  dependencies: AgentConfigDependencies & SkillFinderDependencies,
  project: Project,
  reviewId: string,
): Promise<TerminalLaunch> {
  const skillPath = findProjectSkills(dependencies, project, 'review').find(({ skill }) => skill.name === reviewId)?.skillPath;
  if (!skillPath) throw new UserFacingError('The {skill} skill was not found on this machine.', { skill: reviewId });
  const review = buildReview(reviewId);
  const launch = await buildOpencodeLaunch(dependencies, project, { hasAgentEvents: false });
  const prompt = buildReviewPrompt(review, { project, baseBranch: dependencies.settings.fetch().baseBranch, skillPath });
  return { ...launch, args: [...launch.args, '--prompt', prompt] };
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
  configOptions: { hasAgentEvents: boolean },
): Promise<TerminalLaunch> {
  return {
    command: dependencies.opencode.binaryPath,
    args: [project.worktreePath, ...(project.model ? ['--model', project.model] : []), ...(project.isAutoMode ? ['--auto'] : [])],
    cwd: project.worktreePath,
    env: {
      ...dependencies.opencode.environment(),
      OPENCODE_CONFIG_CONTENT: await buildProjectConfigContent(dependencies, project, configOptions),
    },
  };
}
