export const QUICK_PROMPT_CITATION_ORIGIN = 'https://quick-prompt.invalid';

const CITATION_PATH = /^\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const LINE = /^#L([1-9]\d{0,6})$/;

export function readQuickPromptCitation(address: string): { id: string; line: number } | null {
  const url = URL.parse(address);
  if (!url || url.origin !== QUICK_PROMPT_CITATION_ORIGIN) return null;
  const id = CITATION_PATH.exec(url.pathname)?.[1];
  const line = LINE.exec(url.hash)?.[1];
  return id ? { id, line: line ? Number(line) : 1 } : null;
}
