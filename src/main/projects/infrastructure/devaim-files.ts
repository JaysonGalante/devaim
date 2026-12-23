import fs from 'node:fs';
import path from 'node:path';
import { readTextFile, writeFileAtomically } from '#main/shared/infrastructure/json-file.ts';
import type { DevaimFileChange, Project } from '#shared/contract';
import type { DevaimFileStore, DevaimFileWatcher } from '../application/ports.ts';
import { DEVAIM_DIR, WATCHED_FILES, isWatchedDevaimFile } from '../domain/devaim-files.ts';

const CHANGE_DEBOUNCE_MS = 150;

export function createDevaimFileStore(): DevaimFileStore {
  const buildPath = (project: Project, relativePath: string) => path.join(project.worktreePath, DEVAIM_DIR, relativePath);
  return {
    buildPath,
    read: (project, relativePath) => readTextFile(buildPath(project, relativePath)),
    exists: (project, relativePath) => fs.existsSync(buildPath(project, relativePath)),
    write: (project, relativePath, content) => writeFileAtomically(buildPath(project, relativePath), content),
    writeBinary(project, relativePath, content, { isNew = false } = {}) {
      const rootPath = path.resolve(buildPath(project, ''));
      const targetPath = path.resolve(rootPath, relativePath);
      if (targetPath !== rootPath && !targetPath.startsWith(`${rootPath}${path.sep}`)) {
        throw new Error(`Refusing to write outside .devaim: ${relativePath}`);
      }
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.writeFileSync(targetPath, content, { flag: isNew ? 'wx' : 'w' });
    },
    delete: (project, relativePath) => fs.rmSync(buildPath(project, relativePath), { force: true }),
    deleteDirectory: (project, relativePath) => fs.rmSync(buildPath(project, relativePath), { recursive: true, force: true }),
    copyDirectory(fromWorktreePath, toWorktreePath) {
      const source = path.join(fromWorktreePath, DEVAIM_DIR);
      if (!fs.existsSync(source)) return;
      const target = path.join(toWorktreePath, DEVAIM_DIR);
      fs.cpSync(source, target, { recursive: true, force: true });
    },
  };
}

export function createDevaimFileWatcher(
  files: DevaimFileStore,
  onChange: (change: DevaimFileChange, { previousContent }: { previousContent: string | null }) => void,
): DevaimFileWatcher {
  const watchers = new Map<string, fs.FSWatcher>();

  const unwatch = (projectId: string) => {
    watchers.get(projectId)?.close();
    watchers.delete(projectId);
  };

  return {
    watch(project) {
      const directory = files.buildPath(project, '');
      if (watchers.has(project.id) || !fs.existsSync(directory)) return;
      const lastContents = new Map<string, string | null>(WATCHED_FILES.map((fileName) => [fileName, files.read(project, fileName)]));
      const timers = new Map<string, NodeJS.Timeout>();
      const watcher = fs.watch(directory, { recursive: true }, (_eventType, fileName) => {
        const relativePath = fileName?.split(path.sep).join('/');
        if (!relativePath || !isWatchedDevaimFile(relativePath)) return;
        clearTimeout(timers.get(relativePath));
        timers.set(
          relativePath,
          setTimeout(() => {
            const content = files.read(project, relativePath);
            if (lastContents.has(relativePath) && content === lastContents.get(relativePath)) return;
            const previousContent = lastContents.get(relativePath) ?? null;
            lastContents.set(relativePath, content);
            onChange({ projectId: project.id, fileName: relativePath, content }, { previousContent });
          }, CHANGE_DEBOUNCE_MS),
        );
      });
      watcher.on('error', () => unwatch(project.id));
      watchers.set(project.id, watcher);
    },
    unwatch,
    unwatchAll() {
      for (const projectId of [...watchers.keys()]) unwatch(projectId);
    },
  };
}
