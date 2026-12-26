import type { MarkdownPlace } from './markdown-place.ts';
import type { TerminalSize } from './terminal-screen.ts';

// What a screen asks of a widget through its template ref, as useTemplateRef<TerminalViewHandle>('terminal').

// A control that takes the focus, such as an element, or a button through its template ref.
export interface FocusableControl {
  focus(options?: FocusOptions): void;
}

export interface TerminalViewHandle {
  write(data: string): void;
  reset(): void;
  // Draws the terminal first when the screen has just been shown for the first time.
  focus(): void;
  // Whether the keyboard focus is in the terminal, or in the bar under it.
  hasFocus(): boolean;
  readSize(): TerminalSize | null;
}

// Keeps the place of the user from one document to another that holds the same Markdown, such as to edit it.
export interface MarkdownPlaceHandle {
  // The place at the top of the page that scrolls the document. Null while it is not scrolled.
  readPlace(): MarkdownPlace | null;
  showPlace(place: MarkdownPlace): void;
}

export interface MarkdownEditorHandle extends MarkdownPlaceHandle {
  // Reports at once a change that the user just made, as before a save.
  flush(): void;
  // Replaces the content as an edit that the user can undo, which a new model is not. It does not report it back: the
  // screen then gives the same Markdown to the model.
  load(markdown: string): void;
  focus(): void;
}
