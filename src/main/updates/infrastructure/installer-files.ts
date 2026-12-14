import fs from 'node:fs';
import path from 'node:path';
import { UserFacingError } from '#shared/errors.ts';
import type { InstallerFiles } from '../application/ports.ts';

const EXECUTABLE_MODE = 0o755;

export interface SystemShell {
  openPath(filePath: string): Promise<string>;
  showItemInFolder(filePath: string): void;
}

export function createInstallerFiles({
  directory,
  shell,
  runningAppImagePath,
}: {
  directory: () => string;
  shell: SystemShell;
  runningAppImagePath: string | null;
}): InstallerFiles {
  return {
    createVersionDirectory(version) {
      const versionDirectory = path.join(directory(), version);
      fs.mkdirSync(versionDirectory, { recursive: true });
      return versionDirectory;
    },
    deleteOtherVersions(version) {
      for (const name of fs.readdirSync(directory())) {
        const entryPath = path.join(directory(), name);
        if (name !== version && !isInside(runningAppImagePath, entryPath)) fs.rmSync(entryPath, { recursive: true, force: true });
      }
    },
    async open(filePath) {
      const errorMessage = await shell.openPath(filePath);
      if (errorMessage) throw new UserFacingError('The installer did not open: {message}', { message: errorMessage });
    },
    showExecutableInFolder(filePath) {
      fs.chmodSync(filePath, EXECUTABLE_MODE);
      shell.showItemInFolder(filePath);
    },
  };
}

function isInside(filePath: string | null, entryPath: string): boolean {
  if (!filePath) return false;
  const resolvedPath = path.resolve(filePath);
  return resolvedPath === entryPath || resolvedPath.startsWith(`${entryPath}${path.sep}`);
}
