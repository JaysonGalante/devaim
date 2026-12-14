import type { ConnectorSummary, McpServerSummary } from '#shared/contract';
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

const CLI_CONNECTORS = [
  { command: 'gh', name: 'GitHub CLI', description: 'Issues, pull requests and code search' },
  { command: 'mongosh', name: 'MongoDB shell', description: 'Queries on MongoDB databases' },
  { command: 'snow', name: 'Snowflake CLI', description: 'Queries on Snowflake' },
  { command: 'az', name: 'Azure CLI', description: 'CI builds and their logs' },
  { command: 'curl', name: 'HTTP requests (curl)', description: 'Datadog API, image downloads and other web calls' },
];

export const CLI_CONNECTOR_TEXTS = [
  ...CLI_CONNECTORS.map((connector) => connector.description),
  'MCP server',
  'OpenCode config',
  'Claude Code config',
  'Command line',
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
        origin: 'OpenCode config',
        description: 'MCP server',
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
          origin: 'Claude Code config',
          description: 'MCP server',
          mcpName: name,
          mcpConfig: convertClaudeMcpServer(server),
          enabled: isEnabled(id),
        } as const;
      }),
    ...CLI_CONNECTORS.filter(({ command }) => isCommandInstalled(command)).map((connector) => {
      const id = `cli:${connector.command}`;
      return { ...connector, id, kind: 'cli', origin: 'Command line', enabled: isEnabled(id) } as const;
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
