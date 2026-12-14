const CONFIG_MODEL_KEYS = ['model', 'small_model'];
const RENAMED_PROVIDER_IDS: Record<string, string> = {
  'google-vertex-anthropic': 'google-vertex',
  'azure-cognitive-services': 'azure',
};

export function convertLegacyModelId(modelId: string): string {
  const separatorIndex = modelId.indexOf('/');
  const providerId = modelId.slice(0, separatorIndex);
  const renamedProviderId = RENAMED_PROVIDER_IDS[providerId];
  return separatorIndex > 0 && renamedProviderId ? `${renamedProviderId}${modelId.slice(separatorIndex)}` : modelId;
}

export function buildConfigModelChanges(config: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    CONFIG_MODEL_KEYS.flatMap((key) => {
      const modelId = config[key];
      return typeof modelId === 'string' && convertLegacyModelId(modelId) !== modelId ? [[key, convertLegacyModelId(modelId)]] : [];
    }),
  );
}
