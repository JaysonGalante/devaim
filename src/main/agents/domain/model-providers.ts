import type { ModelProvider } from '../../../shared/contract/agents.ts';

const FEATURED_PROVIDERS: Array<Pick<ModelProvider, 'id' | 'label' | 'company' | 'loginHint'>> = [
  {
    id: 'anthropic',
    label: 'Claude',
    company: 'Anthropic',
    loginHint: 'Pick Anthropic, then sign in with your Claude account or paste an API key.',
  },
  { id: 'openai', label: 'ChatGPT', company: 'OpenAI', loginHint: 'Pick OpenAI, then sign in with ChatGPT or paste an API key.' },
  { id: 'google', label: 'Gemini', company: 'Google', loginHint: 'Pick Google, then paste a Gemini API key.' },
  {
    id: 'github-copilot',
    label: 'GitHub Copilot',
    company: 'GitHub',
    loginHint: 'Pick GitHub Copilot, then confirm the code in your browser.',
  },
  { id: 'openrouter', label: 'OpenRouter', company: 'OpenRouter', loginHint: 'Pick OpenRouter, then paste an API key.' },
  { id: 'mistral', label: 'Mistral', company: 'Mistral AI', loginHint: 'Pick Mistral, then paste an API key.' },
  { id: 'xai', label: 'Grok', company: 'xAI', loginHint: 'Pick xAI, then paste an API key.' },
  { id: 'deepseek', label: 'DeepSeek', company: 'DeepSeek', loginHint: 'Pick DeepSeek, then paste an API key.' },
];

export const FEATURED_PROVIDER_HINTS = [
  ...FEATURED_PROVIDERS.map((provider) => provider.loginHint),
  'Signed in',
  'API key',
  'Environment variable',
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
  catalog,
  environment,
}: {
  credentials: Record<string, ProviderCredential>;
  catalog: Record<string, ProviderCatalogEntry>;
  environment: NodeJS.ProcessEnv;
}): ModelProvider[] {
  const featuredIds = new Set(FEATURED_PROVIDERS.map((provider) => provider.id));
  const otherConnectedProviders = Object.keys(credentials)
    .filter((providerId) => !featuredIds.has(providerId))
    .map((providerId) => ({ id: providerId, label: catalog[providerId]?.name ?? providerId, company: '', loginHint: '' }));
  return [...FEATURED_PROVIDERS, ...otherConnectedProviders].map((provider) => ({
    ...provider,
    connection: describeConnection(credentials[provider.id], catalog[provider.id]?.env ?? [], environment),
    canLogOut: Boolean(credentials[provider.id]),
  }));
}

function describeConnection(
  credential: ProviderCredential | undefined,
  variables: string[],
  environment: NodeJS.ProcessEnv,
): ModelProvider['connection'] {
  if (credential?.type === 'oauth') return 'Signed in';
  if (credential) return 'API key';
  if (variables.some((name) => environment[name])) return 'Environment variable';
  return null;
}
