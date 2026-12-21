import type { McpConfig } from './opencode-config.ts';

interface ConfigEntry {
  type?: string;
  path?: string;
  info?: { mcp?: { servers?: Record<string, McpConfig> } };
}

export interface OpencodeMcpServerEntry {
  config: McpConfig;
  sourcePath: string | null;
}

export function parseMcpServerEntries(entries: readonly ConfigEntry[]): Record<string, OpencodeMcpServerEntry> {
  const servers: Record<string, OpencodeMcpServerEntry> = {};
  for (const entry of entries) {
    const sourcePath = typeof entry.path === 'string' && entry.path.length > 0 ? entry.path : null;
    for (const [name, config] of Object.entries(entry.info?.mcp?.servers ?? {})) {
      servers[name] = { config, sourcePath };
    }
  }
  return servers;
}

export function parseMcpServers(entries: readonly ConfigEntry[]): Record<string, McpConfig> {
  return Object.fromEntries(Object.entries(parseMcpServerEntries(entries)).map(([name, { config }]) => [name, config]));
}
