import { useQuery } from '@tanstack/vue-query';
import { type Ref, inject } from 'vue';
import { AGENT_GATEWAY, reviewsQuery } from '#renderer/agents/index.ts';
import type { ReviewSummary } from '#shared/contract';

export interface ReviewsOfProject {
  // The reviews, as last read. Undefined until read once.
  readonly reviews: Readonly<Ref<ReviewSummary[] | undefined>>;
  // Why the last read failed, null once one works, and how many failed so far.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // Reads the reviews again, unless a read runs already.
  readonly readAgain: () => Promise<unknown>;
}

// The reviews of a project, one for each review skill of its type. The skill of a review can come and go on this computer
// without a word, so their screen reads them again as it shows.
export function useReviews(projectId: string): ReviewsOfProject {
  const agents = inject(AGENT_GATEWAY);
  if (!agents) throw new Error('The agents gateway is not provided: createRendererApp() provides it.');
  const { data, error, errorUpdateCount, refetch } = useQuery(reviewsQuery(agents, projectId));
  return { reviews: data, error, failures: errorUpdateCount, readAgain: () => refetch({ cancelRefetch: false }) };
}
