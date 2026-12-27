import type { Log } from './log.ts';

type WarningConsole = Pick<Console, 'warn' | 'error'>;

// The code of the main process, and the packages it uses, warn through the console: from now on, the log keeps it too.
export function logConsole(log: Log, console: WarningConsole): void {
  const { warn, error } = console;
  console.warn = (...parts: unknown[]) => {
    log.write('warning', ...parts);
    warn.apply(console, parts);
  };
  console.error = (...parts: unknown[]) => {
    log.write('error', ...parts);
    error.apply(console, parts);
  };
}
