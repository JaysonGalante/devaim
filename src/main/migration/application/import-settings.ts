import { type ConfigMerge, mergeMissingMcpServers, mergeMissingShellRules } from '#main/agents/domain/global-opencode-config.ts';
import type { McpConfig } from '#main/agents/domain/opencode-config.ts';
import { type ImportedMemoryFile, type MemoryFileStore, importMemoriesIntoStore } from '#main/memories/application/manage-memories.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { Confirmation } from '#main/shared/infrastructure/confirmation-dialog.ts';
import type { ImportItem, ImportItemId, ImportResult, ImportScan } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { IMPORT_ITEMS, appendImportedInstructions, buildPermissionRules, convertClaudeAgent } from '../domain/claude-import.ts';

export interface OrchestratorSnapshot {
  memories: ImportedMemoryFile[];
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
  readMemories(repoPaths: string[]): ImportedMemoryFile[];
  readSnapshot(repoPaths: string[]): OrchestratorSnapshot;
}

export interface OpencodeConfigTarget {
  findConfigPath(): string;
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
  confirmation: Confirmation;
  importSource: OrchestratorSource;
  opencodeConfig: OpencodeConfigTarget;
}

export function scanImport(dependencies: ImportDependencies): ImportScan {
  const snapshot = dependencies.importSource.readSnapshot(listOrderedRepoPaths(dependencies.settings));
  const counts: Record<ImportItemId, number> = {
    memories: snapshot.memories.length,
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
    message: text('settings.import.importConfirm', { count: itemIds.length, source: dependencies.importSource.name }),
    details: [text('settings.import.importDetails')],
    confirmLabel: text('settings.import.import'),
  });
  if (!isConfirmed) return null;
  const snapshot = dependencies.importSource.readSnapshot(listOrderedRepoPaths(dependencies.settings));
  return itemIds.map((id) => ({ id, label: IMPORT_ITEMS[id].label, ...IMPORTERS[id](dependencies, snapshot) }));
}

type ImportOutcome = Omit<ImportResult, 'id' | 'label'>;

const IMPORTERS: Record<ImportItemId, (dependencies: ImportDependencies, snapshot: OrchestratorSnapshot) => ImportOutcome> = {
  memories({ settings, memoryFiles }, { memories }) {
    const { importedCount, skippedCount } = importMemoriesIntoStore(memoryFiles, memories);
    if (memories.length > 0 && !settings.fetch().shareMemoriesWithAgents) {
      settings.update({ shareMemoriesWithAgents: true });
    }
    return { importedCount, skippedCount, note: null };
  },
  instructions({ opencodeConfig, importSource }, { instructions }) {
    if (!instructions) return { importedCount: 0, skippedCount: 0, note: null };
    const content = appendImportedInstructions(opencodeConfig.readInstructions(), instructions, importSource.name);
    if (content) opencodeConfig.writeInstructions(content);
    return { importedCount: content ? 1 : 0, skippedCount: content ? 0 : 1, note: null };
  },
  'mcp-servers': (dependencies, { mcpServers }) => mergeIntoConfig(dependencies, (config) => mergeMissingMcpServers(config, mcpServers)),
  permissions: (dependencies, { permissions }) =>
    mergeIntoConfig(dependencies, (config) => mergeMissingShellRules(config, buildPermissionRules(permissions))),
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

function listOrderedRepoPaths(settings: SettingsStore): string[] {
  const { repoPath, repositories } = settings.fetch();
  return [repoPath, ...repositories.map((repository) => repository.path).filter((candidate) => candidate !== repoPath)].filter(Boolean);
}

function mergeIntoConfig({ opencodeConfig }: ImportDependencies, merge: (config: Record<string, unknown>) => ConfigMerge): ImportOutcome {
  const config = opencodeConfig.readConfig();
  if (!config) return buildUnreadableConfigOutcome();
  const { merged, addedCount, skippedCount } = merge(config);
  opencodeConfig.writeConfig(merged);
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
    note: text('errors.connectors.commentedConfigEntries'),
  };
}
