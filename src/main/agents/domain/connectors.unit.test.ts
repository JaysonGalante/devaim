import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { buildConnectors, buildMcpServerSummaries, convertClaudeMcpServer, type ClaudeMcpServer } from './connectors.ts';
import type { McpConfig } from './opencode-config.ts';

describe('buildConnectors', () => {
  it('merges OpenCode and Claude Code servers, OpenCode first, and keeps only installed CLIs', () => {
    const opencodeServers: Record<string, McpConfig> = { datadog: { type: 'remote', url: 'https://mcp.datadoghq.com' } };
    const claudeServers: Record<string, ClaudeMcpServer> = {
      trello: { command: 'npx', args: ['-y', 'trello-mcp'] },
      datadog: { type: 'http', url: 'https://other' },
    };

    const connectors = buildConnectors({
      opencodeServers,
      claudeServers,
      isCommandInstalled: (command) => command === 'gh',
      disabledIds: ['mcp:claude:trello'],
    });

    assert.deepEqual(
      connectors.map(({ id, enabled }) => ({ id, enabled })),
      [
        { id: 'mcp:opencode:datadog', enabled: true },
        { id: 'mcp:claude:trello', enabled: false },
        { id: 'cli:gh', enabled: true },
      ],
    );
  });
});

describe('convertClaudeMcpServer', () => {
  itParam<{ label: string; server: ClaudeMcpServer; expected: McpConfig }>(
    'converts a ${value.label} Claude server',
    [
      { label: 'remote', server: { type: 'sse', url: 'https://x' }, expected: { type: 'remote', url: 'https://x' } },
      {
        label: 'local',
        server: { command: 'npx', args: ['-y', 'trello-mcp'], env: { TOKEN: 't' } },
        expected: { type: 'local', command: ['npx', '-y', 'trello-mcp'], environment: { TOKEN: 't' } },
      },
    ],
    ({ server, expected }) => {
      const config = convertClaudeMcpServer(server);

      assert.deepEqual(config, expected);
    },
  );
});

describe('buildMcpServerSummaries', () => {
  it('describes a command without its secrets', () => {
    const claudeServers = { trello: { command: 'npx', args: ['-y', 'trello-mcp', '--token', 'abc'] } };

    const [server] = buildMcpServerSummaries({}, claudeServers);

    assert.equal(server?.target, 'npx trello-mcp');
  });

  itParam(
    'shows an OpenCode server ${value.label} as ${value.expected}',
    [
      { label: 'turned off in the OpenCode config', disabled: true, expected: 'off' },
      { label: 'with no switch', disabled: undefined, expected: 'on' },
    ],
    ({ disabled, expected }) => {
      const opencodeServers: Record<string, McpConfig> = { sentry: { type: 'remote', url: 'https://mcp.sentry.dev/mcp', disabled } };

      const [server] = buildMcpServerSummaries(opencodeServers, {});

      assert.equal(server?.isEnabled ? 'on' : 'off', expected);
    },
  );

  itParam(
    '${value.label}',
    [
      { label: 'offers Log in for a remote server', name: 'sentry', expected: true },
      { label: 'offers no Log in for a name that OpenCode would read as an option', name: '-sentry', expected: false },
    ],
    ({ name, expected }) => {
      const opencodeServers: Record<string, McpConfig> = { [name]: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } };

      const [server] = buildMcpServerSummaries(opencodeServers, {});

      assert.equal(server?.canAuthenticate, expected);
    },
  );
});
