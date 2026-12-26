import type { Project } from '#shared/contract';
import { renderEnglish } from '#shared/i18n/render-text.ts';
import { type MessageKey, type Text, rawText, text } from '#shared/i18n/text.ts';
import { FUNCTIONAL_REVIEW_ID } from '#shared/review-report.ts';

// The variable that gives a review the path of its activity file (src/shared/review-activity.ts).
export const REVIEW_ACTIVITY_VARIABLE = 'DEVAIM_REVIEW_ACTIVITY_FILE';

export interface Review {
  id: string;
  label: Text;
  focus: MessageKey;
}

const KNOWN_REVIEW_TEXTS: Record<string, { label: MessageKey; focus: MessageKey }> = {
  [FUNCTIONAL_REVIEW_ID]: { label: 'domain.reviews.functionalReview.label', focus: 'domain.reviews.functionalReview.focus' },
  'accessibility-check': { label: 'domain.reviews.accessibilityCheck.label', focus: 'domain.reviews.accessibilityCheck.focus' },
  'fresh-review': { label: 'domain.reviews.freshReview.label', focus: 'domain.reviews.freshReview.focus' },
  'ui-regression-hunt': { label: 'domain.reviews.uiRegressionHunt.label', focus: 'domain.reviews.uiRegressionHunt.focus' },
};

export function buildReview(skillName: string): Review {
  const knownTexts = KNOWN_REVIEW_TEXTS[skillName];
  return {
    id: skillName,
    label: knownTexts ? text(knownTexts.label) : rawText(skillName),
    focus: knownTexts?.focus ?? 'domain.reviews.otherSkill.focus',
  };
}

export function buildReviewPrompt(
  review: Review,
  { project, baseBranch, skillPath }: { project: Project; baseBranch: string; skillPath: string },
): string {
  return [
    `Review the work on branch ${project.branch}, compared with origin/${baseBranch}.`,
    ...(project.issue.source === 'none' ? [] : ['The issue is in .devaim/issue.md.']),
    `Follow the ${review.id} instructions in ${skillPath}, not another copy of the ${review.id} skill.`,
    renderEnglish(text(review.focus)),
    'Do not post anything on GitHub or Trello: I publish the report myself from devaim.',
    `Write your report in .devaim/reviews/${review.id}.md:`,
    'a one-line verdict first, then the findings, most severe first.',
    ...(review.id === FUNCTIONAL_REVIEW_ID
      ? [
          `Save each screenshot in .devaim/reviews/${review.id}/ and show it in the report with a link relative to the report,`,
          `such as ![The new button](${review.id}/new-button.png).`,
        ]
      : []),
  ].join(' ');
}
