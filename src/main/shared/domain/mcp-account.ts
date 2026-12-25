// OpenCode keeps the sign-in of an MCP server next to the ones of the model providers, under such an id and a hash.
const MCP_ACCOUNT_PREFIX = 'mcp_';

export function isMcpAccountId(accountId: string): boolean {
  return accountId.startsWith(MCP_ACCOUNT_PREFIX);
}
