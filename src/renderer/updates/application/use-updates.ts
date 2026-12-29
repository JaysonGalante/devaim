import { hashKey, useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, computed, inject, onScopeDispose, ref } from 'vue';
import { DESKTOP_GATEWAY } from '#renderer/desktop/index.ts';
import type { UpdateNextStep, UpdateState } from '#shared/contract';
import type { InstallerDownload } from '../domain/installer-download.ts';
import { UPDATE_GATEWAY } from './ports.ts';
import { checkForUpdate, updateStateQuery } from './queries.ts';

export interface Updates {
  // The version of devaim and the last check for a newer release, as last read. Undefined until the first read answers.
  readonly state: Readonly<Ref<UpdateState | undefined>>;
  // Why the last read failed, until a read succeeds or a check ends.
  readonly readError: Readonly<Ref<Error | null>>;
  // When the state was last read or written, so that a screen draws "Checked 2 hours ago" again after each read, even
  // when the state did not change.
  readonly readAt: Readonly<Ref<number>>;
  readonly isChecking: Readonly<Ref<boolean>>;
  // Why the last check of the window failed, until the next one starts or another check ends, such as the automatic
  // check of the main process.
  readonly checkError: Readonly<Ref<Error | null>>;
  // The download of the installer of the release the last check found: null until the user starts it, and once a
  // check finds another release.
  readonly download: Readonly<Ref<InstallerDownload | null>>;
  readonly checkNow: () => void;
  // Downloads the installer of the release the last check found, and opens it, unless a download is running.
  readonly downloadInstaller: () => void;
  // Opens the page of the release the last check found in the browser.
  readonly openRelease: () => void;
  // Why the last attempt to open third-party licenses failed, until the next attempt starts.
  readonly licensesError: Readonly<Ref<Error | null>>;
  // Opens THIRD-PARTY-LICENSES.txt in the system viewer.
  readonly openLicenses: () => void;
  // Opens a web address of the release notes in the browser.
  readonly openLink: (url: string) => void;
}

// The updates of devaim: the version, the last check for a newer release and checking again, and the download of the
// newer release's installer.
export function useUpdates(): Updates {
  const updates = inject(UPDATE_GATEWAY);
  if (!updates) throw new Error('The updates gateway is not provided: createRendererApp() provides it.');
  const desktop = inject(DESKTOP_GATEWAY);
  if (!desktop) throw new Error('The desktop gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const licensesError = ref<Error | null>(null);
  const stateQuery = updateStateQuery(updates);
  const { data: state, error: readError, dataUpdatedAt } = useQuery(stateQuery);
  // The checks that ended since the last check of the window failed. Each check writes the state it ends with, the
  // window's own and those of the main process (updateChecked), while a read only reads it: a check that fails reads
  // the state again before it fails (runChange), and a show reads it again, and neither ends the error.
  const checksSinceFailure = ref(0);
  const queryHash = hashKey(stateQuery.queryKey);
  onScopeDispose(
    queryClient.getQueryCache().subscribe((event) => {
      const isWrite = event.type === 'updated' && event.action.type === 'success' && event.action.manual === true;
      if (isWrite && event.query.queryHash === queryHash) checksSinceFailure.value += 1;
    }),
  );
  const {
    mutate: check,
    isPending: isChecking,
    error: checkFailure,
  } = useMutation<UpdateState>({
    mutationFn: () => checkForUpdate({ queryClient, updates }),
    onError: () => {
      checksSinceFailure.value = 0;
    },
  });
  // Downloading keeps nothing in the cache: the version and the size of the installer stay with the download, so that
  // the screen tells the size while it runs, and shows it for its release only.
  const {
    mutate: download,
    isPending: isDownloading,
    variables: downloaded,
    data: nextStep,
    error: downloadFailure,
  } = useMutation<UpdateNextStep, Error, { version: string; size: number }>({
    mutationFn: () => updates.downloadUpdate(),
  });

  return {
    state,
    readError,
    readAt: dataUpdatedAt,
    isChecking,
    checkError: computed(() => (checksSinceFailure.value === 0 ? checkFailure.value : null)),
    download: computed(() => {
      const found = state.value?.check;
      if (found?.status !== 'available' || downloaded.value?.version !== found.release.version) return null;
      if (isDownloading.value) return { status: 'downloading', size: downloaded.value.size };
      if (downloadFailure.value) return { status: 'failed', error: downloadFailure.value };
      return nextStep.value ? { status: 'done', nextStep: nextStep.value } : null;
    }),
    licensesError,
    checkNow: () => {
      check();
    },
    downloadInstaller: () => {
      const found = state.value?.check;
      if (found?.status !== 'available' || !found.installer || isDownloading.value) return;
      download({ version: found.release.version, size: found.installer.size });
    },
    openRelease: () => {
      const found = state.value?.check;
      if (found?.status === 'available') void desktop.openExternal(found.release.url);
    },
    openLicenses: () => {
      licensesError.value = null;
      void desktop.openThirdPartyLicenses().catch((error: unknown) => {
        licensesError.value = error instanceof Error ? error : new Error(String(error));
      });
    },
    openLink: (url) => {
      void desktop.openExternal(url);
    },
  };
}
