import type { TerminalSize } from './terminal-screen.ts';

// What a screen asks of a widget through its template ref, as useTemplateRef<TerminalViewHandle>('terminal').

export interface TerminalViewHandle {
  write(data: string): void;
  reset(): void;
  focus(): void;
  readSize(): TerminalSize | null;
}

export interface MarkdownEditorHandle {
  flush(): void;
}
