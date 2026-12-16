import { type McpConfig, buildOpencode1McpServer } from './opencode-config.ts';

export type ConfigMerge = { merged: Record<string, unknown>; addedCount: number; skippedCount: number };

export type McpServerUpdateResult =
  | { status: 'updated'; updated: Record<string, unknown>; entry: Record<string, unknown> }
  | { status: 'name-taken' }
  | { status: 'not-found' };

export type McpServerRemovalResult = { status: 'removed'; updated: Record<string, unknown> } | { status: 'not-found' };

export function mergeMissingMcpServers(config: Record<string, unknown>, additions: Record<string, McpConfig>): ConfigMerge {
  const mcp = readRecord(config.mcp);
  const existingNames = listReservedFlatMcpNames(mcp);
  const newServers = Object.entries(additions).filter(([name]) => !existingNames.has(name));
  const addedServers = Object.fromEntries(newServers.map(([name, server]) => [name, buildOpencode1McpServer(server)]));
  return {
    merged: newServers.length > 0 ? { ...config, mcp: { ...mcp, ...addedServers } } : config,
    addedCount: newServers.length,
    skippedCount: Object.keys(additions).length - newServers.length,
  };
}

export function updateMcpServerInConfig(
  config: Record<string, unknown>,
  currentName: string,
  replacement: { name: string; config: McpConfig },
): McpServerUpdateResult {
  const mcp = readRecord(config.mcp);
  const servers = readRecord(mcp.servers);
  const inServers = Object.prototype.hasOwnProperty.call(servers, currentName);
  const inFlat = isFlatMcpServer(mcp[currentName]);
  if (!inServers && !inFlat) return { status: 'not-found' };
  const takenNames = inServers ? listMcpServerNames(mcp) : listReservedFlatMcpNames(mcp);
  if (replacement.name !== currentName && takenNames.has(replacement.name)) return { status: 'name-taken' };

  const existing = readRecord(inServers ? servers[currentName] : mcp[currentName]);
  const entry = mergeEditedMcpServerEntry(existing, replacement.config);
  const nextMcp = inServers
    ? replaceNestedMcpServer(mcp, servers, currentName, replacement.name, entry, inFlat)
    : replaceKeyInOrder(mcp, currentName, replacement.name, entry);
  return { status: 'updated', updated: { ...config, mcp: nextMcp }, entry };
}

export function removeMcpServerFromConfig(config: Record<string, unknown>, name: string): McpServerRemovalResult {
  const mcp = readRecord(config.mcp);
  const servers = readRecord(mcp.servers);
  const inServers = Object.prototype.hasOwnProperty.call(servers, name);
  const inFlat = isFlatMcpServer(mcp[name]);
  if (!inServers && !inFlat) return { status: 'not-found' };

  const nextMcpEntries: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(mcp)) {
    if (key === name && inFlat) continue;
    if (key === 'servers' && inServers) {
      const remainingServers = Object.entries(servers).filter(([serverName]) => serverName !== name);
      if (remainingServers.length > 0) nextMcpEntries.push(['servers', Object.fromEntries(remainingServers)]);
      continue;
    }
    nextMcpEntries.push([key, value]);
  }
  const updated =
    nextMcpEntries.length === 0
      ? Object.fromEntries(Object.entries(config).filter(([key]) => key !== 'mcp'))
      : { ...config, mcp: Object.fromEntries(nextMcpEntries) };
  return { status: 'removed', updated };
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

function listMcpServerNames(mcp: Record<string, unknown>): Set<string> {
  return new Set([...Object.keys(readRecord(mcp.servers)), ...Object.keys(mcp).filter((name) => isFlatMcpServer(mcp[name]))]);
}

function listReservedFlatMcpNames(mcp: Record<string, unknown>): Set<string> {
  return new Set(['servers', ...Object.keys(mcp), ...Object.keys(readRecord(mcp.servers))]);
}

function isFlatMcpServer(value: unknown): boolean {
  return typeof readRecord(value).type === 'string';
}

function mergeEditedMcpServerEntry(existing: Record<string, unknown>, replacement: McpConfig): Record<string, unknown> {
  const base = Object.fromEntries(
    Object.entries(existing).filter(([key]) => (replacement.type === 'remote' ? key !== 'command' : key !== 'url')),
  );
  return replacement.type === 'remote'
    ? { ...base, type: 'remote', url: replacement.url }
    : { ...base, type: 'local', command: replacement.command };
}

function replaceNestedMcpServer(
  mcp: Record<string, unknown>,
  servers: Record<string, unknown>,
  currentName: string,
  nextName: string,
  entry: Record<string, unknown>,
  dropShadowedFlat: boolean,
): Record<string, unknown> {
  const nextServers = replaceKeyInOrder(servers, currentName, nextName, entry);
  const nextEntries: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(mcp)) {
    if (dropShadowedFlat && key === currentName) continue;
    nextEntries.push(key === 'servers' ? ['servers', nextServers] : [key, value]);
  }
  return Object.fromEntries(nextEntries);
}

function replaceKeyInOrder(
  record: Record<string, unknown>,
  currentKey: string,
  nextKey: string,
  nextValue: unknown,
): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).map(([key, value]) => (key === currentKey ? [nextKey, nextValue] : [key, value])));
}

function readRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}
