import type { ChangedFile } from '../../../shared/contract/git.ts';

export function parseGitStatus(output: string): ChangedFile[] {
  const entries = output.split('\0').filter(Boolean);
  const files: ChangedFile[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] ?? '';
    const code = entry.slice(0, 2);
    const isUntracked = code === '??';
    files.push({ path: entry.slice(3), status: isUntracked ? 'U' : (code.trim()[0] ?? '?'), isUntracked });
    if (code[0] === 'R' || code[0] === 'C') index += 1;
  }
  return files;
}

export function buildNewFileDiff(content: string): string {
  return content
    .split('\n')
    .map((line) => `+${line}`)
    .join('\n');
}
