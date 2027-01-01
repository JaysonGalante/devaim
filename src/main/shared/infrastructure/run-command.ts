import { type ExecFileException, execFile } from 'node:child_process';

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

export interface CommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  // A command that writes more is stopped, and fails.
  maxOutputBytes?: number;
  // Some commands can report a failed read even when they exit successfully.
  rejectStderr?: RegExp;
}

export class CommandTooSlowError extends Error {
  constructor(command: string, timeoutMs: number) {
    super(`${command} did not answer in ${timeoutMs / 1000} seconds.`);
    this.name = 'CommandTooSlowError';
  }
}

export function runCommand(
  command: string,
  args: string[],
  { cwd, env, timeoutMs, maxOutputBytes = MAX_OUTPUT_BYTES, rejectStderr }: CommandOptions = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    const options = { cwd, env: env ? { ...process.env, ...env } : process.env, maxBuffer: maxOutputBytes, timeout: timeoutMs };
    execFile(command, args, options, (error, stdout, stderr) => {
      const isTooSlow = error?.killed && error.signal === 'SIGTERM' && timeoutMs !== undefined;
      if (isTooSlow) reject(new CommandTooSlowError(command, timeoutMs));
      else if (error) reject(new Error(stderr.trim() || describeSilentFailure(command, error)));
      else if (rejectStderr?.test(stderr)) reject(new Error(stderr.trim()));
      else resolve(stdout);
    });
  });
}

// The message of Node holds the whole command, whose arguments can be a token or the text of a report.
function describeSilentFailure(command: string, { code, signal, message }: ExecFileException): string {
  if (typeof code === 'number') return `${command} failed with the exit code ${code}, without a message.`;
  if (signal) return `${command} was stopped by ${signal}.`;
  return message;
}

export async function isCommandSuccessful(command: string, args: string[], options?: CommandOptions): Promise<boolean> {
  try {
    await runCommand(command, args, options);
    return true;
  } catch {
    return false;
  }
}
