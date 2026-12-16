import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { MemoryList, NewMemory } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';
import { text } from '#shared/i18n/text.ts';
import {
  MEMORY_INDEX,
  appendIndexLine,
  assertMemoryFileName,
  buildMemoryIndexLine,
  buildNewMemoryFile,
  isMemoryFileName,
  mergeMemoryIndex,
  parseMemoryFrontmatter,
  removeIndexLine,
} from '../domain/memory.ts';

export interface MemoryFileStore {
  directory(): string;
  indexPath(): string;
  list(): Array<{ fileName: string; modifiedAt: string }>;
  read(fileName: string): string | null;
  write(fileName: string, content: string): void;
  remove(fileName: string): void;
}

export interface ImportedMemoryFile {
  fileName: string;
  content: string;
  indexLine?: string | null;
}

interface MemoryDependencies {
  memoryFiles: MemoryFileStore;
  confirmation: Confirmation;
}

export function listMemories({ memoryFiles }: Pick<MemoryDependencies, 'memoryFiles'>): MemoryList {
  const memories = memoryFiles
    .list()
    .filter(({ fileName }) => isMemoryFileName(fileName))
    .map(({ fileName, modifiedAt }) => ({
      fileName,
      modifiedAt,
      ...parseMemoryFrontmatter(memoryFiles.read(fileName) ?? ''),
    }))
    .sort((first, second) => second.modifiedAt.localeCompare(first.modifiedAt));
  return { directory: memoryFiles.directory(), memories };
}

export function readMemory({ memoryFiles }: Pick<MemoryDependencies, 'memoryFiles'>, fileName: string): string {
  assertMemoryFileName(fileName);
  return memoryFiles.read(fileName) ?? '';
}

export function writeMemory({ memoryFiles }: Pick<MemoryDependencies, 'memoryFiles'>, fileName: string, content: string): void {
  assertMemoryFileName(fileName);
  if (memoryFiles.read(fileName) === null) throw new Error(`The memory ${fileName} does not exist.`);
  memoryFiles.write(fileName, content);
}

export function createMemory({ memoryFiles }: Pick<MemoryDependencies, 'memoryFiles'>, memory: NewMemory): string {
  const { fileName, content, indexLine } = buildNewMemoryFile(memory);
  if (memoryFiles.read(fileName) !== null) throw new UserFacingError('errors.memories.nameTaken', { name: memory.name });
  memoryFiles.write(fileName, content);
  memoryFiles.write(MEMORY_INDEX, appendIndexLine(memoryFiles.read(MEMORY_INDEX), indexLine));
  return fileName;
}

export async function deleteMemory({ memoryFiles, confirmation }: MemoryDependencies, fileName: string): Promise<boolean> {
  assertMemoryFileName(fileName);
  const isConfirmed = await confirmation.confirm({
    message: text('settings.memories.deleteConfirm', { file: fileName }),
    details: [text('settings.memories.deleteDetails')],
    confirmLabel: text('settings.memories.deleteMemory'),
  });
  if (!isConfirmed) return false;
  memoryFiles.remove(fileName);
  const index = memoryFiles.read(MEMORY_INDEX);
  if (index !== null) memoryFiles.write(MEMORY_INDEX, removeIndexLine(index, fileName));
  return true;
}

export function importMemoriesIntoStore(
  memoryFiles: MemoryFileStore,
  files: ImportedMemoryFile[],
): { importedCount: number; skippedCount: number } {
  let importedCount = 0;
  let skippedCount = 0;
  const newEntries: Array<{ fileName: string; line: string }> = [];
  for (const file of files) {
    if (!isMemoryFileName(file.fileName)) continue;
    if (memoryFiles.read(file.fileName) !== null) {
      skippedCount += 1;
      continue;
    }
    memoryFiles.write(file.fileName, file.content);
    newEntries.push({
      fileName: file.fileName,
      line: file.indexLine?.trim() || buildMemoryIndexLine(file.fileName, file.content),
    });
    importedCount += 1;
  }
  if (newEntries.length > 0) {
    memoryFiles.write(MEMORY_INDEX, mergeMemoryIndex(memoryFiles.read(MEMORY_INDEX), newEntries));
  }
  return { importedCount, skippedCount };
}
