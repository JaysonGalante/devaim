import fs from 'node:fs';
import path from 'node:path';
import { after } from 'node:test';
import { OpenCode } from '@opencode/client';
import type { OpencodeGateway } from '#main/agents/application/ports.ts';
import { FAKE_OPENCODE } from './fake-binaries.ts';
import { BUNDLED_OPENCODE, buildHomeVariables, startOpencodeServer } from './opencode-api-spec.ts';
import { createTemporaryDirectory } from './temporary.ts';
import { createTestOpencode } from './test-opencode.ts';

// The two programs that a test of a behaviour of OpenCode runs on, so that the fake one stays true to the bundled one.
export const OPENCODE_PROGRAMS = [
  { name: 'the fake OpenCode', binaryPath: FAKE_OPENCODE },
  { name: 'the bundled OpenCode', binaryPath: BUNDLED_OPENCODE },
];

export interface OpencodeHome {
  opencode: OpencodeGateway;
  configDirectory: string;
  // Another server on the same sessions, as the agent of a project has.
  startAgentServer(): Promise<ReturnType<typeof OpenCode.make>>;
}

// OpenCode as devaim uses it, in a home of its own.
export function createOpencodeHome(binaryPath: string, env: Record<string, string> = {}): OpencodeHome {
  const homedir = createTemporaryDirectory();
  const variables = { ...buildHomeVariables(homedir), ...env };
  return {
    opencode: createTestOpencode({ binaryPath, homedir, environment: () => variables }),
    configDirectory: path.join(homedir, '.config', 'opencode'),
    async startAgentServer() {
      const server = await startOpencodeServer(binaryPath, { env: variables });
      after(() => server.stop());
      return OpenCode.make({ baseUrl: server.url, headers: { authorization: server.authorization } });
    },
  };
}

// Writes the opencode.json of a folder, with one remote MCP server for each name.
export function writeMcpConfig(directory: string, serverNames: string[]): void {
  const servers = Object.fromEntries(serverNames.map((name) => [name, { type: 'remote', url: `https://${name}.example.test/mcp` }]));
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'opencode.json'), JSON.stringify({ mcp: { servers } }));
}

// Writes a plugin of the user that adds an MCP server, which no config names, in the global config folder of OpenCode.
export function writeMcpPlugin(configDirectory: string, name: string, server: object): void {
  const setup = `async (ctx) => { await ctx.mcp.transform((servers) => servers.set('${name}', ${JSON.stringify(server)})); }`;
  fs.mkdirSync(path.join(configDirectory, 'plugins'), { recursive: true });
  fs.writeFileSync(path.join(configDirectory, 'plugins', `${name}.js`), `export default { id: '${name}', setup: ${setup} };`);
}
