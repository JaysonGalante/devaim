import type { ConnectorSummary, McpServerSummary } from '#shared/contract';
import type { MessageKey } from '#shared/i18n/text.ts';
import { formatCommandLine } from './command-line.ts';
import { MCP_SERVER_NAME_PATTERN } from './mcp-server-draft.ts';
import type { Connector, McpConfig } from './opencode-config.ts';
import type { OpencodeMcpServerEntry } from './opencode-mcp-servers.ts';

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
  opencodeServers: Record<string, OpencodeMcpServerEntry>,
  claudeServers: Record<string, ClaudeMcpServer>,
  {
    globalConfigPath = null,
    normalizePath = (filePath: string) => filePath,
  }: { globalConfigPath?: string | null; normalizePath?: (filePath: string) => string } = {},
): McpServerSummary[] {
  const normalizedGlobalPath = globalConfigPath ? normalizePath(globalConfigPath) : null;
  return [
    ...Object.entries(opencodeServers).map(([name, { config, sourcePath }]) => {
      const isEditable = normalizedGlobalPath !== null && sourcePath !== null && normalizePath(sourcePath) === normalizedGlobalPath;
      return {
        name,
        origin: 'OpenCode' as const,
        type: config.type,
        target: config.type === 'remote' ? config.url : describeCommand(config.command),
        editTarget: isEditable ? formatEditableMcpTarget(config) : null,
        isEditable,
        sourcePath,
        isEnabled: config.disabled !== true,
        canAuthenticate: config.type === 'remote' && new RegExp(`^${MCP_SERVER_NAME_PATTERN}$`).test(name),
      };
    }),
    ...Object.entries(claudeServers)
      .filter(([name]) => !(name in opencodeServers))
      .map(([name, server]) => {
        const config = convertClaudeMcpServer(server);
        return {
          name,
          origin: 'Claude Code' as const,
          type: config.type,
          target: config.type === 'remote' ? config.url : describeCommand(config.command),
          editTarget: null,
          isEditable: false,
          sourcePath: null,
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

export function formatEditableMcpTarget(config: McpConfig): string {
  return config.type === 'remote' ? config.url : formatCommandLine(config.command);
}

export function renameDisabledConnector(disabledIds: string[], currentName: string, nextName: string): string[] | null {
  if (currentName === nextName) return null;
  const currentId = `mcp:opencode:${currentName}`;
  if (!disabledIds.includes(currentId)) return null;
  const nextId = `mcp:opencode:${nextName}`;
  const updated: string[] = [];
  for (const id of disabledIds) {
    const mapped = id === currentId ? nextId : id;
    if (!updated.includes(mapped)) updated.push(mapped);
  }
  return updated;
}

export function removeDisabledConnector(disabledIds: string[], name: string): string[] | null {
  const targetId = `mcp:opencode:${name}`;
  if (!disabledIds.includes(targetId)) return null;
  return disabledIds.filter((id) => id !== targetId);
}

function describeCommand([command, ...args]: string[]): string {
  const firstArgument = args.find((argument) => !argument.startsWith('-'));
  return [command, firstArgument].filter(Boolean).join(' ');
}
