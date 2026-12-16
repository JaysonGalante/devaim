import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  mergeMissingMcpServers,
  mergeMissingShellRules,
  removeMcpServerFromConfig,
  updateMcpServerInConfig,
} from './global-opencode-config.ts';
import type { McpConfig } from './opencode-config.ts';

describe('mergeMissingMcpServers', () => {
  const TRELLO: McpConfig = { type: 'local', command: ['npx', '-y', 'trello-mcp'] };
  const SENTRY: McpConfig = { type: 'remote', url: 'https://mcp.sentry.dev/mcp' };

  it('adds the missing servers in the shape that OpenCode 1 and 2 both read', () => {
    const config = { model: 'm', mcp: { datadog: { type: 'remote', url: 'https://mcp.datadoghq.com' } } };

    const result = mergeMissingMcpServers(config, { trello: TRELLO, sentry: { ...SENTRY, disabled: true } });

    assert.deepEqual(result, {
      merged: {
        model: 'm',
        mcp: {
          datadog: { type: 'remote', url: 'https://mcp.datadoghq.com' },
          trello: TRELLO,
          sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp', enabled: false },
        },
      },
      addedCount: 2,
      skippedCount: 0,
    });
  });

  it('skips a server that the config already has, in either shape', () => {
    const config = { mcp: { trello: { type: 'local', command: ['trello'] }, servers: { sentry: { type: 'remote', url: 'https://x' } } } };

    const result = mergeMissingMcpServers(config, { trello: TRELLO, sentry: SENTRY });

    assert.deepEqual(result, { merged: config, addedCount: 0, skippedCount: 2 });
  });
});

describe('updateMcpServerInConfig', () => {
  it('updates a flat server in place, keeping environment variables, on/off state, extra keys, and order', () => {
    const config = {
      model: 'm',
      mcp: {
        first: { type: 'remote', url: 'https://first.example/mcp' },
        trello: {
          type: 'local',
          command: ['npx', '-y', 'trello-mcp'],
          environment: { TRELLO_TOKEN: 'secret' },
          enabled: false,
          timeout: 5000,
        },
        last: { type: 'remote', url: 'https://last.example/mcp' },
      },
      permission: { bash: { 'git status': 'allow' } },
    };

    const result = updateMcpServerInConfig(config, 'trello', {
      name: 'trello-work',
      config: { type: 'local', command: ['npx', '-y', 'trello-mcp@latest'] },
    });

    assert.equal(result.status, 'updated');
    assert.deepEqual(result.updated, {
      model: 'm',
      mcp: {
        first: { type: 'remote', url: 'https://first.example/mcp' },
        'trello-work': {
          type: 'local',
          command: ['npx', '-y', 'trello-mcp@latest'],
          environment: { TRELLO_TOKEN: 'secret' },
          enabled: false,
          timeout: 5000,
        },
        last: { type: 'remote', url: 'https://last.example/mcp' },
      },
      permission: { bash: { 'git status': 'allow' } },
    });
    assert.deepEqual(Object.keys(result.updated), ['model', 'mcp', 'permission']);
    assert.deepEqual(Object.keys(result.updated.mcp as Record<string, unknown>), ['first', 'trello-work', 'last']);
  });

  it('updates a nested mcp.servers entry, keeping headers, disabled state and extra keys while dropping replaced target fields', () => {
    const config = {
      mcp: {
        servers: {
          sentry: {
            type: 'remote',
            url: 'https://mcp.sentry.dev/mcp',
            headers: { Authorization: 'Bearer token' },
            disabled: true,
            oauth: false,
          },
          datadog: { type: 'remote', url: 'https://mcp.datadoghq.com' },
        },
      },
    };

    const result = updateMcpServerInConfig(config, 'sentry', {
      name: 'sentry',
      config: { type: 'local', command: ['npx', '-y', 'sentry-mcp'] },
    });

    assert.equal(result.status, 'updated');
    assert.deepEqual(result.updated, {
      mcp: {
        servers: {
          sentry: {
            type: 'local',
            headers: { Authorization: 'Bearer token' },
            disabled: true,
            oauth: false,
            command: ['npx', '-y', 'sentry-mcp'],
          },
          datadog: { type: 'remote', url: 'https://mcp.datadoghq.com' },
        },
      },
    });
    assert.deepEqual(Object.keys((result.updated.mcp as { servers: Record<string, unknown> }).servers), ['sentry', 'datadog']);
  });

  it('refuses renaming to a name already used by another connector in either shape', () => {
    const config = {
      mcp: {
        trello: { type: 'local', command: ['trello'] },
        servers: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } },
      },
    };

    const result = updateMcpServerInConfig(config, 'trello', {
      name: 'sentry',
      config: { type: 'local', command: ['trello'] },
    });

    assert.deepEqual(result, { status: 'name-taken' });
  });

  it('refuses renaming a flat connector to "servers" or another existing key under mcp', () => {
    const config = {
      mcp: {
        timeout: 5000,
        trello: { type: 'local', command: ['trello'] },
        servers: { datadog: { type: 'remote', url: 'https://mcp.datadoghq.com' } },
      },
    };

    assert.deepEqual(
      {
        toServers: updateMcpServerInConfig(config, 'trello', { name: 'servers', config: { type: 'local', command: ['trello'] } }),
        toOtherKey: updateMcpServerInConfig(config, 'trello', { name: 'timeout', config: { type: 'local', command: ['trello'] } }),
      },
      { toServers: { status: 'name-taken' }, toOtherKey: { status: 'name-taken' } },
    );
  });

  it('reports not-found when the connector is absent from the config', () => {
    const result = updateMcpServerInConfig({ mcp: {} }, 'missing', {
      name: 'missing',
      config: { type: 'remote', url: 'https://example.test/mcp' },
    });

    assert.deepEqual(result, { status: 'not-found' });
  });
});

