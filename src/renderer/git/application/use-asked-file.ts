import { type Ref, computed, shallowRef, watch } from 'vue';
import type { BranchChanges } from '#shared/contract';
import type { ChangesChoice } from './use-changes-choice.ts';

export interface AskedFile {
  // Shows the diff of a file, by its path in the branch that the user looks at.
  readonly open: (path: string) => void;
  // The file asked for, when nothing changes in it. Null once the user goes elsewhere.
  readonly unchangedPath: Readonly<Ref<string | null>>;
}

interface Asking {
  readonly path: string;
  readonly askedAt: number;
}

// Opens a file that another part of the window names, such as one that the agent has just changed. The last read of the changes can be
// older than the change, so the file opens as soon as a read lists it, unless the user goes elsewhere first. readAt is when they were last
// read, in milliseconds.
export function useAskedFile(
  {
    changes,
    readAt,
    readAgain,
  }: { changes: Readonly<Ref<BranchChanges | undefined>>; readAt: Readonly<Ref<number>>; readAgain: () => void },
  { place, openFile, closeFile }: Pick<ChangesChoice, 'place' | 'openFile' | 'closeFile'>,
): AskedFile {
  const asked = shallowRef<Asking | null>(null);
  const isUnchanged = shallowRef(false);
  // Where the user was as they asked, once the tab shows the branch of the file.
  let askedPlace: number | null = null;

  // Once the query of the changes follows the branch: before that, it still has those of the one before.
  watch([asked, changes, readAt, place], find, { flush: 'post' });

  function find(): void {
    if (!asked.value) return;
    askedPlace ??= place.value;
    if (place.value !== askedPlace) {
      asked.value = null;
      return;
    }
    if (!changes.value) return;
    if (openFile(asked.value.path)) asked.value = null;
    else if (readAt.value < asked.value.askedAt) readAgain();
    else if (!isUnchanged.value) {
      isUnchanged.value = true;
      closeFile();
      askedPlace = place.value;
    }
  }

  return {
    open: (path) => {
      asked.value = { path, askedAt: Date.now() };
      isUnchanged.value = false;
      askedPlace = null;
    },
    unchangedPath: computed(() => (asked.value && isUnchanged.value ? asked.value.path : null)),
  };
}
