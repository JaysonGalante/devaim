import type { ToolCall } from '#shared/contract';
import { type Text, joinTexts, text } from '#shared/i18n/text.ts';

type ToolFamily = 'read' | 'searched' | 'edited' | 'wrote' | 'ran' | 'web' | 'asked' | 'question' | 'skill' | 'used';

// What each tool does, by its name. Those of the MCP servers have names of their own.
const FAMILIES = new Map<string, ToolFamily>([
  ['read', 'read'],
  ['glob', 'searched'],
  ['grep', 'searched'],
  ['edit', 'edited'],
  ['patch', 'edited'],
  ['write', 'wrote'],
  ['shell', 'ran'],
  ['webfetch', 'web'],
  ['websearch', 'web'],
  ['subagent', 'asked'],
  ['question', 'question'],
  ['skill', 'skill'],
]);
// What shows by itself once it is done. Its line is apart from the start, so that the other calls stay where they are.
const SHOWN_APART: ReadonlySet<ToolFamily> = new Set(['edited', 'wrote', 'asked']);
// What the call is about, in the input of the tools: the first one that is there.
const TARGET_FIELDS = ['path', 'filePath', 'command', 'pattern', 'url', 'query', 'description', 'name'];

// What the calls in a row did, such as "Read 2 files · Ran a command".
export function describeToolCalls(calls: readonly ToolCall[]): Text {
  const groups = Map.groupBy(calls, ({ toolName }) => findFamily(toolName));
  return joinTexts(
    [...groups].map(([family, group]) => describeFamily(family, group)),
    ' · ',
  );
}

export function describeToolTarget({ input }: ToolCall): string | null {
  const field = TARGET_FIELDS.find((name) => typeof input[name] === 'string' && input[name].trim() !== '');
  return field === undefined ? null : String(input[field]);
}

// Whether a call folds with those before and after it.
export function canFold({ toolName }: ToolCall): boolean {
  return !SHOWN_APART.has(findFamily(toolName));
}

// After a crash of the agent, a call keeps its last status: it runs only while the agent works.
export function isRunning({ status }: ToolCall, isWorking: boolean): boolean {
  return isWorking && (status === 'running' || status === 'being-written');
}

function findFamily(toolName: string): ToolFamily {
  return FAMILIES.get(toolName) ?? 'used';
}

function describeFamily(family: ToolFamily, [first, ...others]: readonly ToolCall[]): Text {
  if (others.length > 0) return text(`conversations.tool.${family}Many`, { count: others.length + 1 });
  return family === 'used' ? text('conversations.tool.used', { tool: first?.toolName ?? '' }) : text(`conversations.tool.${family}`);
}
