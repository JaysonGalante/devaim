import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseMcpServerEntries, parseMcpServers } from './opencode-mcp-servers.ts';

describe('parseMcpServers', () => {
  it('merges the servers of every config source, a later source replacing a whole server', () => {
    const entries: Parameters<typeof parseMcpServerEntries>[0] = [
      {
        type: 'document',
        path: '/Users/demo/.config/opencode/opencode.json',
        info: {
          mcp: {
            servers: {
              sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' },
              playwright: { type: 'local', command: ['npx', '@playwright/mcp'], disabled: true },
            },
          },
        },
      },
      { type: 'directory', path: '/Users/demo/.config/opencode' },
      {
        type: 'document',
        path: '/repo/opencode.json',
        info: { mcp: { servers: { sentry: { type: 'remote', url: 'https://sentry.acme.dev/mcp' } } } },
      },
    ];

    const servers = parseMcpServers(entries);

    assert.deepEqual(servers, {
      sentry: { type: 'remote', url: 'https://sentry.acme.dev/mcp' },
      playwright: { type: 'local', command: ['npx', '@playwright/mcp'], disabled: true },
    });
  });

  it('tracks the config file path that defined each effective server', () => {
    const entries: Parameters<typeof parseMcpServerEntries>[0] = [
      {
        type: 'document',
        path: '/Users/demo/.config/opencode/opencode.json',
        info: {
          mcp: {
            servers: {
              sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' },
              playwright: { type: 'local', command: ['npx', '@playwright/mcp'] },
            },
          },
        },
      },
      {
        type: 'document',
        path: '/repo/opencode.json',
        info: { mcp: { servers: { sentry: { type: 'remote', url: 'https://sentry.acme.dev/mcp' } } } },
      },
    ];

    const servers = parseMcpServerEntries(entries);

    assert.deepEqual(servers, {
      sentry: { config: { type: 'remote', url: 'https://sentry.acme.dev/mcp' }, sourcePath: '/repo/opencode.json' },
      playwright: {
        config: { type: 'local', command: ['npx', '@playwright/mcp'] },
        sourcePath: '/Users/demo/.config/opencode/opencode.json',
      },
    });
  });
});
