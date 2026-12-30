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
const NO_EDIT = { action: 'edit', resource: '*', effect: 'deny' } as const;
const NO_SUBAGENT = { action: 'subagent', resource: '*', effect: 'deny' } as const;
// The plan agent changes no file but its own plans, and neither do its sub-agents. OpenCode says so of the agent alone. A rule on
// everything in the config of the user comes after that: the agent would then ask to edit, and the auto mode would allow it. These rules
// come last. The explore agent only reads, so the plan agent can ask it to search.
const READ_ONLY_PERMISSIONS = {
  plan: [
    NO_EDIT,
    { action: 'edit', resource: '~/.opencode/plan/*', effect: 'allow' },
    NO_SUBAGENT,
    { action: 'subagent', resource: 'explore', effect: 'allow' },
  ],
  explore: [NO_EDIT, NO_SUBAGENT],
} as const;

export function buildOpencodeConfig({
  model = null,
  variant = null,
  connectors = [],
  instructionPaths = [],
  providerSelection = { providers: {}, policies: [] },
  pluginUrls = [],
  isForConversation = false,
}: {
  model?: string | null;
  variant?: string | null;
  connectors?: Connector[];
  // The files that the agent reads before it starts.
  instructionPaths?: string[];
  providerSelection?: ProviderSelection;
  pluginUrls?: string[];
  // Whether the user can talk with any agent of the config, and not only with the default one.
  isForConversation?: boolean;
}): Record<string, unknown> {
  const policies = [...buildLockedModelPolicies(model), ...providerSelection.policies];
  return {
    ...(Object.keys(providerSelection.providers).length > 0 && { providers: providerSelection.providers }),
    ...(policies.length > 0 && { policies }),
    ...(model && { model: buildModelReference(model, variant) }),
    ...buildAgentsConfig(model, variant, isForConversation),
    ...buildMcpConfig(connectors),
    ...buildPermissionConfig(connectors),
    ...(instructionPaths.length > 0 && { instructions: instructionPaths }),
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

function buildAgentsConfig(model: string | null, variant: string | null, isForConversation: boolean) {
  const modelConfig = model ? { model: buildModelReference(model, variant) } : {};
  const agents: Record<string, object> = model ? Object.fromEntries(AGENT_NAMES.map((name) => [name, modelConfig])) : {};
  if (isForConversation) {
    for (const [name, permissions] of Object.entries(READ_ONLY_PERMISSIONS)) agents[name] = { ...agents[name], permissions };
  }
  return Object.keys(agents).length > 0 ? { agents } : {};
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
