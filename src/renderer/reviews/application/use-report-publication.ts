import { useMutation, useMutationState, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject } from 'vue';
import type { ReviewPublication } from '#shared/contract';
import { REVIEW_GATEWAY } from './ports.ts';
import { publicationQuery, publishFunctionalReview } from './queries.ts';

export interface ReportPublication {
  // Where the report goes, how many images go with it, and the comment posted last. It follows the report. Null when the
  // issue is not on GitHub, undefined until read once.
  readonly publication: Readonly<Ref<ReviewPublication | null | undefined>>;
  // When the publication was last read, or changed.
  readonly readAt: Readonly<Ref<number>>;
  // Reads the publication again, and gives whether the report can be published. It cannot when the read fails.
  readonly readAgain: () => Promise<boolean>;
  // Whether the report is being published, even since before its screen opened.
  readonly isPublishing: Readonly<Ref<boolean>>;
  readonly publish: () => void;
  // Why the last publishing failed, until the next one.
  readonly publishError: Readonly<Ref<unknown>>;
  // Why the publication cannot be read, and how many reads failed so far: the same error stays while the next one runs.
  readonly readError: Readonly<Ref<unknown>>;
  readonly readFailures: Readonly<Ref<number>>;
}

// The publication of the functional review of a project on its GitHub issue. It is read each time isShown() turns true.
// The window remembers how the publishing goes: the user can leave the report meanwhile, and come back.
export function useReportPublication(projectId: string, isShown: () => boolean): ReportPublication {
  const reviews = inject(REVIEW_GATEWAY);
  if (!reviews) throw new Error('The reviews gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const {
    data: publication,
    dataUpdatedAt,
    error: readError,
    errorUpdateCount,
    refetch,
  } = useQuery(computed(() => ({ ...publicationQuery(reviews, projectId), enabled: isShown() })));

  const mutationKey = ['reviews', 'publishing', projectId];
  const { mutate } = useMutation({
    mutationKey,
    mutationFn: () => publishFunctionalReview({ queryClient, reviews }, projectId),
    gcTime: Infinity,
  });
  const publishings = useMutationState({ filters: { mutationKey, exact: true } });
  const last = computed(() => publishings.value.at(-1));
  const isPublishing = computed(() => last.value?.status === 'pending');

  return {
    publication,
    readAt: dataUpdatedAt,
    readAgain: async () => {
      const { data, isSuccess } = await refetch();
      return isSuccess && data !== null;
    },
    isPublishing,
    publish: () => {
      mutate();
    },
    publishError: computed(() => last.value?.error ?? null),
    readError,
    readFailures: errorUpdateCount,
  };
}
