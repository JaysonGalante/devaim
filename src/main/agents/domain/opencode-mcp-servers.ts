import type { McpConfig } from './opencode-config.ts';

interface ConfigEntry {
  info?: { mcp?: { servers?: Record<string, McpConfig> } };
}

export function parseMcpServers(configOutput: string): Record<string, McpConfig> {
  const entries = JSON.parse(configOutput) as ConfigEntry[];
  return Object.assign({}, ...entries.map((entry) => entry.info?.mcp?.servers ?? {})) as Record<string, McpConfig>;
}
