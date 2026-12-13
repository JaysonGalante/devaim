import type { ImportItem, ImportItemId, ImportResult, ImportScan } from '../../../shared/contract/imports.ts';
import { text } from '../../../shared/errors.ts';
import type { McpConfig } from '../../agents/domain/opencode-config.ts';
import { listMemories, type MemoryFileStore } from '../../memories/application/manage-memories.ts';
import type { SettingsStore } from '../../settings/application/ports.ts';
import type { Confirmation } from '../../shared/infrastructure/confirmation-dialog.ts';
import type { SystemGateway } from '../../shared/infrastructure/system.ts';
import {
  IMPORT_ITEMS,
  appendImportedInstructions,
  buildPermissionRules,
  convertClaudeAgent,
  mergeMissingEntries,
} from '../domain/claude-import.ts';

export interface OrchestratorSnapshot {
  instructions: string | null;
  mcpServers: Record<string, McpConfig>;
  permissions: { allow: string[]; deny: string[] };
  commands: Array<{ name: string; content: string }>;
  agents: Array<{ name: string; content: string }>;
  skills: Array<{ name: string; directory: string }>;
  effortLevel: string | null;
  isAutoMode: boolean;
}

export interface OrchestratorSource {
  name: string;
  readSnapshot(repoPath: string): OrchestratorSnapshot;
}

export interface OpencodeConfigTarget {
  readConfig(): Record<string, unknown> | null;
  writeConfig(config: Record<string, unknown>): void;
  readInstructions(): string | null;
  writeInstructions(content: string): void;
  hasFile(kind: 'command' | 'agent' | 'skill', name: string): boolean;
  writeFile(kind: 'command' | 'agent', name: string, content: string): void;
  copySkill(name: string, sourceDirectory: string): void;
}

interface ImportDependencies {
  settings: SettingsStore;
  memoryFiles: MemoryFileStore;
  system: SystemGateway;
  confirmation: Confirmation;
  importSource: OrchestratorSource;
  opencodeConfig: OpencodeConfigTarget;
}

export function scanImport(dependencies: ImportDependencies): ImportScan {
  const snapshot = dependencies.importSource.readSnapshot(dependencies.settings.fetch().repoPath);
  const counts: Record<ImportItemId, number> = {
    memories: listMemories(dependencies).memories.length,
    instructions: snapshot.instructions ? 1 : 0,
    'mcp-servers': Object.keys(snapshot.mcpServers).length,
    permissions: Object.keys(buildPermissionRules(snapshot.permissions)).length,
    commands: snapshot.commands.length,
    agents: snapshot.agents.length,
    'plugin-skills': snapshot.skills.length,
    'agent-defaults': Number(Boolean(snapshot.effortLevel)) + Number(snapshot.isAutoMode),
  };
  const items: ImportItem[] = (Object.keys(IMPORT_ITEMS) as ImportItemId[]).map((id) => ({ id, ...IMPORT_ITEMS[id], count: counts[id] }));
  return { source: dependencies.importSource.name, items };
}

export async function applyImport(dependencies: ImportDependencies, itemIds: ImportItemId[]): Promise<ImportResult[] | null> {
  const isConfirmed = await dependencies.confirmation.confirm({
    message: text('Import {count} items from {source}?', { count: itemIds.length, source: dependencies.importSource.name }),
    details: [text('devaim adds what is missing to the global OpenCode config and to its own settings. It never overwrites what exists.')],
    confirmLabel: text('Import'),
  });
  if (!isConfirmed) return null;
  const snapshot = dependencies.importSource.readSnapshot(dependencies.settings.fetch().repoPath);
  return itemIds.map((id) => ({ id, label: IMPORT_ITEMS[id].label, ...IMPORTERS[id](dependencies, snapshot) }));
}

type ImportOutcome = Omit<ImportResult, 'id' | 'label'>;

