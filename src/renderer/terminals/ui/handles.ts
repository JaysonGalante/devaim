import type { Text } from '#shared/i18n/text.ts';

// What a screen asks of a terminal of this context through its template ref, as
// useTemplateRef<InlineTerminalHandle>('terminal').

export interface InlineTerminalHandle {
  // Shows the terminal and runs a program of the window in it from the start, such as 'claude-login', under the steps
  // the user follows. A program of another kind stops first.
  run(kind: string, steps?: Text | string): Promise<void>;
}
