import { UserFacingError } from '#shared/errors.ts';

const API_KEY_ENVIRONMENT_VARIABLES: Record<string, string> = {
  openrouter: 'OPENROUTER_API_KEY',
  google: 'GOOGLE_GENERATIVE_AI_API_KEY',
  mistral: 'MISTRAL_API_KEY',
  xai: 'XAI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
};
const CONFIG_API_KEY_PROVIDER_IDS = ['anthropic'];
const API_KEY = /^\S{16,512}$/;

export function buildProviderEnvironment({
  vertex,
  apiKeys,
  claudeExecutable,
}: {
  vertex: { projectId: string; location: string };
  apiKeys: Record<string, string>;
  claudeExecutable: string | null;
}): Record<string, string> {
  const keyVariables = Object.entries(apiKeys).flatMap(([providerId, key]) => {
    const variableName = API_KEY_ENVIRONMENT_VARIABLES[providerId];
    return variableName ? [[variableName, key]] : [];
  });
  return {
    ...(vertex.projectId && { GOOGLE_VERTEX_PROJECT: vertex.projectId, GOOGLE_VERTEX_LOCATION: vertex.location }),
    ...Object.fromEntries(keyVariables),
    ...(claudeExecutable && { OPENCODE_CLAUDE_PATH: claudeExecutable }),
  };
}

export function buildProviderKeyConfig(apiKeys: Record<string, string>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(apiKeys)
      .filter(([providerId]) => CONFIG_API_KEY_PROVIDER_IDS.includes(providerId))
      .map(([providerId, key]) => [providerId, { settings: { apiKey: key } }]),
  );
}

export function assertApiKeyProvider(providerId: string): void {
  if (!(providerId in API_KEY_ENVIRONMENT_VARIABLES) && !CONFIG_API_KEY_PROVIDER_IDS.includes(providerId))
    throw new Error(`devaim does not store keys for ${providerId}.`);
}

export function buildApiKey(clipboardText: string): string {
  const key = clipboardText.trim();
  if (!API_KEY.test(key)) throw new UserFacingError('The clipboard does not hold an API key. Copy the key, then try again.');
  return key;
}
