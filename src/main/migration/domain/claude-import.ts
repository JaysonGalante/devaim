import type { ImportItemId } from '../../../shared/contract/imports.ts';

const BASH_RULE = /^Bash\((.*)\)$/s;
const FRONTMATTER = /^---\n([\s\S]*?)\n---\n?/;

export const IMPORT_ITEMS: Record<ImportItemId, { label: string; description: string }> = {
  memories: { label: 'Memories', description: 'The agents read your memories of this repository.' },
  instructions: { label: 'Global instructions', description: 'Your CLAUDE.md goes into the global OpenCode instructions.' },
  'mcp-servers': { label: 'MCP servers', description: 'Added to the global OpenCode config.' },
  permissions: { label: 'Command permissions', description: 'Your Bash allow and deny rules become OpenCode permissions.' },
  commands: { label: 'Custom commands', description: 'Copied as OpenCode commands.' },
  agents: { label: 'Subagents', description: 'Copied as OpenCode subagents.' },
  'plugin-skills': { label: 'Plugin skills', description: 'The skills of your enabled plugins, copied for OpenCode.' },
  'agent-defaults': { label: 'Effort and auto mode', description: 'Your effort level and auto mode become the defaults of new projects.' },
};

export function convertClaudePermission(rule: string): string | null {
  const command = rule.match(BASH_RULE)?.[1];
  if (command === undefined) return null;
  const pattern = command
    .replace(/\\([()])/g, '$1')
    .replace(/:\*$/, ' *')
    .trim();
  return pattern || null;
}

export function buildPermissionRules({ allow, deny }: { allow: string[]; deny: string[] }): Record<string, 'allow' | 'deny'> {
  const rules: Record<string, 'allow' | 'deny'> = {};
  for (const [list, action] of [
    [allow, 'allow'],
    [deny, 'deny'],
  ] as const) {
    for (const rule of list) {
      const pattern = convertClaudePermission(rule);
      if (pattern) rules[pattern] = action;
    }
  }
  return rules;
}

export function mergeMissingEntries<Value>(
  existing: Record<string, Value>,
  additions: Record<string, Value>,
): { merged: Record<string, Value>; addedCount: number; skippedCount: number } {
  const newKeys = Object.keys(additions).filter((key) => !(key in existing));
  return {
    merged: { ...existing, ...Object.fromEntries(newKeys.map((key) => [key, additions[key] as Value])) },
    addedCount: newKeys.length,
    skippedCount: Object.keys(additions).length - newKeys.length,
  };
}

export function convertClaudeAgent(content: string): string {
  const frontmatter = content.match(FRONTMATTER)?.[1] ?? '';
  const description = frontmatter.match(/^description:\s*(.+)$/m)?.[1]?.trim() ?? 'Imported from Claude Code';
  return `---\ndescription: ${description}\nmode: subagent\n---\n\n${content.replace(FRONTMATTER, '').trim()}\n`;
}

export function appendImportedInstructions(existing: string | null, instructions: string, source: string): string | null {
  const marker = `<!-- Imported from ${source} by devaim -->`;
  if (existing?.includes(marker)) return null;
  return `${existing ? `${existing.trimEnd()}\n\n` : ''}${marker}\n\n${instructions.trim()}\n`;
}
