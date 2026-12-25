import type { PolicyStatement } from './opencode-config.ts';

// The plugin of OpenCode that starts the MCP servers of its config files. The minus sign turns it off.
const MCP_PLUGIN_OFF = '-opencode.config.mcp';
const DENY_EVERY_MCP_SERVER: PolicyStatement = { action: 'mcp.use', resource: '*', effect: 'deny' };

// The config of the helper server: the one given, without any MCP server. The helper never runs a tool, and OpenCode
// would start the MCP servers of each folder that the helper reads. A policy of the user that allows a server wins
// over the one given here, which only stops the servers that a plugin of the user adds.
export function buildHelperConfigContent(configContent: string): string {
  const { policies = [], ...config } = JSON.parse(configContent) as { policies?: PolicyStatement[] };
  return JSON.stringify({ ...config, policies: [...policies, DENY_EVERY_MCP_SERVER], plugins: [MCP_PLUGIN_OFF] });
}
