import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { OpenCode } from '@opencode/client';
import { buildHelperConfigContent } from '#main/agents/domain/helper-config.ts';
import { parseMcpServers } from '#main/agents/domain/opencode-mcp-servers.ts';
import { itParam } from '#test-support/it-param.ts';
import { BUNDLED_OPENCODE, startOpencodeServer } from '#test-support/opencode-api-spec.ts';
import { writeMcpPlugin } from '#test-support/opencode-home.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { waitForPlugins } from './opencode-server.ts';

const START_POLL_MS = 20;
const CONFIGURED_SERVERS = ['global-server', 'project-server'];
const ALLOW_MCP = { action: 'mcp.use', resource: '*', effect: 'allow' };

describe('the config of the helper server', () => {
  itParam(
    'keeps the bundled OpenCode from starting any MCP server, global or of a project, which it still lists, with ${value.title}',
    [
      { title: 'a plain config of the user', userConfig: {}, pluginServers: [] },
      { title: 'a policy of the user that allows them', userConfig: { policies: [ALLOW_MCP] }, pluginServers: [] },
      {
        title: 'a policy and plugins of the user that allow them',
        userConfig: { policies: [ALLOW_MCP], plugins: ['*', 'opencode.config.mcp'] },
        pluginServers: [],
      },
      { title: 'a plugin of the user that adds one', userConfig: {}, pluginServers: ['plugin-server'] },
    ],
    async ({ userConfig, pluginServers }) => {
      const withHelperConfig = await readProjectConfig({
        userConfig,
        pluginServers,
        env: { OPENCODE_CONFIG_CONTENT: buildHelperConfigContent('{}') },
      });
      const withoutConfig = await readProjectConfig({ userConfig, pluginServers, env: {} });
      const everyServer = [...CONFIGURED_SERVERS, ...pluginServers].sort();

      while (withoutConfig.listStarted().length < everyServer.length) await setTimeout(START_POLL_MS);

      assert.deepEqual(
        {
          helper: { listed: withHelperConfig.listed, started: withHelperConfig.listStarted() },
          other: { listed: withoutConfig.listed, started: withoutConfig.listStarted() },
        },
        { helper: { listed: CONFIGURED_SERVERS, started: [] }, other: { listed: CONFIGURED_SERVERS, started: everyServer } },
      );
    },
    { timeout: 30_000 },
  );
});

// Reads the config of a project on the bundled OpenCode, with the same config of the user in the home and in the project.
// Each MCP server writes a file named after it when it starts.
async function readProjectConfig({
  userConfig,
  pluginServers,
  env,
}: {
  userConfig: object;
  pluginServers: string[];
  env: Record<string, string>;
}): Promise<{ listed: string[]; listStarted(): string[] }> {
  const configHome = createTemporaryDirectory();
  const project = createTemporaryDirectory();
  const startedDirectory = createTemporaryDirectory();
  const buildServer = (name: string) => ({
    type: 'local',
    command: ['/bin/sh', '-c', `: > '${path.join(startedDirectory, name)}'`],
  });
  const globalDirectory = path.join(configHome, 'opencode');
  writeConfig(globalDirectory, { ...userConfig, mcp: { servers: { 'global-server': buildServer('global-server') } } });
  writeConfig(project, { ...userConfig, mcp: { servers: { 'project-server': buildServer('project-server') } } });
  for (const name of pluginServers) writeMcpPlugin(globalDirectory, name, buildServer(name));
  const server = await startOpencodeServer(BUNDLED_OPENCODE, { env: { XDG_CONFIG_HOME: configHome, ...env } });
  after(() => server.stop());
  const client = OpenCode.make({ baseUrl: server.url, headers: { authorization: server.authorization } });

  const entries = await client.config.get({ location: { directory: project } });
  await waitForPlugins(client);
  return {
    listed: Object.keys(parseMcpServers(entries)).sort(),
    listStarted: () => fs.readdirSync(startedDirectory).sort(),
  };
}

function writeConfig(directory: string, config: object): void {
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'opencode.json'), JSON.stringify(config));
}
