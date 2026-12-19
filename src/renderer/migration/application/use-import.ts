import { hashKey, useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject, onScopeDispose, shallowRef } from 'vue';
import { SETTINGS_GATEWAY } from '#renderer/settings/index.ts';
import type { ImportItemId, ImportResult, ImportScan } from '#shared/contract';
import { MIGRATION_GATEWAY } from './ports.ts';
import { applyImport, importScanQuery } from './queries.ts';

export interface Import {
  // What Claude Code holds that devaim can import, as last scanned. Undefined until the first scan answers.
  readonly scan: Readonly<Ref<ImportScan | undefined>>;
  // Whether a scan runs, the first one included.
  readonly isScanning: Readonly<Ref<boolean>>;
  // Why the last scan failed, until a scan succeeds.
  readonly scanError: Readonly<Ref<Error | null>>;
  // When the last scan answered, so that a screen checks again the items found after each scan, even when Claude Code
  // holds the same.
  readonly scannedAt: Readonly<Ref<number>>;
  // What the last import did, or why it failed, until Claude Code is scanned again. An import the user does not
  // confirm changes neither.
  readonly results: Readonly<Ref<readonly ImportResult[] | null>>;
  readonly importError: Readonly<Ref<Error | null>>;
  readonly scanAgain: () => void;
  // Imports these items once the user confirms it, in a dialog of the main process.
  readonly importItems: (itemIds: readonly ImportItemId[]) => void;
}

// The import from Claude Code: what it holds, scanned again when it is marked stale, and the import of the items the
// user checks.
export function useImport(): Import {
  const migration = inject(MIGRATION_GATEWAY);
  const settings = inject(SETTINGS_GATEWAY);
  if (!migration || !settings) throw new Error('The migration and settings gateways are not provided: createRendererApp() provides them.');
  const queryClient = useQueryClient();
  const scanQuery = importScanQuery(migration);
  const { data, isFetching, error: scanError, dataUpdatedAt, refetch } = useQuery(scanQuery);
  const results = shallowRef<readonly ImportResult[] | null>(null);
  const importError = shallowRef<Error | null>(null);
  // A scan forgets the last import as it starts, as the old section did: the cache tells each read as it starts,
  // whoever asked for it, such as the settings view showing the section.
  const queryHash = hashKey(scanQuery.queryKey);
  onScopeDispose(
    queryClient.getQueryCache().subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'fetch' || event.query.queryHash !== queryHash) return;
      results.value = null;
      importError.value = null;
    }),
  );
  // The results and the error are kept apart from the mutation's own: it forgets them as soon as the next import
  // starts, while the user is asked to confirm it.
  const { mutate } = useMutation<ImportResult[] | null, Error, readonly ImportItemId[]>({
    mutationFn: (itemIds) => applyImport({ queryClient, migration, settings }, [...itemIds]),
    onSuccess: (answer) => {
      if (!answer) return;
      results.value = answer;
      importError.value = null;
    },
    onError: (error) => {
      results.value = null;
      importError.value = error;
    },
  });

  return {
    scan: data,
    isScanning: isFetching,
    scanError,
    scannedAt: dataUpdatedAt,
    results,
    importError,
    scanAgain: () => {
      void refetch();
    },
    importItems: (itemIds) => {
      mutate(itemIds);
    },
  };
}
