import { isMcpAccountId } from '#main/shared/domain/mcp-account.ts';
import type { ModelProvider, ProviderConnection } from '#shared/contract';
import { type Text, rawText, text } from '#shared/i18n/text.ts';
import { CLAUDE_AGENT_PROVIDER_ID } from './claude-subscription.ts';
import { LOCAL_PROVIDER_ID } from './local-models.ts';

type FeaturedProvider = Omit<ModelProvider, 'connection' | 'canLogOut'>;

const FEATURED_PROVIDERS: FeaturedProvider[] = [
  {
    id: 'google-vertex',
    label: 'Vertex AI',
    company: 'Google Cloud',
    connectMethod: 'google-cloud',
    hint: 'domain.providers.googleVertex.hint',
    keyPageUrl: null,
  },
  {
    id: 'openai',
    label: 'ChatGPT',
    company: 'OpenAI',
    connectMethod: 'browser-sign-in',
    hint: 'domain.providers.openai.hint',
    keyPageUrl: null,
  },
  {
    id: 'github-copilot',
    label: 'GitHub Copilot',
    company: 'GitHub',
    connectMethod: 'browser-sign-in',
    hint: 'domain.providers.githubCopilot.hint',
    keyPageUrl: null,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    company: 'OpenRouter',
    connectMethod: 'openrouter-sign-in',
    hint: 'domain.providers.openrouter.hint',
    keyPageUrl: null,
  },
  {
    id: 'claude-agent',
    label: 'Claude Code (via OpenCode)',
    company: 'OpenCode',
    connectMethod: 'claude-code',
    hint: 'domain.providers.claudeAgent.hint',
    keyPageUrl: null,
  },
  {
    id: 'anthropic',
    label: 'Claude API',
    company: 'Anthropic',
    connectMethod: 'api-key',
    hint: 'domain.providers.anthropic.hint',
    keyPageUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'google',
    label: 'Gemini API',
    company: 'Google',
    connectMethod: 'api-key',
    hint: null,
    keyPageUrl: 'https://aistudio.google.com/app/apikey',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    company: 'Mistral AI',
    connectMethod: 'api-key',
    hint: null,
    keyPageUrl: 'https://console.mistral.ai/api-keys',
  },
  { id: 'xai', label: 'Grok', company: 'xAI', connectMethod: 'api-key', hint: null, keyPageUrl: 'https://console.x.ai' },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    company: 'DeepSeek',
    connectMethod: 'api-key',
    hint: null,
    keyPageUrl: 'https://platform.deepseek.com/api_keys',
  },
];

export type ProviderConnectionSource = { type: 'credential'; id: string; method: string } | { type: 'env'; name: string };

export interface ProviderAccount {
  id: string;
  name: string;
  connections: ProviderConnectionSource[];
}

// OpenCode lists every provider that it knows, and the MCP servers that it loaded. This keeps the providers with a
// sign-in, a key or an environment variable.
export function parseProviderAccounts(integrations: readonly ProviderAccount[]): ProviderAccount[] {
  return integrations.filter(({ id, connections }) => connections.length > 0 && !isMcpAccountId(id));
}

export function buildModelProviders({
  accounts,
  savedKeyProviderIds,
  isVertexConnected,
}: {
  accounts: ProviderAccount[];
  savedKeyProviderIds: string[];
  isVertexConnected: boolean;
}): ModelProvider[] {
  const featuredIds = new Set(FEATURED_PROVIDERS.map((provider) => provider.id));
  const otherConnectedProviders: FeaturedProvider[] = accounts
    .filter((account) => !featuredIds.has(account.id) && account.connections.some(({ type }) => type === 'credential'))
    .map((account) => ({
      id: account.id,
      label: account.name,
      company: '',
      connectMethod: 'browser-sign-in',
      hint: null,
      keyPageUrl: null,
    }));
  return [...FEATURED_PROVIDERS, ...otherConnectedProviders].map((provider) => {
    const connections = accounts.find((account) => account.id === provider.id)?.connections ?? [];
    const hasSavedKey = savedKeyProviderIds.includes(provider.id);
    return {
      ...provider,
      connection: describeConnection(provider, { connections, hasSavedKey, isVertexConnected }),
      canLogOut: provider.connectMethod !== 'google-cloud' && (hasSavedKey || listCredentialIds(accounts, provider.id).length > 0),
    };
  });
}

export function findProviderLabel(providerId: string): Text {
  if (providerId === CLAUDE_AGENT_PROVIDER_ID) return text('domain.providers.claudeAgent.label');
  if (providerId === LOCAL_PROVIDER_ID) return rawText('Ollama');
  return rawText(FEATURED_PROVIDERS.find((provider) => provider.id === providerId)?.label ?? providerId);
}

export function isFeaturedProvider(providerId: string): boolean {
  return FEATURED_PROVIDERS.some((provider) => provider.id === providerId);
}

export function listCredentialIds(accounts: ProviderAccount[], providerId: string): string[] {
  const connections = accounts.find((account) => account.id === providerId)?.connections ?? [];
  return connections.flatMap((connection) => (connection.type === 'credential' ? [connection.id] : []));
}

function describeConnection(
  { connectMethod }: FeaturedProvider,
  {
    connections,
    hasSavedKey,
    isVertexConnected,
  }: {
    connections: ProviderConnectionSource[];
    hasSavedKey: boolean;
    isVertexConnected: boolean;
  },
): ProviderConnection {
  if (connectMethod === 'google-cloud') return isVertexConnected ? 'domain.providers.connection.googleCloud' : null;
  const credentialMethods = connections.flatMap((connection) => (connection.type === 'credential' ? [connection.method] : []));
  if (credentialMethods.some((method) => method !== 'key')) return 'domain.providers.connection.signedIn';
  if (credentialMethods.length > 0 || hasSavedKey) return 'domain.providers.connection.apiKey';
  if (connections.some(({ type }) => type === 'env')) return 'domain.providers.connection.environmentVariable';
  return null;
}
