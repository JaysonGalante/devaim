import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveUserShell } from './user-shell.ts';

const PATH_MARKER = '__DEVAIM_PATH__';
const SHELL_TIMEOUT_MS = 5000;

export interface SystemGateway {
  homedir: string;
  userShell: string;
  isCommandInstalled(command: string): boolean;
  fileExists(filePath: string): boolean;
  realPath?(filePath: string): string;
}

export function createSystemGateway(): SystemGateway {
  return {
    homedir: os.homedir(),
    userShell: resolveUserShell(process.platform, process.env),
    isCommandInstalled,
    fileExists: (filePath) => fs.existsSync(filePath),
    realPath: (filePath) => (fs.existsSync(filePath) ? fs.realpathSync(filePath) : path.resolve(filePath)),
  };
}

export function isCommandInstalled(command: string): boolean {
  return (process.env.PATH ?? '').split(path.delimiter).some((directory) => {
    try {
      fs.accessSync(path.join(directory, command), fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}

export function loadLoginShellPath(): void {
  try {
    const output = execFileSync(
      resolveUserShell(process.platform, process.env),
      ['-ilc', `printf '${PATH_MARKER}%s${PATH_MARKER}' "$PATH"`],
      {
        encoding: 'utf8',
        timeout: SHELL_TIMEOUT_MS,
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    );
    const loginPath = output.match(new RegExp(`${PATH_MARKER}(.*)${PATH_MARKER}`))?.[1];
    if (loginPath) process.env.PATH = loginPath;
  } catch (error) {
    console.warn(`Kept the inherited PATH: the login shell did not answer (${(error as Error).message}).`);
  }
}
