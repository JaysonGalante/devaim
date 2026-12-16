const EFFORT_OPTION_START = /^\s*(?:-\w,\s*)?--effort\b/;
const NEXT_OPTION_START = /^\s*-/;
const EXPLICIT_CHOICES = /\(choices:\s*([^)]+)\)/i;
const PARENTHETICAL = /\(([^)]+)\)/g;
const EFFORT_TOKEN = /^["']?([a-z][a-z0-9-]*)["']?$/i;
const ANCHOR_EFFORTS = new Set(['low', 'medium', 'high', 'max']);

export function parseClaudeSupportedEfforts(helpText: string): string[] | null {
  const lines = helpText.split(/\r?\n/);
  const startIndex = lines.findIndex((line) => EFFORT_OPTION_START.test(line));
  if (startIndex === -1) return null;

  const optionLines = [lines[startIndex]!];
  for (let index = startIndex + 1; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (!line.trim() || NEXT_OPTION_START.test(line)) break;
    optionLines.push(line);
  }

  const block = optionLines.join(' ');
  const explicitMatch = EXPLICIT_CHOICES.exec(block);
  if (explicitMatch) {
    return parseEffortTokenList(explicitMatch[1]!, { requireAnchor: false });
  }

  for (const match of block.matchAll(PARENTHETICAL)) {
    const parsed = parseEffortTokenList(match[1]!, { requireAnchor: true });
    if (parsed && parsed.length >= 2) return parsed;
  }
  return null;
}

function parseEffortTokenList(rawList: string, { requireAnchor }: { requireAnchor: boolean }): string[] | null {
  const parts = rawList
    .split(/[,|]/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length === 0) return null;
  const levels: string[] = [];
  for (const part of parts) {
    const match = EFFORT_TOKEN.exec(part);
    if (!match) return null;
    const normalized = match[1]!.toLowerCase();
    if (!levels.includes(normalized)) levels.push(normalized);
  }
  if (requireAnchor && !levels.some((level) => ANCHOR_EFFORTS.has(level))) return null;
  return levels.length > 0 ? levels : null;
}
