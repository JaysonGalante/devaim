import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { createOpencodeConfigTarget } from '#main/migration/infrastructure/opencode-config-target.ts';
import { UserFacingError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { addMcpServer } from './add-mcp-server.ts';

function setUpGlobalConfig(config: unknown) {
  const configDirectory = createTemporaryDirectory();
  fs.writeFileSync(path.join(configDirectory, 'opencode.json'), JSON.stringify(config));
  return {
    configDirectory,
    dependencies: { opencodeConfig: createOpencodeConfigTarget(configDirectory), system: { homedir: '/Users/demo' } },
    readConfig: () => JSON.parse(fs.readFileSync(path.join(configDirectory, 'opencode.json'), 'utf8')) as unknown,
  };
}

describe('addMcpServer', () => {
  it('adds the server to the global OpenCode config, in the shape that OpenCode 1 reads too', () => {
    const { dependencies, readConfig } = setUpGlobalConfig({ model: 'anthropic/claude-opus-5-5' });

    addMcpServer(dependencies, { name: 'everything', target: 'npx -y @modelcontextprotocol/server-everything' });

    assert.deepEqual(readConfig(), {
      model: 'anthropic/claude-opus-5-5',
      mcp: { everything: { type: 'local', command: ['npx', '-y', '@modelcontextprotocol/server-everything'] } },
    });
  });

  it('points to the name when the config already has it, and leaves the config as it was', () => {
    const config = { mcp: { servers: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } } };
    const { dependencies, readConfig } = setUpGlobalConfig(config);

    const problem = addMcpServer(dependencies, { name: 'sentry', target: 'https://sentry.acme.dev/mcp' });

    assert.deepEqual(
      { problem, config: readConfig() },
      {
        problem: { field: 'name', message: { key: 'The OpenCode config already has a server named {name}.', params: { name: 'sentry' } } },
        config,
      },
    );
  });

  it('points to the target when the draft cannot be read, and leaves the config as it was', () => {
    const { dependencies, readConfig } = setUpGlobalConfig({});

    const problem = addMcpServer(dependencies, { name: 'sentry', target: 'mcp.sentry.dev/mcp' });

    assert.deepEqual({ field: problem?.field, config: readConfig() }, { field: 'target', config: {} });
  });

  itParam(
    'names the file and the entry to add by hand when ${value.label}',
    [
      {
        label: 'the config has comments',
        breakConfig: (configPath: string) => fs.writeFileSync(configPath, '{\n  // mine\n}\n'),
        expectedKey: '{path} has comments, so devaim did not change it. Add this entry under "mcp" by hand: {entry}',
        expectedError: undefined,
      },
      {
        label: 'devaim cannot read the config',
        breakConfig: (configPath: string) => fs.chmodSync(configPath, 0o000),
        expectedKey: 'devaim could not edit {path} ({error}). Add this entry under "mcp" by hand: {entry}',
        expectedError: "EACCES: permission denied, open '{path}'",
      },
    ],
    ({ breakConfig, expectedKey, expectedError }) => {
      const { configDirectory, dependencies } = setUpGlobalConfig({});
      const configPath = path.join(configDirectory, 'opencode.json');
      breakConfig(configPath);

      const act = () => addMcpServer(dependencies, { name: 'sentry', target: 'https://mcp.sentry.dev/mcp' });

      assert.throws(act, (error: UserFacingError) => {
        assert.deepEqual(error.text, {
          key: expectedKey,
          params: {
            path: configPath,
            entry: '"sentry": {"type":"remote","url":"https://mcp.sentry.dev/mcp"}',
            ...(expectedError ? { error: expectedError.replace('{path}', configPath) } : {}),
          },
        });
        return true;
      });
    },
  );
});
