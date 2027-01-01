import type { Project, QuickPromptSummary } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import { type Text, rawText, text } from '#shared/i18n/text.ts';

export function promptTitle(prompt: QuickPromptSummary): Text {
  return prompt.title === null ? text('quickPrompts.new') : rawText(prompt.title);
}

// Two Free projects from the same prompt start with the same title. A branch can also occur in several repositories.
export function promptProjectNames(project: Project, projects: readonly Project[]) {
  const {
    issue: { title },
    branch,
    worktreePath,
  } = project;
  const others = projects.filter(({ id, issue }) => id !== project.id && issue.title === title);
  const sameBranch = others.some((other) => other.branch === branch);
  const destination = sameBranch ? `${title} · ${branch} · ${worktreePath}` : `${title} · ${branch}`;
  return { option: others.length ? destination : title, destination };
}

export function promptContextLabel({ context }: QuickPromptSummary): Text {
  switch (context.kind) {
    case 'none':
      return text('quickPrompts.none');
    case 'project':
    case 'repository':
      return rawText(context.label);
    default:
      throw new UnreachableCaseError(context);
  }
}
