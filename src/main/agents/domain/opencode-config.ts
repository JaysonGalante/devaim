export type McpConfig =
  | { type: 'local'; command: string[]; environment?: Record<string, string>; enabled?: boolean }
  | { type: 'remote'; url: string; headers?: Record<string, string>; enabled?: boolean };

export type Connector =
  | { id: string; kind: 'mcp'; name: string; origin: string; description: string; enabled: boolean; mcpName: string; mcpConfig: McpConfig }
  | { id: string; kind: 'cli'; name: string; origin: string; description: string; enabled: boolean; command: string };

export type ProviderConfig = { provider?: Record<string, unknown> };

const AGENT_NAMES = ['build', 'plan'];

export function buildOpencodeConfig({
  model = null,
  variant = null,
  connectors = [],
  instructionsPath = null,
  providerConfig = {},
  pluginUrls = [],
}: {
  model?: string | null;
  variant?: string | null;
  connectors?: Connector[];
  instructionsPath?: string | null;
  providerConfig?: ProviderConfig;
  pluginUrls?: string[];
}): Record<string, unknown> {
  return {
    ...providerConfig,
    ...buildModelConfig(model, variant),
    ...buildMcpConfig(connectors),
    ...buildPermissionConfig(connectors),
    ...(instructionsPath && { instructions: [instructionsPath] }),
    ...(pluginUrls.length > 0 && { plugin: pluginUrls }),
  };
}

function buildModelConfig(model: string | null, variant: string | null) {
  if (!model) return {};
  const agentConfig = { model, ...(variant && { variant }) };
  return { model, agent: Object.fromEntries(AGENT_NAMES.map((name) => [name, agentConfig])) };
}

function buildMcpConfig(connectors: Connector[]) {
  const mcpEntries = connectors.flatMap((connector) =>
    connector.kind === 'mcp' ? [[connector.mcpName, { ...connector.mcpConfig, enabled: connector.enabled }] as const] : [],
  );
  return mcpEntries.length > 0 ? { mcp: Object.fromEntries(mcpEntries) } : {};
}

function buildPermissionConfig(connectors: Connector[]) {
  const deniedPatterns = connectors.flatMap((connector) =>
    connector.kind === 'cli' && !connector.enabled ? [connector.command, `${connector.command} *`] : [],
  );
  if (deniedPatterns.length === 0) return {};
  return { permission: { bash: Object.fromEntries(deniedPatterns.map((pattern) => [pattern, 'deny'])) } };
}
