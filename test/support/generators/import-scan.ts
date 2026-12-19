import type { ImportItemId, ImportResult, ImportScan } from '#shared/contract';
import type { MessageKey } from '#shared/i18n/text.ts';

// The texts of each item devaim can import, in the order the main process scans them.
const ITEM_TEXTS: Record<ImportItemId, { label: MessageKey; description: MessageKey }> = {
  memories: { label: 'domain.importItems.memories.label', description: 'domain.importItems.memories.description' },
  instructions: { label: 'domain.importItems.instructions.label', description: 'domain.importItems.instructions.description' },
  'mcp-servers': { label: 'domain.importItems.mcpServers.label', description: 'domain.importItems.mcpServers.description' },
  permissions: { label: 'domain.importItems.permissions.label', description: 'domain.importItems.permissions.description' },
  commands: { label: 'domain.importItems.commands.label', description: 'domain.importItems.commands.description' },
  agents: { label: 'domain.importItems.agents.label', description: 'domain.importItems.agents.description' },
  'plugin-skills': { label: 'domain.importItems.pluginSkills.label', description: 'domain.importItems.pluginSkills.description' },
  'agent-defaults': { label: 'domain.importItems.agentDefaults.label', description: 'domain.importItems.agentDefaults.description' },
};

// What a scan of Claude Code gives: every item, with how many of it the scan found, none unless counts says.
export function generateImportScan(counts: Partial<Record<ImportItemId, number>> = {}, source = 'Claude Code'): ImportScan {
  const items = (Object.keys(ITEM_TEXTS) as ImportItemId[]).map((id) => ({ id, ...ITEM_TEXTS[id], count: counts[id] ?? 0 }));
  return { source, items };
}

// What an import did of an item: one imported, unless overrides says otherwise.
export function generateImportResult(id: ImportItemId, overrides: Partial<Omit<ImportResult, 'id' | 'label'>> = {}): ImportResult {
  return { id, label: ITEM_TEXTS[id].label, importedCount: 1, skippedCount: 0, note: null, ...overrides };
}
