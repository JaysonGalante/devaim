import { execFile } from 'node:child_process';

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

export interface CommandOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

export class CommandTooSlowError extends Error {
  constructor(command: string, timeoutMs: number) {
    super(`${command} did not answer in ${timeoutMs / 1000} seconds.`);
    this.name = 'CommandTooSlowError';
  }
}

export function runCommand(command: string, args: string[], { cwd, env, timeoutMs }: CommandOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const options = { cwd, env: env ? { ...process.env, ...env } : process.env, maxBuffer: MAX_OUTPUT_BYTES, timeout: timeoutMs };
    execFile(command, args, options, (error, stdout, stderr) => {
      const isTooSlow = error?.killed && error.signal === 'SIGTERM' && timeoutMs !== undefined;
      if (isTooSlow) reject(new CommandTooSlowError(command, timeoutMs));
      else if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    });
  });
}

export async function isCommandSuccessful(command: string, args: string[], options?: CommandOptions): Promise<boolean> {
  try {
    await runCommand(command, args, options);
    return true;
  } catch {
    return false;
  }
}
