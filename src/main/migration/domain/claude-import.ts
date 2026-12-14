import type { ImportItemId } from '#shared/contract';
import type { MessageKey } from '#shared/i18n/translate.ts';

const BASH_RULE = /^Bash\((.*)\)$/s;
const FRONTMATTER = /^---\n([\s\S]*?)\n---\n?/;

export const IMPORT_ITEMS: Record<ImportItemId, { label: MessageKey; description: MessageKey }> = {
  memories: { label: 'domain.importItems.memories.label', description: 'domain.importItems.memories.description' },
  instructions: { label: 'domain.importItems.instructions.label', description: 'domain.importItems.instructions.description' },
  'mcp-servers': { label: 'domain.importItems.mcpServers.label', description: 'domain.importItems.mcpServers.description' },
  permissions: { label: 'domain.importItems.permissions.label', description: 'domain.importItems.permissions.description' },
  commands: { label: 'domain.importItems.commands.label', description: 'domain.importItems.commands.description' },
  agents: { label: 'domain.importItems.agents.label', description: 'domain.importItems.agents.description' },
  'plugin-skills': { label: 'domain.importItems.pluginSkills.label', description: 'domain.importItems.pluginSkills.description' },
  'agent-defaults': { label: 'domain.importItems.agentDefaults.label', description: 'domain.importItems.agentDefaults.description' },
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
