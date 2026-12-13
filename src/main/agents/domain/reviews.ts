import type { Project } from '#shared/contract';

export interface Review {
  id: string;
  label: string;
  focus: string;
}

export const KNOWN_REVIEW_TEXTS: Record<string, Pick<Review, 'label' | 'focus'>> = {
  'functional-review': {
    label: 'Functional review',
    focus: 'Review the change in the running app, as a user would. Ask me before you create or change a test container.',
  },
  'accessibility-check': {
    label: 'Accessibility check',
    focus: 'Check each UI component that the branch changes against WCAG 2.2 AA.',
  },
  'fresh-review': {
    label: 'Fresh review',
    focus: 'Review the pull request of this branch with fresh eyes, as if you never saw the work. Find it with `gh pr view`.',
  },
  'ui-regression-hunt': {
    label: 'UI regression hunt',
    focus: 'Hunt for UI regressions that the branch can cause on other screens.',
  },
};

export const GENERIC_REVIEW_FOCUS = 'Review the work of this branch with this skill.';

export function buildReview(skillName: string): Review {
  const knownTexts = KNOWN_REVIEW_TEXTS[skillName];
  return { id: skillName, label: knownTexts?.label ?? skillName, focus: knownTexts?.focus ?? GENERIC_REVIEW_FOCUS };
}

export function buildReviewPrompt(
  review: Review,
  { project, baseBranch, skillPath }: { project: Project; baseBranch: string; skillPath: string },
): string {
  return [
    `Review the work on branch ${project.branch}, compared with origin/${baseBranch}.`,
    `Use the ${review.id} skill: its instructions are in ${skillPath}.`,
    review.focus,
    `Do not post anything on GitHub. Write your report in .devaim/reviews/${review.id}.md:`,
    'a one-line verdict first, then the findings, most severe first.',
  ].join(' ');
}