describe('removeMcpServerFromConfig', () => {
  it('removes a connector while preserving other keys, other connectors and their order', () => {
    const config = {
      model: 'm',
      mcp: {
        first: { type: 'remote', url: 'https://first.example/mcp' },
        middle: { type: 'local', command: ['npx', 'middle'] },
        last: { type: 'remote', url: 'https://last.example/mcp' },
      },
      permission: { edit: 'allow' },
    };

    const result = removeMcpServerFromConfig(config, 'middle');

    assert.equal(result.status, 'removed');
    assert.deepEqual(result.updated, {
      model: 'm',
      mcp: {
        first: { type: 'remote', url: 'https://first.example/mcp' },
        last: { type: 'remote', url: 'https://last.example/mcp' },
      },
      permission: { edit: 'allow' },
    });
    assert.deepEqual(Object.keys(result.updated), ['model', 'mcp', 'permission']);
    assert.deepEqual(Object.keys(result.updated.mcp as Record<string, unknown>), ['first', 'last']);
  });

  it('removes empty mcp and mcp.servers wrappers when the last server is removed, keeping other top-level keys', () => {
    const config = {
      $schema: 'https://opencode.ai/config.json',
      mcp: { servers: { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } } },
    };

    const result = removeMcpServerFromConfig(config, 'sentry');

    assert.deepEqual(result, { status: 'removed', updated: { $schema: 'https://opencode.ai/config.json' } });
  });

  it('reports not-found when the connector is absent from the config', () => {
    assert.deepEqual(removeMcpServerFromConfig({ model: 'm' }, 'missing'), { status: 'not-found' });
  });
});

describe('mergeMissingShellRules', () => {
  it('adds the missing rules to permission.bash, skipping the commands that already have a rule in either shape', () => {
    const config = {
      permission: { bash: { 'git push *': 'ask' }, edit: 'allow' },
      permissions: [{ action: 'shell', resource: 'npm test', effect: 'allow' }],
    };

    const result = mergeMissingShellRules(config, { 'git push *': 'deny', 'npm test': 'deny', 'git status *': 'allow' });

    assert.deepEqual(result, {
      merged: { ...config, permission: { bash: { 'git push *': 'ask', 'git status *': 'allow' }, edit: 'allow' } },
      addedCount: 1,
      skippedCount: 2,
    });
  });
});
