import type { PolicyStatement } from './opencode-config.ts';

const DENY_EVERY_MCP_SERVER: PolicyStatement = { action: 'mcp.use', resource: '*', effect: 'deny' };

// The config of the helper server: the one given, without any MCP server. The helper never runs a tool, and OpenCode
// would start the MCP servers of each folder that the helper reads.
export function buildHelperConfigContent(configContent: string): string {
  const { policies = [], ...config } = JSON.parse(configContent) as { policies?: PolicyStatement[] };
  return JSON.stringify({ ...config, policies: [...policies, DENY_EVERY_MCP_SERVER] });
}
