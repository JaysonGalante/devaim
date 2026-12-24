import type { ReviewSummary } from '#shared/contract';
import { rawText } from '#shared/i18n/text.ts';
import { generateNumber } from './sequence.ts';

export function generateReview(overrides: Partial<ReviewSummary> = {}): ReviewSummary {
  const id = overrides.id ?? `review-${generateNumber()}`;
  return { id, label: rawText(id), focus: 'domain.reviews.otherSkill.focus', isAvailable: true, ...overrides };
}