const IMPORTERS: Record<ImportItemId, (dependencies: ImportDependencies, snapshot: OrchestratorSnapshot) => ImportOutcome> = {
  memories({ settings }) {
    settings.update({ shareMemoriesWithAgents: true });
    return { importedCount: 1, skippedCount: 0, note: null };
  },
  instructions({ opencodeConfig, importSource }, { instructions }) {
    if (!instructions) return { importedCount: 0, skippedCount: 0, note: null };
    const content = appendImportedInstructions(opencodeConfig.readInstructions(), instructions, importSource.name);
    if (content) opencodeConfig.writeInstructions(content);
    return { importedCount: content ? 1 : 0, skippedCount: content ? 0 : 1, note: null };
  },
  'mcp-servers': (dependencies, { mcpServers }) => mergeIntoConfig(dependencies, 'mcp', mcpServers),
  permissions(dependencies, { permissions }) {
    const config = dependencies.opencodeConfig.readConfig();
    if (!config) return buildUnreadableConfigOutcome();
    const permission = (config.permission ?? {}) as Record<string, unknown>;
    const currentBash = typeof permission.bash === 'object' && permission.bash !== null ? (permission.bash as Record<string, string>) : {};
    const { merged, addedCount, skippedCount } = mergeMissingEntries(currentBash, buildPermissionRules(permissions));
    dependencies.opencodeConfig.writeConfig({ ...config, permission: { ...permission, bash: merged } });
    return { importedCount: addedCount, skippedCount, note: null };
  },
  commands: ({ opencodeConfig }, { commands }) => copyFiles(opencodeConfig, 'command', commands),
  agents: ({ opencodeConfig }, { agents }) =>
    copyFiles(
      opencodeConfig,
      'agent',
      agents.map((agent) => ({ name: agent.name, content: convertClaudeAgent(agent.content) })),
    ),
  'plugin-skills'({ opencodeConfig }, { skills }) {
    const newSkills = skills.filter((skill) => !opencodeConfig.hasFile('skill', skill.name));
    for (const skill of newSkills) opencodeConfig.copySkill(skill.name, skill.directory);
    return { importedCount: newSkills.length, skippedCount: skills.length - newSkills.length, note: null };
  },
  'agent-defaults'({ settings }, { effortLevel, isAutoMode }) {
    const current = settings.fetch();
    const changes = {
      ...(effortLevel && !current.defaultVariant && { defaultVariant: effortLevel }),
      ...(isAutoMode && !current.defaultAutoMode && { defaultAutoMode: true }),
    };
    settings.update(changes);
    return {
      importedCount: Object.keys(changes).length,
      skippedCount: Number(Boolean(effortLevel)) + Number(isAutoMode) - Object.keys(changes).length,
      note: null,
    };
  },
};

function mergeIntoConfig({ opencodeConfig }: ImportDependencies, key: 'mcp', additions: Record<string, unknown>): ImportOutcome {
  const config = opencodeConfig.readConfig();
  if (!config) return buildUnreadableConfigOutcome();
  const { merged, addedCount, skippedCount } = mergeMissingEntries((config[key] ?? {}) as Record<string, unknown>, additions);
  opencodeConfig.writeConfig({ ...config, [key]: merged });
  return { importedCount: addedCount, skippedCount, note: null };
}

function copyFiles(
  target: OpencodeConfigTarget,
  kind: 'command' | 'agent',
  files: Array<{ name: string; content: string }>,
): ImportOutcome {
  const newFiles = files.filter((file) => !target.hasFile(kind, file.name));
  for (const file of newFiles) target.writeFile(kind, file.name, file.content);
  return { importedCount: newFiles.length, skippedCount: files.length - newFiles.length, note: null };
}

function buildUnreadableConfigOutcome(): ImportOutcome {
  return {
    importedCount: 0,
    skippedCount: 0,
    note: text('The OpenCode config has comments, so devaim did not change it. Add these entries by hand.'),
  };
}
