import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { MemoryList, NewMemory } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import {
  MEMORY_INDEX,
  appendIndexLine,
  assertMemoryFileName,
  buildMemoryDirectory,
  buildNewMemoryFile,
  isMemoryFileName,
  parseMemoryFrontmatter,
  removeIndexLine,
} from '../domain/memory.ts';

export interface MemoryFileStore {
  list(directory: string): Array<{ fileName: string; modifiedAt: string }>;
  read(directory: string, fileName: string): string | null;
  write(directory: string, fileName: string, content: string): void;
  remove(directory: string, fileName: string): void;
}

interface MemoryDependencies {
  settings: SettingsStore;
  memoryFiles: MemoryFileStore;
  system: SystemGateway;
  confirmation: Confirmation;
}

export function listMemories(dependencies: MemoryDependencies): MemoryList {
  const directory = resolveDirectory(dependencies);
  const memories = dependencies.memoryFiles
    .list(directory)
    .filter(({ fileName }) => isMemoryFileName(fileName))
    .map(({ fileName, modifiedAt }) => ({
      fileName,
      modifiedAt,
      ...parseMemoryFrontmatter(dependencies.memoryFiles.read(directory, fileName) ?? ''),
    }))
    .sort((first, second) => second.modifiedAt.localeCompare(first.modifiedAt));
  return { directory, memories };
}

export function readMemory(dependencies: MemoryDependencies, fileName: string): string {
  assertMemoryFileName(fileName);
  return dependencies.memoryFiles.read(resolveDirectory(dependencies), fileName) ?? '';
}

export function writeMemory(dependencies: MemoryDependencies, fileName: string, content: string): void {
  assertMemoryFileName(fileName);
  const directory = resolveDirectory(dependencies);
  if (dependencies.memoryFiles.read(directory, fileName) === null) throw new Error(`The memory ${fileName} does not exist.`);
  dependencies.memoryFiles.write(directory, fileName, content);
}

export function createMemory(dependencies: MemoryDependencies, memory: NewMemory): string {
  const directory = resolveDirectory(dependencies);
  const { fileName, content, indexLine } = buildNewMemoryFile(memory);
  if (dependencies.memoryFiles.read(directory, fileName) !== null)
    throw new UserFacingError('errors.memories.nameTaken', { name: memory.name });
  dependencies.memoryFiles.write(directory, fileName, content);
  dependencies.memoryFiles.write(
    directory,
    MEMORY_INDEX,
    appendIndexLine(dependencies.memoryFiles.read(directory, MEMORY_INDEX), indexLine),
  );
  return fileName;
}

export async function deleteMemory(dependencies: MemoryDependencies, fileName: string): Promise<boolean> {
  assertMemoryFileName(fileName);
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('settings.memories.deleteConfirm', { file: fileName }),
    details: [text('settings.memories.deleteDetails')],
    confirmLabel: text('settings.memories.deleteMemory'),
  });
  if (!isConfirmed) return false;
  const directory = resolveDirectory(dependencies);
  dependencies.memoryFiles.remove(directory, fileName);
  const index = dependencies.memoryFiles.read(directory, MEMORY_INDEX);
  if (index !== null) dependencies.memoryFiles.write(directory, MEMORY_INDEX, removeIndexLine(index, fileName));
  return true;
}

function resolveDirectory({ settings, system }: MemoryDependencies): string {
  return buildMemoryDirectory(system.homedir, settings.fetch().repoPath);
}
