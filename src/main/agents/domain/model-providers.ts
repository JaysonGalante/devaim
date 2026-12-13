import type { ModelProvider, ProviderConnection } from '../../../shared/contract/agents.ts';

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
    hint: 'Pick OpenAI, then ChatGPT Pro/Plus. Your browser opens to sign in.',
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
    id: 'anthropic',
    label: 'Claude API',
    company: 'Anthropic',
    connectMethod: 'api-key',
    hint: 'Anthropic does not allow Claude Pro or Max sign-in in other tools. Use Vertex AI, or an API key.',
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

export interface ProviderCredential {
  type?: string;
}

export interface ProviderCatalogEntry {
  name?: string;
  env?: string[];
}

export function buildModelProviders({
  credentials,
  savedKeyProviderIds,
  catalog,
  environment,
  isVertexConnected,
}: {
  credentials: Record<string, ProviderCredential>;
  savedKeyProviderIds: string[];
  catalog: Record<string, ProviderCatalogEntry>;
  environment: NodeJS.ProcessEnv;
  isVertexConnected: boolean;
}): ModelProvider[] {
  const featuredIds = new Set(FEATURED_PROVIDERS.map((provider) => provider.id));
  const otherConnectedProviders: FeaturedProvider[] = Object.keys(credentials)
    .filter((providerId) => !featuredIds.has(providerId))
    .map((providerId) => ({
      id: providerId,
      label: catalog[providerId]?.name ?? providerId,
      company: '',
      connectMethod: 'browser-sign-in',
      hint: '',
      keyPageUrl: null,
    }));
  return [...FEATURED_PROVIDERS, ...otherConnectedProviders].map((provider) => {
    const credential = credentials[provider.id];
    const hasSavedKey = savedKeyProviderIds.includes(provider.id);
    return {
      ...provider,
      connection: describeConnection(provider, {
        credential,
        hasSavedKey,
        variables: catalog[provider.id]?.env ?? [],
        environment,
        isVertexConnected,
      }),
      canLogOut: provider.connectMethod !== 'google-cloud' && Boolean(credential || hasSavedKey),
    };
  });
}

function describeConnection(
  { connectMethod }: FeaturedProvider,
  {
    credential,
    hasSavedKey,
    variables,
    environment,
    isVertexConnected,
  }: {
    credential: ProviderCredential | undefined;
    hasSavedKey: boolean;
    variables: string[];
    environment: NodeJS.ProcessEnv;
    isVertexConnected: boolean;
  },
): ProviderConnection {
  if (connectMethod === 'google-cloud') return isVertexConnected ? 'Google Cloud' : null;
  if (credential?.type === 'oauth') return 'Signed in';
  if (credential || hasSavedKey) return 'API key';
  if (variables.some((name) => environment[name])) return 'Environment variable';
  return null;
}
