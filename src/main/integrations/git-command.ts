import { runCommand } from '#main/shared/infrastructure/run-command.ts';

export type RunGit = (cwd: string, args: string[]) => Promise<string>;

// devaim reads some messages of git, so they are in English whatever the language of the computer.
const ENGLISH_MESSAGES_ENV: NodeJS.ProcessEnv = { LC_ALL: '', LC_MESSAGES: 'C', LANGUAGE: 'C' };

export const runGitCommand: RunGit = (cwd, args) => runCommand('git', args, { cwd, env: ENGLISH_MESSAGES_ENV });
