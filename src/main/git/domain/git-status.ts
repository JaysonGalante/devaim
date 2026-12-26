import type { ChangedFile } from '#shared/contract';

const NO_NEWLINE_AT_END = '\\ No newline at end of file\n';

// Reads what `git status --porcelain=v1 -z` writes. A renamed file has its new path, then the one before.
export function parseGitStatus(output: string): ChangedFile[] {
  const entries = output.split('\0').filter(Boolean);
  const files: ChangedFile[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] ?? '';
    const code = entry.slice(0, 2);
    const isUntracked = code === '??';
    const previousPath = code.includes('R') ? entries[index + 1] : undefined;
    files.push({
      path: entry.slice(3),
      status: isUntracked ? 'U' : (code.trim()[0] ?? '?'),
      isUntracked,
      ...(previousPath && { previousPath }),
    });
    if (/[RC]/.test(code)) index += 1;
  }
  return files;
}

// The diff of a file that git does not track yet, as git writes it for a file that it tracks. An empty file has none.
export function buildNewFileDiff(content: string): string {
  if (content === '') return '';
  const lines = content.replace(/\n$/, '').split('\n');
  const range = lines.length === 1 ? '1' : `1,${lines.length}`;
  const addedLines = lines.map((line) => `+${line}\n`).join('');
  return `@@ -0,0 +${range} @@\n${addedLines}${content.endsWith('\n') ? '' : NO_NEWLINE_AT_END}`;
}
