import type { TaskRun } from '#shared/contract';

// The log that the screen shows: the end of what the last run of the task wrote, in the parts it was read in, null when
// there is none, or why devaim could not read it.
export interface ShownLog {
  readonly taskId: string;
  readonly parts: readonly string[] | null;
  readonly error: Error | null;
}

// A run that the user asked for, whose log opens once it ends: its task, and when the run before it started.
export interface AwaitedRun {
  readonly taskId: string;
  readonly previousStart: string | undefined;
}

// Whether the last run of the task is the one awaited, and has ended, even before it could start OpenCode.
export function hasAwaitedRunEnded({ previousStart }: AwaitedRun, lastRun: TaskRun | null): boolean {
  return lastRun?.startedAt !== undefined && lastRun.startedAt !== previousStart && lastRun.status !== 'running';
}

// The colors and the styles that OpenCode writes for a terminal, such as ESC[31m.
const ESCAPE = String.fromCharCode(27);
const TERMINAL_STYLES = new RegExp(`${ESCAPE}\\[[0-9;?]*[A-Za-z]`, 'g');

export function cleanLog(log: string): string {
  return log.replace(TERMINAL_STYLES, '');
}

// The parts of a log read again: the parts already shown, then what the run wrote since, so that the screen adds to the
// text and the user keeps what they selected in it. Another log, or one whose start was cut, replaces them.
export function extendLog(shown: readonly string[] | null, log: string): readonly string[] {
  const start = shown?.join('') ?? '';
  if (!shown || !log.startsWith(start)) return [log];
  return log === start ? shown : [...shown, log.slice(start.length)];
}
