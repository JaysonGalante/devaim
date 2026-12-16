import type { MessageKey } from '#shared/i18n/text.ts';
import { findModelProviderId } from '#shared/turned-off-models.ts';

export type McpConfig =
  | { type: 'local'; command: string[]; environment?: Record<string, string>; disabled?: boolean }
  | { type: 'remote'; url: string; headers?: Record<string, string>; disabled?: boolean };

export type Connector =
  | {
      id: string;
      kind: 'mcp';
      name: string;
      origin: MessageKey;
      description: MessageKey;
      enabled: boolean;
      mcpName: string;
      mcpConfig: McpConfig;
    }
  | { id: string; kind: 'cli'; name: string; origin: MessageKey; description: MessageKey; enabled: boolean; command: string };

export type PolicyStatement = { action: string; resource: string; effect: 'allow' | 'deny' };

export interface ProviderSelection {
  providers: Record<string, unknown>;
  policies: PolicyStatement[];
}

const AGENT_NAMES = ['build', 'plan'];

export function buildOpencodeConfig({
  model = null,
  variant = null,
  connectors = [],
  instructionsPath = null,
  providerSelection = { providers: {}, policies: [] },
  pluginUrls = [],
}: {
  model?: string | null;
  variant?: string | null;
  connectors?: Connector[];
  instructionsPath?: string | null;
  providerSelection?: ProviderSelection;
  pluginUrls?: string[];
}): Record<string, unknown> {
  const policies = [...buildLockedModelPolicies(model), ...providerSelection.policies];
  return {
    ...(Object.keys(providerSelection.providers).length > 0 && { providers: providerSelection.providers }),
    ...(policies.length > 0 && { policies }),
    ...buildModelConfig(model, variant),
    ...buildMcpConfig(connectors),
    ...buildPermissionConfig(connectors),
    ...(instructionsPath && { instructions: [instructionsPath] }),
    ...(pluginUrls.length > 0 && { plugins: pluginUrls }),
  };
}

export function buildModelReference(model: string, variant: string | null): string {
  return variant && variant !== 'default' ? `${model}#${variant}` : model;
}

export function buildShellRule(resource: string, effect: 'allow' | 'deny') {
  return { action: 'shell', resource, effect } as const;
}

export function buildOpencode1McpServer({ disabled, ...server }: McpConfig): Record<string, unknown> {
  return disabled === undefined ? server : { ...server, enabled: !disabled };
}

function buildModelConfig(model: string | null, variant: string | null) {
  if (!model) return {};
  const reference = buildModelReference(model, variant);
  const agentConfig = { model: reference };
  return { model: reference, agents: Object.fromEntries(AGENT_NAMES.map((name) => [name, agentConfig])) };
}

function buildLockedModelPolicies(model: string | null): PolicyStatement[] {
  if (!model) return [];
  const providerId = findModelProviderId(model);
  if (!providerId || providerId === model) return [];
  return [
    { action: 'provider.use', resource: '*', effect: 'deny' },
    { action: 'provider.use', resource: providerId, effect: 'allow' },
  ];
}

function buildMcpConfig(connectors: Connector[]) {
  const servers = connectors.flatMap((connector) =>
    connector.kind === 'mcp' ? [[connector.mcpName, { ...connector.mcpConfig, disabled: !connector.enabled }] as const] : [],
  );
  return servers.length > 0 ? { mcp: { servers: Object.fromEntries(servers) } } : {};
}

function buildPermissionConfig(connectors: Connector[]) {
  const deniedCommands = connectors.flatMap((connector) => (connector.kind === 'cli' && !connector.enabled ? [connector.command] : []));
  if (deniedCommands.length === 0) return {};
  return { permissions: deniedCommands.map((command) => buildShellRule(`${command} *`, 'deny')) };
}
