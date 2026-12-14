import fs from 'node:fs';
import path from 'node:path';
import { FAKE_BIN_DIRECTORY } from '#test-support/fake-binaries.ts';

const SYSTEM_DIRECTORIES = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'];
const LOGIN_PROFILE_FILES = ['.zprofile', '.bash_profile'];

export function createIsolatedPathDirectories(root: string): string[] {
  const nodeDirectory = path.join(root, 'bin');
  fs.mkdirSync(nodeDirectory);
  fs.symlinkSync(process.execPath, path.join(nodeDirectory, 'node'));
  return [FAKE_BIN_DIRECTORY, nodeDirectory, ...SYSTEM_DIRECTORIES];
}

export function writeLoginProfiles(homePath: string, searchPath: string): void {
  const exportLine = `export PATH='${searchPath.replaceAll("'", "'\\''")}'\n`;
  for (const fileName of LOGIN_PROFILE_FILES) fs.writeFileSync(path.join(homePath, fileName), exportLine);
}

export function findForeignPathDirectories(searchPath: string, allowedDirectories: string[]): string[] {
  return searchPath.split(path.delimiter).filter((directory) => !allowedDirectories.includes(directory));
}
