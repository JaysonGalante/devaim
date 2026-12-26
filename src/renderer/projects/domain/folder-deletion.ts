import type { ProjectDeletionFailure } from '#shared/contract';

// Why a folder is still there after its deletion: the deletion failed, or some of its projects could not be deleted.
export type DeletionProblem =
  | { readonly kind: 'failed'; readonly error: unknown }
  | { readonly kind: 'projects-left'; readonly failures: readonly ProjectDeletionFailure[] };
