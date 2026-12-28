import { type Ref, onScopeDispose, shallowRef, watch } from 'vue';
import type { FoundFile } from '#shared/contract';
import { injectConversations } from './inject-conversations.ts';

// Less than the time between two keys of a quick typist would search for each letter.
const TYPING_MS = 80;

export interface FileSearch {
  // The files of the project that match what the user types after an "@". The last ones stay until the next ones come, so that the list
  // does not blink.
  readonly files: Readonly<Ref<readonly FoundFile[]>>;
  // Whether these files are not those of the last words yet.
  readonly isSearching: Readonly<Ref<boolean>>;
}

// The query is null while the user types no file. A search that fails finds nothing: the user can still write the path.
export function useFileSearch(projectId: string, readQuery: () => string | null): FileSearch {
  const conversations = injectConversations();
  const files = shallowRef<readonly FoundFile[]>([]);
  const isSearching = shallowRef(false);
  let searchCount = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const show = (found: readonly FoundFile[]) => {
    files.value = found;
    isSearching.value = false;
  };

  watch(
    readQuery,
    (query) => {
      clearTimeout(timer);
      const search = (searchCount += 1);
      if (query === null) {
        show([]);
        return;
      }
      isSearching.value = true;
      timer = setTimeout(() => {
        void conversations
          .findProjectFiles(projectId, query)
          .catch(() => [])
          .then((found) => {
            // The user has typed more meanwhile.
            if (search === searchCount) show(found);
          });
      }, TYPING_MS);
    },
    // A key can come right after the last one, before the window draws again.
    { flush: 'sync' },
  );
  onScopeDispose(() => {
    clearTimeout(timer);
    searchCount += 1;
  });
  return { files, isSearching };
}
