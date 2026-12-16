import type { MessageKey, Text, TranslatableText } from '../i18n/text.ts';

export interface ModelInfo {
  id: string;
  name: string;
  providerId: string;
  variants: string[];
}

export interface ModelList {
  models: ModelInfo[];
  areModelsListed: boolean;
  disabledProviderIds: string[];
  providerLabels: Record<string, Text>;
  areFreeModelsEnabled: boolean;
}

export type ConnectorKind = 'mcp' | 'cli';

export interface ConnectorSummary {
  id: string;
  kind: ConnectorKind;
  name: string;
  origin: MessageKey;
  description: MessageKey;
  enabled: boolean;
}

export interface ReviewSummary {
  id: string;
  label: Text;
  focus: MessageKey;
  isAvailable: boolean;
}

export type ProviderConnectMethod = 'google-cloud' | 'claude-code' | 'browser-sign-in' | 'openrouter-sign-in' | 'api-key';

export type ProviderConnection = Extract<MessageKey, `domain.providers.connection.${string}`> | null;

export interface ModelProvider {
  id: string;
  label: string;
  company: string;
  connectMethod: ProviderConnectMethod;
  hint: MessageKey | null;
  keyPageUrl: string | null;
  connection: ProviderConnection;
  canLogOut: boolean;
}

export interface ModelProviderList {
  providers: ModelProvider[];
  warning: TranslatableText | null;
}

export interface ProviderSignInFormOption {
  label: string;
  value: string;
  description?: string;
}

export interface ProviderSignInFormCondition {
  key: string;
  op: 'eq';
  value: string;
}

export interface ProviderSignInFormField {
  type: 'string';
  key: string;
  title: string;
  placeholder?: string;
  required: boolean;
  options?: ProviderSignInFormOption[];
  when?: ProviderSignInFormCondition[];
}

export interface ProviderSignInMethod {
  id: string;
  type: 'oauth' | 'key';
  label: string;
  form: ProviderSignInFormField[];
}

export interface ProviderOAuthAttempt {
  attemptId: string;
  providerId: string;
  url: string;
  instructions: string;
  mode: 'auto' | 'code';
  paste: boolean;
  expiresAt: number;
}

export type ProviderOAuthStatus = { status: 'pending' | 'complete' | 'expired' } | { status: 'failed'; message: string };

export interface VertexStatus {
  isGcloudInstalled: boolean;
  isSignedIn: boolean;
  projectId: string;
  location: string;
}

export type ClaudeSubscriptionStepKind = 'install' | 'sign-in' | 'connect';

export interface ClaudeSubscriptionStep {
  kind: ClaudeSubscriptionStepKind;
  isDone: boolean;
  isActionOffered: boolean;
}

export type ClaudeSubscriptionState = 'connected' | 'signed-out' | 'not-connected';

export interface ClaudeSubscriptionSetup {
  state: ClaudeSubscriptionState;
  isConnecting: boolean;
  connectProblem: TranslatableText | null;
  plan: string | null;
  isSignedInWithoutPlan: boolean;
  planOverridingVariable: string | null;
  canDisconnect: boolean;
  steps: ClaudeSubscriptionStep[];
}

export interface OllamaModel {
  name: string;
  sizeBytes: number;
  parameterSize: string | null;
  quantization: string | null;
  modifiedAt: string;
}

export interface OllamaStatus {
  isInstalled: boolean;
  isRunning: boolean;
  models: OllamaModel[];
  pullingModels: string[];
}

export type PullResult = 'downloaded' | 'cancelled';

export interface PullProgress {
  name: string;
  status: string;
  completed: number | null;
  total: number | null;
}

export interface McpServerSummary {
  name: string;
  origin: 'OpenCode' | 'Claude Code';
  type: 'local' | 'remote';
  target: string;
  editTarget: string | null;
  isEditable: boolean;
  sourcePath: string | null;
  isEnabled: boolean;
  canAuthenticate: boolean;
}

export interface McpServerDraft {
  name: string;
  target: string;
}

export interface McpServerDraftProblem {
  field: keyof McpServerDraft;
  message: TranslatableText;
}

export interface RecommendedConnectorSummary {
  id: string;
  name: MessageKey;
  description: MessageKey;
  isAdded: boolean;
}

export interface SessionSummary {
  id: string;
  title: string;
  directory: string;
  updatedAt: string;
  projectTitle: string | null;
}

export interface AccountsSummary {
  claudeCode: {
    isInstalled: boolean;
    isLoggedIn: boolean;
    authMethod?: string | null;
    email?: string | null;
    organization?: string | null;
    plan?: string | null;
  };
  github: { isInstalled: boolean; isLoggedIn: boolean; login?: string };
  googleCloud: { isInstalled: boolean; accounts: Array<{ email: string; isActive: boolean }> };
  trello: { isConnected: boolean; name?: string; error?: string };
  confluence: { isConfigured: boolean; site: string | null; email: string | null };
  figma: { isConnected: boolean; name?: string; error?: string };
}
