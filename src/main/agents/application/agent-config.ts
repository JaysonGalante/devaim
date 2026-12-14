import { buildMemoryIndexPath } from '#main/memories/domain/memory.ts';
import type { SettingsStore } from '#main/settings/application/ports.ts';
import type { SystemGateway } from '#main/shared/infrastructure/system.ts';
import type { Project } from '#shared/contract';
import { buildAgentInstructionLines } from '../domain/agent-instructions.ts';
import { buildConnectors } from '../domain/connectors.ts';
import { buildLocalProviders } from '../domain/local-models.ts';
import { type Connector, type ProviderSelection, buildOpencodeConfig } from '../domain/opencode-config.ts';
import { buildProviderKeyConfig } from '../domain/provider-environment.ts';
import type { AgentInstructionsFile, ClaudeConfigGateway, LocalModelGateway, OpencodeGateway } from './ports.ts';

export interface AgentConfigDependencies {
  settings: SettingsStore;
  opencode: OpencodeGateway;
  claude: ClaudeConfigGateway;
  localModels: LocalModelGateway;
  agentInstructions: AgentInstructionsFile;
  system: SystemGateway;
  agentEventPluginUrl: string;
}

export async function fetchProjectConnectors(
  { settings, opencode, claude, system }: AgentConfigDependencies,
  project: Project,
): Promise<Connector[]> {
  return buildConnectors({
    opencodeServers: await opencode.fetchMcpServers(project.worktreePath),
    claudeServers: claude.readMcpServers({ repoPath: settings.fetch().repoPath, worktreePath: project.worktreePath }),
    isCommandInstalled: system.isCommandInstalled,
    disabledIds: project.disabledConnectors,
  });
}

export async function buildProjectConfigContent(
  dependencies: AgentConfigDependencies,
  project: Project,
  { hasAgentEvents }: { hasAgentEvents: boolean },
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
      instructionsPath: writeAgentInstructions(dependencies),
      pluginUrls: hasAgentEvents ? [dependencies.agentEventPluginUrl] : [],
      providerSelection,
    }),
  );
}

export async function buildSharedConfigContent(dependencies: AgentConfigDependencies): Promise<string> {
  return JSON.stringify(
    buildOpencodeConfig({
      instructionsPath: writeAgentInstructions(dependencies),
      providerSelection: await buildProviderSelection(dependencies),
    }),
  );
}

type ProviderSelectionDependencies = {
  settings: Pick<SettingsStore, 'fetchProviderKeys'>;
  localModels: Pick<LocalModelGateway, 'baseUrl' | 'isRunning' | 'listModels'>;
};

export async function buildModelListConfigContent(dependencies: ProviderSelectionDependencies): Promise<string> {
  return JSON.stringify(buildOpencodeConfig({ providerSelection: await buildProviderSelection(dependencies) }));
}

export async function buildProviderSelection({ settings, localModels }: ProviderSelectionDependencies): Promise<ProviderSelection> {
  const localProviders = (await localModels.isRunning()) ? buildLocalProviders(await localModels.listModels(), localModels.baseUrl) : {};
  return { providers: { ...localProviders, ...buildProviderKeyConfig(settings.fetchProviderKeys()) }, policies: [] };
}

function writeAgentInstructions({ settings, agentInstructions, system }: AgentConfigDependencies): string | null {
  const { agentLanguage, shareMemoriesWithAgents, repoPath } = settings.fetch();
  const memoryIndexPath = buildMemoryIndexPath(system.homedir, repoPath);
  return agentInstructions.write(
    buildAgentInstructionLines({
      agentLanguage,
      memoryIndexPath: shareMemoriesWithAgents && system.fileExists(memoryIndexPath) ? memoryIndexPath : null,
    }),
  );
}
