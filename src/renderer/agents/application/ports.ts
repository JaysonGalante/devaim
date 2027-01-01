import type { InjectionKey } from 'vue';
import type { DevaimApi } from '#shared/contract';

export const AGENT_METHODS = [
  'listModels',
  'listQuickPromptModels',
  'listModelProviders',
  'logOutOfProvider',
  'setProviderEnabled',
  'fetchVertexStatus',
  'fetchClaudeSubscription',
  'connectClaudeSubscription',
  'disconnectClaudeSubscription',
  'saveProviderKey',
  'saveProviderKeyFromClipboard',
  'fetchProviderSignInMethods',
  'connectProviderWithApiKey',
  'startProviderOAuthSignIn',
  'pollProviderOAuthSignIn',
  'completeProviderOAuthSignIn',
  'cancelProviderOAuthSignIn',
  'signInToOpenRouter',
  'fetchOllamaStatus',
  'pullOllamaModel',
  'cancelOllamaPull',
  'deleteOllamaModel',
  'listMcpServers',
  'addMcpServer',
  'updateMcpServer',
  'deleteMcpServer',
  'listRecommendedConnectors',
  'addRecommendedConnector',
  'listConnectors',
  'listReviews',
  'listSessionHistory',
  'deleteSession',
  'onOllamaPullProgress',
] as const;

export type AgentGateway = Pick<DevaimApi, (typeof AGENT_METHODS)[number]>;

export const AGENT_GATEWAY: InjectionKey<AgentGateway> = Symbol('AgentGateway');
