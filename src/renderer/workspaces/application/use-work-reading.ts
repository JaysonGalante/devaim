import { useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, onScopeDispose, shallowRef } from 'vue';
import { ISSUE_GATEWAY, readIssuePreview, readTitlePreview } from '#renderer/issues/index.ts';
import type { IssuePreview } from '#shared/contract';
import { UnreachableCaseError } from '#shared/errors.ts';
import type { WorkRow } from '../domain/work-choice.ts';

export interface WorkReading {
  // The row that devaim reads the issue of, or null.
  readonly readingId: Readonly<Ref<string | null>>;
  // Why the last issue could not be read. failures counts them, so that a screen reader says each one.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // Null when the issue cannot be read, or when the user did something else meanwhile.
  readonly read: (row: WorkRow, repositoryId: string) => Promise<IssuePreview | null>;
  // Forgets the issue being read, and why the last one failed.
  readonly forget: () => void;
}

// Reads the issue of the row that the user takes. The last one taken wins.
export function useWorkReading(): WorkReading {
  const issues = inject(ISSUE_GATEWAY);
  if (!issues) throw new Error('The issues gateway is not provided: createRendererApp() provides it.');
  const data = { queryClient: useQueryClient(), issues };
  const reading = shallowRef<WorkRow | null>(null);
  const error = shallowRef<unknown>(null);
  const failures = shallowRef(0);

  function forget(): void {
    reading.value = null;
    error.value = null;
  }

  onScopeDispose(forget);

  return {
    readingId: computed(() => reading.value?.id ?? null),
    error,
    failures,
    forget,
    read: async (row, repositoryId) => {
      forget();
      reading.value = row;
      const isLatest = () => reading.value === row;
      try {
        const preview = await readRow(row, repositoryId);
        return isLatest() ? preview : null;
      } catch (failure) {
        if (isLatest()) {
          error.value = failure;
          failures.value += 1;
        }
        return null;
      } finally {
        if (isLatest()) reading.value = null;
      }
    },
  };

  function readRow(row: WorkRow, repositoryId: string): Promise<IssuePreview> {
    switch (row.kind) {
      case 'assigned':
        return readIssuePreview(data, row.item.reference, repositoryId);
      case 'reference':
        return readIssuePreview(data, row.value, repositoryId);
      case 'title':
        return readTitlePreview(data, row.title, repositoryId);
      default:
        throw new UnreachableCaseError(row);
    }
  }
}
