import { type McpConfig, buildOpencode1McpServer } from './opencode-config.ts';

export type ConfigMerge = { merged: Record<string, unknown>; addedCount: number; skippedCount: number };

export function mergeMissingMcpServers(config: Record<string, unknown>, additions: Record<string, McpConfig>): ConfigMerge {
  const mcp = readRecord(config.mcp);
  const existingNames = new Set([
    ...Object.keys(readRecord(mcp.servers)),
    ...Object.keys(mcp).filter((name) => typeof readRecord(mcp[name]).type === 'string'),
  ]);
  const newServers = Object.entries(additions).filter(([name]) => !existingNames.has(name));
  const addedServers = Object.fromEntries(newServers.map(([name, server]) => [name, buildOpencode1McpServer(server)]));
  return {
    merged: newServers.length > 0 ? { ...config, mcp: { ...mcp, ...addedServers } } : config,
    addedCount: newServers.length,
    skippedCount: Object.keys(additions).length - newServers.length,
  };
}

export function mergeMissingShellRules(config: Record<string, unknown>, rules: Record<string, 'allow' | 'deny'>): ConfigMerge {
  const permission = readRecord(config.permission);
  const bashRules = readRecord(permission.bash);
  const permissions = Array.isArray(config.permissions) ? (config.permissions as unknown[]) : [];
  const existingResources = new Set([
    ...Object.keys(bashRules),
    ...permissions.flatMap((rule) => (readRecord(rule).action === 'shell' ? [String(readRecord(rule).resource)] : [])),
  ]);
  const newRules = Object.entries(rules).filter(([resource]) => !existingResources.has(resource));
  return {
    merged:
      newRules.length > 0 ? { ...config, permission: { ...permission, bash: { ...bashRules, ...Object.fromEntries(newRules) } } } : config,
    addedCount: newRules.length,
    skippedCount: Object.keys(rules).length - newRules.length,
  };
}

function readRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
