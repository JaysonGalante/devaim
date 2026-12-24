import type { MarkdownEditorHandle, MarkdownPlaceHandle } from '#renderer/shared/widgets/index.ts';

// What a view asks of the screen of a document that the user edits, through its template ref: what it asks of the editor.
export type EditableDocumentHandle = MarkdownEditorHandle;

// What a screen asks of the editor of a document that it draws, through its template ref.
export interface DocumentEditorHandle extends MarkdownPlaceHandle {
  // Saves at once, such as before the user leaves the editor. Gives false when the text could not be saved: the editor
  // then says why.
  saveNow(): Promise<boolean>;
}
