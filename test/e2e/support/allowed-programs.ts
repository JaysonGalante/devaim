import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIRECTORY = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const SYSTEM_PROGRAM_FOLDERS = ['/bin', '/sbin', '/usr/bin', '/usr/sbin', '/usr/lib', '/usr/libexec', '/lib', '/System', '/Library/Apple'];

export function buildAllowedProgramLocations(root: string): string[] {
  const packagedExecutable = process.env.DEVAIM_E2E_EXECUTABLE;
  return [
    ...SYSTEM_PROGRAM_FOLDERS,
    ...findDeveloperDirectories(),
    fs.realpathSync(APP_DIRECTORY),
    fs.realpathSync(path.join(APP_DIRECTORY, 'node_modules')),
    ...(packagedExecutable ? [findPackagedAppFolder(packagedExecutable)] : []),
    path.join(root, 'bin', 'node'),
    path.join(root, 'home', '.local', 'bin', 'claude'),
    fs.realpathSync(process.execPath),
  ];
}

function findDeveloperDirectories(): string[] {
  if (process.platform !== 'darwin') return [];
  return [fs.realpathSync(execFileSync('xcode-select', ['--print-path'], { encoding: 'utf8' }).trim())];
}

function findPackagedAppFolder(executablePath: string): string {
  const realExecutablePath = fs.realpathSync(executablePath);
  return /^(.*?\.app)\//.exec(realExecutablePath)?.[1] ?? path.dirname(realExecutablePath);
}
