import path from 'node:path';
import type { FileDiffInfo } from '@opencode/client';
import type { FileEdit } from '#shared/contract';

// A call of a tool that went well, as OpenCode tells it.
export interface DoneCall {
  toolName: string;
  input: Record<string, unknown>;
  metadata: Record<string, unknown> | undefined;
  output: string;
}

const WRITE_TOOL = 'write';
// OpenCode has "patch" in place of the others for some models, such as those of OpenAI.
const DIFF_TOOLS: ReadonlySet<string> = new Set(['edit', 'patch']);
// What "write" says of a file that was not there. It says "Wrote file" of one that it wrote over.
const CREATED_FILE = /^Created file\b/;
const FIRST_HUNK = /^@@ /m;
const EDIT_KINDS: Record<FileDiffInfo['status'], FileEdit['kind']> = { added: 'added', modified: 'changed', deleted: 'deleted' };

// The files that a tool changed. OpenCode gives the diff of each one, with a path that starts from the folder where the agent works,
// or a whole one out of it. Of what "write" does, it gives no diff: only what the agent wrote.
export function listFileEdits({ toolName, input, metadata, output }: DoneCall, directory: string): FileEdit[] {
  if (toolName === WRITE_TOOL) return describeWrittenFile(input, output, directory);
  if (!DIFF_TOOLS.has(toolName)) return [];
  const files: unknown[] = Array.isArray(metadata?.files) ? metadata.files : [];
  return files.filter(isFileDiff).map(({ file, patch, status, additions, deletions }) => ({
    kind: EDIT_KINDS[status],
    path: path.resolve(directory, file),
    diff: readHunks(patch),
    lines: { added: additions, removed: deletions },
  }));
}

function describeWrittenFile({ path: file, content }: Record<string, unknown>, output: string, directory: string): FileEdit[] {
  if (typeof file !== 'string' || typeof content !== 'string') return [];
  const isNew = CREATED_FILE.test(output);
  const lines = content === '' ? [] : content.replace(/\n$/, '').split('\n');
  return [
    {
      kind: isNew ? 'added' : 'overwritten',
      path: path.resolve(directory, file),
      diff: buildWholeFileDiff(lines, isNew),
      lines: { added: isNew ? lines.length : 0, removed: 0 },
    },
  ];
}

function buildWholeFileDiff(lines: string[], isNew: boolean): string {
  if (lines.length === 0) return '';
  const count = lines.length;
  const hunk = isNew ? `@@ -0,0 +1,${count} @@` : `@@ -1,${count} +1,${count} @@`;
  return `${[hunk, ...lines.map((line) => `${isNew ? '+' : ' '}${line}`)].join('\n')}\n`;
}

// The names of the file come before its first hunk.
function readHunks(patch: string): string {
  const start = patch.search(FIRST_HUNK);
  return start < 0 ? '' : patch.slice(start);
}

// What a tool says of itself has no type, and a plugin can take the place of one.
function isFileDiff(value: unknown): value is FileDiffInfo {
  const { file, patch, status, additions, deletions } = (value ?? {}) as Partial<Record<keyof FileDiffInfo, unknown>>;
  return (
    [file, patch].every((one) => typeof one === 'string') &&
    [additions, deletions].every((one) => typeof one === 'number') &&
    typeof status === 'string' &&
    Object.hasOwn(EDIT_KINDS, status)
  );
}
