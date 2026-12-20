import { useQuery, useQueryClient } from '@tanstack/vue-query';
import { type Ref, inject, onScopeDispose, ref, shallowRef } from 'vue';
import type { OllamaStatus } from '#shared/contract';
import { type Text, text } from '#shared/i18n/text.ts';
import { type Download, addDownload, finishDownload, startDownload, updateDownload } from '../domain/local-models.ts';
import { AGENT_GATEWAY } from './ports.ts';
import { deleteOllamaModel, ollamaStatusQuery, pullOllamaModel, readOllamaStatusAgain } from './queries.ts';

// How a download the user asks for ends: not asked (no name), refused before it starts (Ollama is not running, or the
// model is already downloading), or as Ollama ends it.
export type DownloadOutcome = 'unnamed' | 'refused' | 'alreadyDownloading' | 'cancelled' | 'downloaded' | 'failed';

export interface LocalModels {
  // The status of Ollama as last read: whether it is installed and running, and the models on this computer. Undefined
  // until the first read answers; a read that fails keeps what the last one read, as the old section did.
  readonly status: Readonly<Ref<OllamaStatus | undefined>>;
  readonly downloads: Readonly<Ref<readonly Download[]>>;
  // Why the last download asked for did not start or failed, or why the last deletion failed: a text or a thrown error,
  // until the next download is asked for. failures counts them, so that a screen reader says each, even in the same
  // words.
  readonly error: Readonly<Ref<unknown>>;
  readonly failures: Readonly<Ref<number>>;
  // What a screen reader hears of the downloads: the last one that started, was cancelled or is done. announcements
  // counts them, so that it hears each, even in the same words.
  readonly announcement: Readonly<Ref<Text | null>>;
  readonly announcements: Readonly<Ref<number>>;
  // Downloads a model, its name trimmed, and tells how the download ended.
  readonly download: (name: string) => Promise<DownloadOutcome>;
  readonly cancel: (name: string) => void;
  // Deletes a model once the user confirms it, which the main process asks: true once deleted.
  readonly deleteModel: (name: string) => Promise<boolean>;
  // Reads the status of Ollama again, such as once a program the section ran in its terminal ends.
  readonly readAgain: () => void;
}

// Ollama and the models on this computer, which the settings view reads again each time it shows Settings → Local
// models, and the downloads the user starts there, with the progress the main process sends. A download or a deletion
// reads the status again before it ends, done or not.
export function useLocalModels(): LocalModels {
  const agents = inject(AGENT_GATEWAY);
  if (!agents) throw new Error('The agents gateway is not provided: createRendererApp() provides it.');
  const queryClient = useQueryClient();
  const data = { queryClient, agents };
  const { data: status } = useQuery(ollamaStatusQuery(agents));
  const downloads = shallowRef<readonly Download[]>([]);
  const error = shallowRef<unknown>(null);
  const failures = ref(0);
  const announcement = shallowRef<Text | null>(null);
  const announcements = ref(0);
  let lastId = 0;

  onScopeDispose(
    agents.onOllamaPullProgress((progress) => {
      changeDownloads((download) => (download.name === progress.name ? updateDownload(download, progress) : download));
    }),
  );

  function changeDownloads(change: (download: Download) => Download | null): void {
    downloads.value = downloads.value.map(change).filter((download): download is Download => download !== null);
  }

  function fail(reason: unknown): void {
    error.value = reason;
    failures.value += 1;
  }

  function announce(message: Text): void {
    announcement.value = message;
    announcements.value += 1;
  }

  async function download(typed: string): Promise<DownloadOutcome> {
    const name = typed.trim();
    if (!name) return 'unnamed';
    error.value = null;
    if (!status.value?.isRunning) {
      fail(text('settings.localModels.startOllamaFirst'));
      return 'refused';
    }
    if (downloads.value.some((shown) => shown.name === name && shown.isRunning)) {
      fail(text('errors.localModels.alreadyDownloading', { name }));
      return 'alreadyDownloading';
    }
    lastId += 1;
    const id = lastId;
    downloads.value = addDownload(downloads.value, startDownload(id, name));
    announce(text('settings.localModels.downloading', { name }));
    try {
      const result = await pullOllamaModel(data, name);
      if (result === 'cancelled') {
        changeDownloads((shown) => (shown.id === id ? null : shown));
        announce(text('settings.localModels.downloadCancelled', { name }));
        return 'cancelled';
      }
      changeDownloads((shown) => (shown.id === id ? finishDownload(shown) : shown));
      announce(text('settings.localModels.downloadDone', { name }));
      return 'downloaded';
    } catch (reason) {
      changeDownloads((shown) => (shown.id === id ? null : shown));
      fail(reason);
      return 'failed';
    }
  }

  return {
    status,
    downloads,
    error,
    failures,
    announcement,
    announcements,
    download,
    cancel: (name) => {
      void agents.cancelOllamaPull(name);
    },
    deleteModel: async (name) => {
      try {
        return await deleteOllamaModel(data, name);
      } catch (reason) {
        fail(reason);
        return false;
      }
    },
    readAgain: () => {
      void readOllamaStatusAgain(queryClient);
    },
  };
}
