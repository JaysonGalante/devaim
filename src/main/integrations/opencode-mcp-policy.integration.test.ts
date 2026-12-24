import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { type TestContext, describe, it } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { OpenCode } from '@opencode/client';
import { buildHelperConfigContent } from '#main/agents/domain/helper-config.ts';
import { parseMcpServers } from '#main/agents/domain/opencode-mcp-servers.ts';
import { BUNDLED_OPENCODE, startOpencodeServer } from '#test-support/opencode-api-spec.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { waitForPlugins } from './opencode-server.ts';

const START_POLL_MS = 20;

describe('the config of the helper server', () => {
  it(
    'keeps the bundled OpenCode from starting any MCP server, global or of a project, which it still lists',
    { timeout: 30_000 },
    async (t) => {
      const withHelperConfig = await readProjectConfig(t, { OPENCODE_CONFIG_CONTENT: buildHelperConfigContent('{}') });
      const withoutConfig = await readProjectConfig(t, {});

      while (withoutConfig.listStarted().length < 2) await setTimeout(START_POLL_MS);

      assert.deepEqual(
        {
          helper: { listed: withHelperConfig.listed, started: withHelperConfig.listStarted() },
          other: { listed: withoutConfig.listed, started: withoutConfig.listStarted() },
        },
        {
          helper: { listed: ['global-server', 'project-server'], started: [] },
          other: { listed: ['global-server', 'project-server'], started: ['global-server', 'project-server'] },
        },
      );
    },
  );
});

// Reads the config of a project on the bundled OpenCode. Each MCP server of it writes a file named after it when it starts.
async function readProjectConfig(t: TestContext, env: Record<string, string>): Promise<{ listed: string[]; listStarted(): string[] }> {
  const configHome = createTemporaryDirectory();
  const project = createTemporaryDirectory();
  const startedDirectory = createTemporaryDirectory();
  writeMcpServer(path.join(configHome, 'opencode'), 'global-server', startedDirectory);
  writeMcpServer(project, 'project-server', startedDirectory);
  const server = await startOpencodeServer(BUNDLED_OPENCODE, { env: { XDG_CONFIG_HOME: configHome, ...env } });
  t.after(() => server.stop());
  const client = OpenCode.make({ baseUrl: server.url, headers: { authorization: server.authorization } });

  const entries = await client.config.get({ location: { directory: project } });
  await waitForPlugins(client);
  return {
    listed: Object.keys(parseMcpServers(entries)).sort(),
    listStarted: () => fs.readdirSync(startedDirectory).sort(),
  };
}

function writeMcpServer(directory: string, name: string, startedDirectory: string): void {
  const command = ['/bin/sh', '-c', `: > '${path.join(startedDirectory, name)}'`];
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'opencode.json'), JSON.stringify({ mcp: { servers: { [name]: { type: 'local', command } } } }));
}
