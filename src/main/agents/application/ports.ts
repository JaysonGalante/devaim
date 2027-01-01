import type {
  AccountsSummary,
  DevaimRequestKind,
  ModelInfo,
  OllamaModel,
  Project,
  ProviderOAuthAttempt,
  ProviderOAuthStatus,
  ProviderSignInMethod,
  PullProgress,
  PullResult,
} from '#shared/contract';
import type { ClaudeMcpServer } from '../domain/connectors.ts';
import type { SessionModel } from '../domain/session-model.ts';
import type { ProviderAccount } from '../domain/model-providers.ts';
import type { McpConfig } from '../domain/opencode-config.ts';
import type { OpencodeMcpServerEntry } from '../domain/opencode-mcp-servers.ts';

export interface OpencodeSession {
  id: string;
  title?: string;
  updated: number;
  directory: string;
}

export interface OpencodeGateway {
  binaryPath: string;
  environment(): Record<string, string>;
  waitForDatabase(): Promise<void>;
  // A refresh lists them on a server that has just started, for what OpenCode reads only when it starts, such as the
  // Claude Code login.
  listModels(configContent: string, options?: { refresh: boolean }): Promise<ModelInfo[]>;
  fetchMcpServers(directory: string): Promise<Record<string, McpConfig>>;
  fetchMcpServerEntries(directory: string): Promise<Record<string, OpencodeMcpServerEntry>>;
  // The last sessions of the repository of a folder and of its worktrees, without those of the sub-agents.
  listSessions(directory: string, count: number): Promise<OpencodeSession[]>;
  createSession(directory: string, model: SessionModel | null): Promise<string>;
  deleteSession(sessionId: string): Promise<void>;
  updateSessionModel(sessionId: string, buildModel: (current: SessionModel | null) => SessionModel | null): Promise<SessionModel | null>;
  moveSession(sessionId: string, directory: string): Promise<void>;
  listQueuedRequests(sessionId: string): Promise<DevaimRequestKind[]>;
  listProviderAccounts(): Promise<ProviderAccount[]>;
  fetchIntegrationMethods(providerId: string): Promise<ProviderSignInMethod[]>;
  connectProviderWithKey(providerId: string, key: string, answers?: Record<string, string>): Promise<void>;
  startProviderOAuth(providerId: string, methodId: string, answers?: Record<string, string>): Promise<ProviderOAuthSession>;
  connectExternalLogin(providerId: string, methodId: string): Promise<ExternalLoginResult>;
  logOut(credentialIds: string[]): Promise<void>;
  close(): Promise<void>;
}

export interface SavedModelCatalog {
  // Tells the config that the models were listed with.
  key: string;
  models: ModelInfo[];
}

// The last list of models that OpenCode gave, kept for the next start of devaim.
export interface ModelCatalogStore {
  fetch(): SavedModelCatalog | null;
  save(catalog: SavedModelCatalog): void;
  clear(): void;
}

export interface ProviderOAuthSession {
  attempt: ProviderOAuthAttempt;
  poll(): Promise<ProviderOAuthStatus>;
  complete(code: string): Promise<void>;
  cancel(): Promise<void>;
  close(): void;
}

export type ExternalLoginResult = { isConnected: true } | { isConnected: false; problem: string | null };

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
}

export interface ClaudeCodeGateway {
  installerUrl: string;
  findExecutable(): string | null;
  fetchAccount(): Promise<AccountsSummary['claudeCode']>;
  fetchSupportedEfforts?(): Promise<string[] | null>;
  logOut(): Promise<void>;
}

export interface LocalModelGateway {
  baseUrl: string;
  isInstalled(): boolean;
  isRunning(): Promise<boolean>;
  listModels(): Promise<OllamaModel[]>;
  pull(name: string, onProgress: (progress: PullProgress) => void): Promise<PullResult>;
  cancelPull(name: string): void;
  deleteModel(name: string): Promise<void>;
  listPullingModels(): string[];
}

// A tool that a plugin of devaim gives the agent. The config of OpenCode names both.
export interface PluginTool {
  pluginUrl: string;
  // The file that tells the agent when to use it.
  instructionsPath: string;
}

export interface AgentInstructionsFile {
  write(lines: string[]): string | null;
}

export interface FeaturePlanInstructionsFile {
  write(project: Project): string;
}
