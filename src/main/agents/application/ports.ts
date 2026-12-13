import type { ModelInfo, OllamaModel, PullProgress } from '../../../shared/contract/agents.ts';
import type { ClaudeMcpServer } from '../domain/connectors.ts';
import type { ProviderCatalogEntry, ProviderCredential } from '../domain/model-providers.ts';
import type { McpConfig } from '../domain/opencode-config.ts';

export interface OpencodeSession {
  id: string;
  title: string;
  created: number;
  updated: number;
  directory: string;
}

export interface OpencodeGateway {
  binaryPath: string;
  environment(): Record<string, string>;
  listModels(configContent: string): Promise<ModelInfo[]>;
  fetchMcpServers(directory: string): Promise<Record<string, McpConfig>>;
  listSessions(directory: string, count: number): Promise<OpencodeSession[]>;
  deleteSession(sessionId: string, directory: string): Promise<void>;
  logOut(providerId: string): Promise<void>;
  readCredentials(): Record<string, ProviderCredential>;
  readProviderCatalog(): Record<string, ProviderCatalogEntry>;
}

export interface GoogleCloudGateway {
  isInstalled(): boolean;
  hasApplicationDefaultCredentials(): boolean;
}

export interface ClipboardReader {
  readText(): Promise<string>;
}

export interface OpenRouterSignIn {
  signIn(): Promise<string>;
}

export interface ClaudeConfigGateway {
  readMcpServers(paths: { repoPath: string; worktreePath: string }): Record<string, ClaudeMcpServer>;
  findPluginSkillPath(skillName: string): string | null;
}

export interface LocalModelGateway {
  baseUrl: string;
  isInstalled(): boolean;
  isRunning(): Promise<boolean>;
  listModels(): Promise<OllamaModel[]>;
  pull(name: string, onProgress: (progress: PullProgress) => void): Promise<void>;
  cancelPull(name: string): void;
  deleteModel(name: string): Promise<void>;
  listPullingModels(): string[];
}

export interface AgentInstructionsFile {
  write(lines: string[]): string | null;
}
