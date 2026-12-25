import { type Ref, nextTick, shallowRef } from 'vue';
import { useHasUnsavedText } from './use-document-editor.ts';

// Where the user is in a document, which the page and the editor each find in their own drawing of it.
interface PlacedDocument<Place> {
  readPlace(): Place | null;
  showPlace(place: Place): void;
}

interface SavedDocument<Place> extends PlacedDocument<Place> {
  // Gives false when the text could not be saved: the editor then says why.
  saveNow(): Promise<boolean>;
}

export interface DocumentMode {
  readonly isEditing: Readonly<Ref<boolean>>;
  readonly edit: () => void;
  // The editor draws itself a moment after it opens: it then shows the place where the user was on the page.
  readonly showPlaceInEditor: () => void;
  // Shows the page once the text of the user is saved. Gives false when it cannot be: the editor stays, and says why.
  readonly showPage: () => Promise<boolean>;
}

// Whether a document of a project shows on its page or in its editor. The user stays at the same place from one to the
// other. The document opens in its editor when it has a text that is not saved yet, such as one that waits for a choice.
// page() and editor() give those of the screen, or null while there is none.
export function useDocumentMode<Place>(
  projectId: string,
  fileName: string,
  { page, editor }: { page: () => PlacedDocument<Place> | null; editor: () => SavedDocument<Place> | null },
): DocumentMode {
  const isEditing = shallowRef(useHasUnsavedText(projectId)(fileName));
  let placeOnPage: Place | null = null;

  return {
    isEditing,
    edit: () => {
      placeOnPage = page()?.readPlace() ?? null;
      isEditing.value = true;
    },
    showPlaceInEditor: () => {
      if (placeOnPage !== null) editor()?.showPlace(placeOnPage);
    },
    showPage: async () => {
      const closing = editor();
      if (!closing) return true;
      if (!(await closing.saveNow())) return false;
      const place = closing.readPlace();
      isEditing.value = false;
      await nextTick();
      if (place !== null) page()?.showPlace(place);
      return true;
    },
  };
}
