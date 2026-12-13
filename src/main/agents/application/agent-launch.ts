import path from 'node:path';
import type { ReviewSummary } from '../../../shared/contract/agents.ts';
import type { Project } from '../../../shared/contract/projects.ts';
import { UserFacingError } from '../../../shared/errors.ts';
import { AGENT_FIRST_PROMPT } from '../../projects/domain/project-brief.ts';
import { REVIEWS, type Review, buildReviewPrompt, findReview } from '../domain/reviews.ts';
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
  dependencies: AgentConfigDependencies,
  project: Project,
  reviewId: string,
): Promise<TerminalLaunch> {
  const review = findReview(reviewId);
  const skillPath = findReviewSkillPath(dependencies, review, project);
  if (!skillPath) throw new UserFacingError('The {skill} skill was not found on this machine.', { skill: review.skill });
  const launch = await buildOpencodeLaunch(dependencies, project, { hasAgentEvents: false });
  const prompt = buildReviewPrompt(review, { project, baseBranch: dependencies.settings.fetch().baseBranch, skillPath });
  return { ...launch, args: [...launch.args, '--prompt', prompt] };
}

export function listReviews(dependencies: AgentConfigDependencies, project: Project): ReviewSummary[] {
  return REVIEWS.map((review) => ({
    id: review.id,
    label: review.label,
    focus: review.focus,
    isAvailable: findReviewSkillPath(dependencies, review, project) !== null,
  }));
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

function findReviewSkillPath({ claude, system }: AgentConfigDependencies, review: Review, project: Project): string | null {
  if (review.origin === 'plugin') return claude.findPluginSkillPath(review.skill);
  const skillPath = path.join(project.worktreePath, '.claude', 'skills', review.skill, 'SKILL.md');
  return system.fileExists(skillPath) ? skillPath : null;
}
