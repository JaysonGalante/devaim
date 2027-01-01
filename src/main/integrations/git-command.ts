import { type CommandOptions, runCommand } from '#main/shared/infrastructure/run-command.ts';

export type RunGit = (
  cwd: string,
  args: string[],
  options?: Pick<CommandOptions, 'timeoutMs' | 'maxOutputBytes' | 'rejectStderr'>,
) => Promise<string>;

// devaim reads some messages of git, so they are in English whatever the language of the computer.
export const ENGLISH_MESSAGES_ENV: NodeJS.ProcessEnv = { LC_ALL: '', LC_MESSAGES: 'C', LANGUAGE: 'C' };

export const runGitCommand: RunGit = (cwd, args, options) => runCommand('git', args, { ...options, cwd, env: ENGLISH_MESSAGES_ENV });
