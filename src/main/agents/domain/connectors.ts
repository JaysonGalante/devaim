import type { ConnectorSummary, McpServerSummary } from '#shared/contract';
import type { MessageKey } from '#shared/i18n/translate.ts';
import { MCP_SERVER_NAME_PATTERN } from './mcp-server-draft.ts';
import type { Connector, McpConfig } from './opencode-config.ts';

export interface ClaudeMcpServer {
  type?: 'stdio' | 'http' | 'sse';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  headers?: Record<string, string>;
}

const CLI_CONNECTORS: Array<{ command: string; name: string; description: MessageKey }> = [
  { command: 'gh', name: 'GitHub CLI', description: 'domain.connectors.gh.description' },
  { command: 'mongosh', name: 'MongoDB shell', description: 'domain.connectors.mongosh.description' },
  { command: 'snow', name: 'Snowflake CLI', description: 'domain.connectors.snow.description' },
  { command: 'az', name: 'Azure CLI', description: 'domain.connectors.az.description' },
  { command: 'curl', name: 'HTTP requests (curl)', description: 'domain.connectors.curl.description' },
];

export function buildConnectors({
  opencodeServers,
  claudeServers,
  isCommandInstalled,
  disabledIds,
}: {
  opencodeServers: Record<string, McpConfig>;
  claudeServers: Record<string, ClaudeMcpServer>;
  isCommandInstalled: (command: string) => boolean;
  disabledIds: string[];
}): Connector[] {
  const isEnabled = (id: string) => !disabledIds.includes(id);
  return [
    ...Object.entries(opencodeServers).map(([name, mcpConfig]) => {
      const id = `mcp:opencode:${name}`;
      return {
        id,
        kind: 'mcp',
        name,
        origin: 'domain.connectors.fromOpencodeConfig',
        description: 'domain.connectors.mcpServer',
        mcpName: name,
        mcpConfig,
        enabled: isEnabled(id),
      } as const;
    }),
    ...Object.entries(claudeServers)
      .filter(([name]) => !(name in opencodeServers))
      .map(([name, server]) => {
        const id = `mcp:claude:${name}`;
        return {
          id,
          kind: 'mcp',
          name,
          origin: 'domain.connectors.fromClaudeCodeConfig',
          description: 'domain.connectors.mcpServer',
          mcpName: name,
          mcpConfig: convertClaudeMcpServer(server),
          enabled: isEnabled(id),
        } as const;
      }),
    ...CLI_CONNECTORS.filter(({ command }) => isCommandInstalled(command)).map((connector) => {
      const id = `cli:${connector.command}`;
      return { ...connector, id, kind: 'cli', origin: 'domain.connectors.fromCommandLine', enabled: isEnabled(id) } as const;
    }),
  ];
}

export function buildConnectorSummary({ id, kind, name, origin, description, enabled }: Connector): ConnectorSummary {
  return { id, kind, name, origin, description, enabled };
}

export function buildMcpServerSummaries(
  opencodeServers: Record<string, McpConfig>,
  claudeServers: Record<string, ClaudeMcpServer>,
): McpServerSummary[] {
  return [
    ...Object.entries(opencodeServers).map(([name, config]) => ({
      name,
      origin: 'OpenCode' as const,
      type: config.type,
      target: config.type === 'remote' ? config.url : describeCommand(config.command),
      isEnabled: config.disabled !== true,
      canAuthenticate: config.type === 'remote' && new RegExp(`^${MCP_SERVER_NAME_PATTERN}$`).test(name),
    })),
    ...Object.entries(claudeServers)
      .filter(([name]) => !(name in opencodeServers))
      .map(([name, server]) => {
        const config = convertClaudeMcpServer(server);
        return {
          name,
          origin: 'Claude Code' as const,
          type: config.type,
          target: config.type === 'remote' ? config.url : describeCommand(config.command),
          isEnabled: true,
          canAuthenticate: false,
        };
      }),
  ];
}

export function convertClaudeMcpServer(server: ClaudeMcpServer): McpConfig {
  if (server.type === 'http' || server.type === 'sse') {
    return { type: 'remote', url: server.url ?? '', ...(server.headers && { headers: server.headers }) };
  }
  return { type: 'local', command: [server.command ?? '', ...(server.args ?? [])], ...(server.env && { environment: server.env }) };
}

function describeCommand([command, ...args]: string[]): string {
  const firstArgument = args.find((argument) => !argument.startsWith('-'));
  return [command, firstArgument].filter(Boolean).join(' ');
}
