import { type Ref, computed } from 'vue';
import type { BranchChanges, ChangedFile } from '#shared/contract';
import { type FileComment, countCommitComments, countFileComments, findCommentHomes, listFileComments } from '../domain/commented-files.ts';
import type { ReviewComment } from '../domain/review-comments.ts';
import type { ChangesChoice } from './use-changes-choice.ts';

export interface CommentedFiles {
  // The comments that the diff of the chosen file can show.
  readonly fileComments: Readonly<Ref<readonly FileComment[]>>;
  // How many comments the user wrote in each file of the list, and in each commit by its hash.
  readonly fileCounts: Readonly<Ref<ReadonlyMap<ChangedFile, number>>>;
  readonly commitCounts: Readonly<Ref<ReadonlyMap<string, number>>>;
}

// Finds the comments of the user in what they look at.
export function useCommentedFiles(
  changes: Readonly<Ref<BranchChanges | undefined>>,
  comments: Readonly<Ref<readonly ReviewComment[]>>,
  { view, commit, groups, file }: Pick<ChangesChoice, 'view' | 'commit' | 'groups' | 'file'>,
): CommentedFiles {
  const homes = computed(() =>
    changes.value && view.value ? findCommentHomes(comments.value, view.value, changes.value, commit.value) : new Map<never, never>(),
  );
  return {
    fileComments: computed(() => (file.value ? listFileComments(comments.value, homes.value, file.value) : [])),
    fileCounts: computed(() => countFileComments(homes.value, groups.value)),
    commitCounts: computed(() => countCommitComments(comments.value)),
  };
}
