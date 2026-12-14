import type { ModelProvider, ProviderConnection } from '#shared/contract';
import { LOCAL_PROVIDER_ID } from './local-models.ts';

type FeaturedProvider = Omit<ModelProvider, 'connection' | 'canLogOut'>;

const FEATURED_PROVIDERS: FeaturedProvider[] = [
  {
    id: 'google-vertex',
    label: 'Vertex AI',
    company: 'Google Cloud',
    connectMethod: 'google-cloud',
    hint: 'Claude and Gemini through your company Google Cloud project. You sign in with your Google account: there is no key to copy.',
    keyPageUrl: null,
  },
  {
    id: 'openai',
    label: 'ChatGPT',
    company: 'OpenAI',
    connectMethod: 'browser-sign-in',
    hint: 'Pick OpenAI, then Sign in with ChatGPT. Your browser opens to sign in.',
    keyPageUrl: null,
  },
  {
    id: 'github-copilot',
    label: 'GitHub Copilot',
    company: 'GitHub',
    connectMethod: 'browser-sign-in',
    hint: 'Pick GitHub Copilot, then approve the code in your browser.',
    keyPageUrl: null,
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    company: 'OpenRouter',
    connectMethod: 'openrouter-sign-in',
    hint: 'One account for Claude, Gemini, GPT and more. Your browser opens to sign in.',
    keyPageUrl: null,
  },
  {
    id: 'claude-agent',
    label: 'Claude subscription',
    company: 'Anthropic',
    connectMethod: 'claude-code',
    hint: 'Claude Pro, Max or Ultra through your Claude Code login. The usage of the agents counts against your Claude plan.',
    keyPageUrl: null,
  },
  {
    id: 'anthropic',
    label: 'Claude API',
    company: 'Anthropic',
    connectMethod: 'api-key',
    hint: 'Pay as you go with an API key. For a Claude Pro, Max or Ultra plan, use Claude subscription instead.',
    keyPageUrl: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'google',
    label: 'Gemini API',
    company: 'Google',
    connectMethod: 'api-key',
    hint: '',
    keyPageUrl: 'https://aistudio.google.com/app/apikey',
  },
  {
    id: 'mistral',
    label: 'Mistral',
    company: 'Mistral AI',
    connectMethod: 'api-key',
    hint: '',
    keyPageUrl: 'https://console.mistral.ai/api-keys',
  },
  { id: 'xai', label: 'Grok', company: 'xAI', connectMethod: 'api-key', hint: '', keyPageUrl: 'https://console.x.ai' },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    company: 'DeepSeek',
    connectMethod: 'api-key',
    hint: '',
    keyPageUrl: 'https://platform.deepseek.com/api_keys',
  },
];

export const FEATURED_PROVIDER_TEXTS = [
  ...FEATURED_PROVIDERS.map((provider) => provider.hint).filter(Boolean),
  'Signed in',
  'API key',
  'Environment variable',
  'Google Cloud',
];

export type ProviderConnectionSource = { type: 'credential'; id: string; method: string } | { type: 'env'; name: string };

export interface ProviderAccount {
  id: string;
  name: string;
  connections: ProviderConnectionSource[];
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
      hint: '',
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

export function findProviderLabel(providerId: string): string {
  if (providerId === LOCAL_PROVIDER_ID) return 'Ollama';
  return FEATURED_PROVIDERS.find((provider) => provider.id === providerId)?.label ?? providerId;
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
  if (connectMethod === 'google-cloud') return isVertexConnected ? 'Google Cloud' : null;
  const credentialMethods = connections.flatMap((connection) => (connection.type === 'credential' ? [connection.method] : []));
  if (credentialMethods.some((method) => method !== 'key')) return 'Signed in';
  if (credentialMethods.length > 0 || hasSavedKey) return 'API key';
  if (connections.some(({ type }) => type === 'env')) return 'Environment variable';
  return null;
}
