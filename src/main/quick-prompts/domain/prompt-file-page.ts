import type { QuickPromptFile } from '#shared/contract';
import { QUICK_PROMPT_CITATION_ORIGIN } from '#shared/quick-prompt-citations.ts';

// Leave space for line numbers and multi-byte characters in the tool's output.
const PAGE_CHARS = 12_000;
const PAGE_LINES = 1_000;

export interface PromptFilePage {
  id: string;
  file: QuickPromptFile;
  offset: number;
  line: number;
}

// A continuation reads the same copy as its citation, even when the worktree has changed.
export function formatPromptFilePage(pages: Map<string, PromptFilePage>, { id, file, offset, line }: PromptFilePage): string {
  const { content, path } = file;
  const lines: string[] = [];
  const limit = offset + PAGE_CHARS;
  while (offset < content.length && offset < limit && lines.length < PAGE_LINES) {
    const newline = content.indexOf('\n', offset);
    const end = newline < 0 ? content.length : newline;
    if (end > limit) {
      if (lines.length > 0) break;
      // One long line can span pages. Never split a surrogate pair.
      const cut = content.codePointAt(limit - 1)! > 0xffff ? limit - 1 : limit;
      lines.push(`${line}: ${content.slice(offset, cut)}`);
      offset = cut;
      break;
    }
    lines.push(`${line}: ${content.slice(offset, end)}`);
    offset = end + 1;
    line++;
  }
  const header = [path, `Cite with ${QUICK_PROMPT_CITATION_ORIGIN}/${id}#L<line>`];
  if (offset < content.length) {
    const cursor = `${id}:${offset}`;
    pages.set(cursor, { id, file, offset, line });
    header.push(`File truncated. To read more, use operation "continue" with value "${cursor}".`);
  }
  return [...header, ...lines].join('\n');
}
