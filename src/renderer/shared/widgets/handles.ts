import type { TerminalSize } from './terminal-screen.ts';

// What a screen asks of a widget through its template ref, as useTemplateRef<TerminalViewHandle>('terminal').

export interface TerminalViewHandle {
  write(data: string): void;
  reset(): void;
  focus(): void;
  readSize(): TerminalSize | null;
}

export interface MarkdownEditorHandle {
  // Reports at once a change that the user just made, as before a save.
  flush(): void;
  // Replaces the content as an edit that the user can undo, which a new model is not. It does not report it back: the
  // screen then gives the same Markdown to the model.
  load(markdown: string): void;
  focus(): void;
}
