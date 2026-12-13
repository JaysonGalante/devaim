import type { Project } from '../../../shared/contract/projects.ts';
import { buildMemoryIndexPath } from '../../memories/domain/memory.ts';
import type { SettingsStore } from '../../settings/application/ports.ts';
import type { SystemGateway } from '../../shared/infrastructure/system.ts';
import { buildAgentInstructionLines } from '../domain/agent-instructions.ts';
import { buildConnectors } from '../domain/connectors.ts';
import { buildLocalProviderConfig } from '../domain/local-models.ts';
import { type Connector, type ProviderConfig, buildOpencodeConfig } from '../domain/opencode-config.ts';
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
  const [connectors, providerConfig] = await Promise.all([
    fetchProjectConnectors(dependencies, project),
    buildRunningLocalProviderConfig(dependencies),
  ]);
  return JSON.stringify(
    buildOpencodeConfig({
      model: project.model,
      variant: project.variant,
      connectors,
      instructionsPath: writeAgentInstructions(dependencies),
      pluginUrls: hasAgentEvents ? [dependencies.agentEventPluginUrl] : [],
      providerConfig,
    }),
  );
}

export async function buildSharedConfigContent(dependencies: AgentConfigDependencies): Promise<string> {
  return JSON.stringify(
    buildOpencodeConfig({
      instructionsPath: writeAgentInstructions(dependencies),
      providerConfig: await buildRunningLocalProviderConfig(dependencies),
    }),
  );
}

export async function buildRunningLocalProviderConfig({
  localModels,
}: Pick<AgentConfigDependencies, 'localModels'>): Promise<ProviderConfig> {
  if (!(await localModels.isRunning())) return {};
  return buildLocalProviderConfig(await localModels.listModels(), localModels.baseUrl);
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
