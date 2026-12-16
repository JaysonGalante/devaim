import type { McpConfig } from './opencode-config.ts';

interface ConfigEntry {
  path?: string;
  info?: { mcp?: { servers?: Record<string, McpConfig> } };
}

export interface OpencodeMcpServerEntry {
  config: McpConfig;
  sourcePath: string | null;
}

export function parseMcpServerEntries(configOutput: string): Record<string, OpencodeMcpServerEntry> {
  const entries = JSON.parse(configOutput) as ConfigEntry[];
  const servers: Record<string, OpencodeMcpServerEntry> = {};
  for (const entry of entries) {
    const sourcePath = typeof entry.path === 'string' && entry.path.length > 0 ? entry.path : null;
    for (const [name, config] of Object.entries(entry.info?.mcp?.servers ?? {})) {
      servers[name] = { config, sourcePath };
    }
  }
  return servers;
}

export function parseMcpServers(configOutput: string): Record<string, McpConfig> {
  return Object.fromEntries(Object.entries(parseMcpServerEntries(configOutput)).map(([name, { config }]) => [name, config]));
}
