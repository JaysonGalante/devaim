import path from 'node:path';
import type { MemoryType, NewMemory } from '#shared/contract';
import { UserFacingError } from '#shared/errors.ts';

export const MEMORY_INDEX = 'MEMORY.md';
export const MEMORY_TYPES: MemoryType[] = ['user', 'feedback', 'project', 'reference'];

const MEMORY_FILE = /^[a-z0-9][a-z0-9_-]*\.md$/i;
const MEMORY_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function buildMemoryIndexPath(directory: string): string {
  return path.join(directory, MEMORY_INDEX);
}

export function buildClaudeMemoryDirectory(homedir: string, repoPath: string): string {
  return path.join(homedir, '.claude', 'projects', repoPath.replace(/[^A-Za-z0-9]/g, '-'), 'memory');
}

export function isMemoryFileName(fileName: string): boolean {
  return MEMORY_FILE.test(fileName) && fileName.toLowerCase() !== MEMORY_INDEX.toLowerCase();
}

export function assertMemoryFileName(fileName: string): void {
  if (!isMemoryFileName(fileName)) throw new Error(`Invalid memory file ${fileName}.`);
}

export function parseMemoryFrontmatter(content: string): { name: string | null; description: string; type: string | null } {
  const frontmatter = content.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
  const readValue = (pattern: RegExp) =>
    frontmatter
      .match(pattern)?.[1]
      ?.trim()
      .replace(/^"(.*)"$/, '$1') ?? null;
  return {
    name: readValue(/^name:\s*(.+)$/m),
    description: readValue(/^description:\s*(.+)$/m) ?? '',
    type: readValue(/^\s*type:\s*(.+)$/m),
  };
}

export function buildNewMemoryFile({ name, type, description, body }: NewMemory): { fileName: string; content: string; indexLine: string } {
  if (!MEMORY_NAME.test(name) || !isMemoryFileName(`${name}.md`)) throw new UserFacingError('errors.memories.invalidName');
  if (!MEMORY_TYPES.includes(type)) throw new UserFacingError('errors.memories.invalidType', { types: MEMORY_TYPES.join(', ') });
  if (!description.trim()) throw new UserFacingError('errors.memories.missingDescription');
  const fileName = `${name}.md`;
  const frontmatter = ['---', `name: ${name}`, `description: ${description.trim()}`, 'metadata:', `  type: ${type}`, '---'].join('\n');
  const title = name.split('-').join(' ');
  return {
    fileName,
    content: `${frontmatter}\n\n${body.trim()}\n`,
    indexLine: `- [${title.charAt(0).toUpperCase()}${title.slice(1)}](${fileName}) — ${description.trim()}`,
  };
}

export function buildMemoryIndexLine(fileName: string, content: string): string {
  const { name, description } = parseMemoryFrontmatter(content);
  const rawTitle = (name ?? fileName.replace(/\.md$/i, '')).replace(/[-_]+/g, ' ').trim();
  const title = rawTitle ? `${rawTitle.charAt(0).toUpperCase()}${rawTitle.slice(1)}` : fileName;
  return description ? `- [${title}](${fileName}) — ${description}` : `- [${title}](${fileName})`;
}

export function findIndexLineForFile(index: string | null, fileName: string): string | null {
  if (!index) return null;
  return (
    index
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.includes(`](${fileName})`)) ?? null
  );
}

export function appendIndexLine(index: string | null, line: string): string {
  const content = index ?? '# Memory index\n\n';
  return `${content}${content.endsWith('\n') ? '' : '\n'}${line}\n`;
}

export function mergeMemoryIndex(existingIndex: string | null, entries: Array<{ fileName: string; line: string }>): string {
  let index = existingIndex ?? '# Memory index\n\n';
  for (const { fileName, line } of entries) {
    if (index.includes(`](${fileName})`)) continue;
    index = appendIndexLine(index, line);
  }
  return index;
}

export function removeIndexLine(index: string, fileName: string): string {
  return index
    .split('\n')
    .filter((line) => !line.includes(`](${fileName})`))
    .join('\n');
}
