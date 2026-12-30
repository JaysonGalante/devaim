import type { MemoryFileStore } from '#main/memories/application/manage-memories.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import { findProjectRepository } from '#main/settings/domain/repositories.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { Project } from '#shared/contract';
import { buildAgentInstructionLines } from '../domain/agent-instructions.ts';
import { buildConnectors } from '../domain/connectors.ts';
import { LOCAL_PROVIDER_ID, buildLocalProviders } from '../domain/local-models.ts';
import { type Connector, type ProviderSelection, buildOpencodeConfig } from '../domain/opencode-config.ts';
import { buildProviderKeyConfig, filterProviderKeys } from '../domain/provider-environment.ts';
import { buildProviderPolicies } from '../domain/provider-policies.ts';
import type {
  AgentInstructionsFile,
  ClaudeCodeGateway,
  ClaudeConfigGateway,
  LocalModelGateway,
  ModelCatalogStore,
  OpencodeGateway,
} from './ports.ts';

export interface AgentConfigDependencies {
  settings: SettingsStore;
  opencode: OpencodeGateway;
  claude: ClaudeConfigGateway & Pick<ClaudeCodeGateway, 'fetchSupportedEfforts'>;
  localModels: LocalModelGateway;
  savedModelCatalog: ModelCatalogStore;
  agentInstructions: AgentInstructionsFile;
  memoryFiles: Pick<MemoryFileStore, 'indexPath'>;
  system: SystemGateway;
}

export async function fetchProjectConnectors(
  { settings, opencode, claude, system }: AgentConfigDependencies,
  project: Project,
): Promise<Connector[]> {
  const repository = findProjectRepository(settings.fetch(), project);
  return buildConnectors({
    opencodeServers: await opencode.fetchMcpServers(project.worktreePath),
    claudeServers: claude.readMcpServers({ repoPath: repository.path, worktreePath: project.worktreePath }),
    isCommandInstalled: system.isCommandInstalled,
    disabledIds: project.disabledConnectors,
  });
}

export async function buildProjectConfigContent(
  dependencies: AgentConfigDependencies,
  project: Project,
  {
    pluginUrls = [],
    toolInstructionPaths = [],
    isForConversation = false,
  }: { pluginUrls?: string[]; toolInstructionPaths?: string[]; isForConversation?: boolean } = {},
): Promise<string> {
  const [connectors, providerSelection] = await Promise.all([
    fetchProjectConnectors(dependencies, project),
    buildProviderSelection(dependencies),
  ]);
  return JSON.stringify(
    buildOpencodeConfig({
      model: project.model,
      variant: project.variant,
      connectors,
      instructionPaths: [...writeAgentInstructions(dependencies), ...toolInstructionPaths],
      pluginUrls,
      isForConversation,
      providerSelection,
    }),
  );
}

export async function buildSharedConfigContent(
  dependencies: AgentConfigDependencies,
  { model = null, variant = null }: { model?: string | null; variant?: string | null } = {},
): Promise<string> {
  return JSON.stringify(
    buildOpencodeConfig({
      model,
      variant,
      instructionPaths: writeAgentInstructions(dependencies),
      providerSelection: await buildProviderSelection(dependencies),
    }),
  );
}

type ProviderSelectionDependencies = {
  settings: Pick<SettingsStore, 'fetch' | 'fetchProviderKeys'>;
  localModels: Pick<LocalModelGateway, 'baseUrl' | 'isRunning' | 'listModels'>;
};

export async function buildModelListConfigContent(dependencies: ProviderSelectionDependencies): Promise<string> {
  return JSON.stringify(buildOpencodeConfig({ providerSelection: await buildProviderSelection(dependencies) }));
}

export async function buildProviderSelection({ settings, localModels }: ProviderSelectionDependencies): Promise<ProviderSelection> {
  const { disabledProviderIds } = settings.fetch();
  const isOllamaOn = !disabledProviderIds.includes(LOCAL_PROVIDER_ID);
  const localProviders =
    isOllamaOn && (await localModels.isRunning()) ? buildLocalProviders(await localModels.listModels(), localModels.baseUrl) : {};
  return {
    providers: { ...localProviders, ...buildProviderKeyConfig(filterProviderKeys(settings.fetchProviderKeys(), disabledProviderIds)) },
    policies: buildProviderPolicies(disabledProviderIds),
  };
}

function writeAgentInstructions({ settings, agentInstructions, memoryFiles, system }: AgentConfigDependencies): string[] {
  const { agentLanguage, shareMemoriesWithAgents } = settings.fetch();
  const memoryIndexPath = memoryFiles.indexPath();
  const instructionsPath = agentInstructions.write(
    buildAgentInstructionLines({
      agentLanguage,
      memoryIndexPath: shareMemoriesWithAgents && system.fileExists(memoryIndexPath) ? memoryIndexPath : null,
    }),
  );
  return instructionsPath === null ? [] : [instructionsPath];
}
