import fs from 'node:fs';
import path from 'node:path';
import { readTextFile, writeFileAtomically } from '#main/shared/infrastructure/json-file.ts';
import type { Project } from '#shared/contract';
import type { DevaimFileStore } from '../application/ports.ts';
import { DEVAIM_DIR } from '../domain/devaim-files.ts';

// The files that devaim and the agent share, in the .devaim folder of the worktree of each project.
export function createDevaimFileStore(): DevaimFileStore {
  return {
    buildPath,
    read: (project, relativePath) => readTextFile(buildPath(project, relativePath)),
    exists: (project, relativePath) => fs.existsSync(buildPath(project, relativePath)),
    write: (project, relativePath, content) => writeFileAtomically(buildPath(project, relativePath), content),
    writeBinary: (project, relativePath, content) => writeBinaryFile(project, relativePath, content, 'w'),
    createBinary: (project, relativePath, content) => writeBinaryFile(project, relativePath, content, 'wx'),
    delete: (project, relativePath) => fs.rmSync(buildPath(project, relativePath), { force: true }),
    deleteDirectory: (project, relativePath) => fs.rmSync(buildPath(project, relativePath), { recursive: true, force: true }),
    copyDirectory,
  };
}

function buildPath(project: Project, relativePath: string): string {
  return path.join(project.worktreePath, DEVAIM_DIR, relativePath);
}

// The flag is that of Node: w writes over the file, wx fails when there is one.
function writeBinaryFile(project: Project, relativePath: string, content: Uint8Array, flag: 'w' | 'wx'): void {
  const filePath = resolveInsideDevaim(project, relativePath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, { flag });
}

// The name of a binary file can come from outside devaim, such as that of an image: it must not lead out of the folder.
function resolveInsideDevaim(project: Project, relativePath: string): string {
  const devaimPath = path.resolve(buildPath(project, ''));
  const filePath = path.resolve(devaimPath, relativePath);
  if (!filePath.startsWith(`${devaimPath}${path.sep}`)) throw new Error(`Refusing to write outside .devaim: ${relativePath}`);
  return filePath;
}

function copyDirectory(fromWorktreePath: string, toWorktreePath: string): void {
  const source = path.join(fromWorktreePath, DEVAIM_DIR);
  if (!fs.existsSync(source)) return;
  fs.cpSync(source, path.join(toWorktreePath, DEVAIM_DIR), { recursive: true, force: true });
}
