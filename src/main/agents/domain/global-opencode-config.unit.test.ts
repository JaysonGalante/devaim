import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mergeMissingMcpServers, mergeMissingShellRules } from './global-opencode-config.ts';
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
