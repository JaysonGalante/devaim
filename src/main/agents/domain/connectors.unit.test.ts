import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import {
  buildConnectors,
  buildMcpServerSummaries,
  convertClaudeMcpServer,
  formatEditableMcpTarget,
  removeDisabledConnector,
  renameDisabledConnector,
  type ClaudeMcpServer,
} from './connectors.ts';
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
  const GLOBAL_CONFIG = '/Users/demo/.config/opencode/opencode.json';

  it('describes a command without its secrets', () => {
    const claudeServers = { trello: { command: 'npx', args: ['-y', 'trello-mcp', '--token', 'abc'] } };

    const [server] = buildMcpServerSummaries({}, claudeServers, { globalConfigPath: GLOBAL_CONFIG });

    assert.deepEqual(
      { target: server?.target, isEditable: server?.isEditable, editTarget: server?.editTarget, sourcePath: server?.sourcePath },
      { target: 'npx trello-mcp', isEditable: false, editTarget: null, sourcePath: null },
    );
  });

  it('marks only servers from the global OpenCode config as editable, with their full editable target', () => {
    const opencodeServers = {
      everything: {
        config: { type: 'local' as const, command: ['npx', '-y', '@modelcontextprotocol/server-everything'] },
        sourcePath: GLOBAL_CONFIG,
      },
      repoServer: {
        config: { type: 'remote' as const, url: 'https://repo.example/mcp' },
        sourcePath: '/repo/opencode.json',
      },
    };

    const [globalServer, repoServer] = buildMcpServerSummaries(opencodeServers, {}, { globalConfigPath: GLOBAL_CONFIG });

    assert.deepEqual(
      {
        global: {
          isEditable: globalServer?.isEditable,
          target: globalServer?.target,
          editTarget: globalServer?.editTarget,
          sourcePath: globalServer?.sourcePath,
        },
        repo: {
          isEditable: repoServer?.isEditable,
          target: repoServer?.target,
          editTarget: repoServer?.editTarget,
          sourcePath: repoServer?.sourcePath,
        },
      },
      {
        global: {
          isEditable: true,
          target: 'npx @modelcontextprotocol/server-everything',
          editTarget: 'npx -y @modelcontextprotocol/server-everything',
          sourcePath: GLOBAL_CONFIG,
        },
        repo: {
          isEditable: false,
          target: 'https://repo.example/mcp',
          editTarget: null,
          sourcePath: '/repo/opencode.json',
        },
      },
    );
  });

  itParam(
    'shows an OpenCode server ${value.label} as ${value.expected}',
    [
      { label: 'turned off in the OpenCode config', disabled: true, expected: 'off' },
      { label: 'with no switch', disabled: undefined, expected: 'on' },
    ],
    ({ disabled, expected }) => {
      const opencodeServers = {
        sentry: { config: { type: 'remote' as const, url: 'https://mcp.sentry.dev/mcp', disabled }, sourcePath: GLOBAL_CONFIG },
      };

      const [server] = buildMcpServerSummaries(opencodeServers, {}, { globalConfigPath: GLOBAL_CONFIG });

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
      const opencodeServers = {
        [name]: { config: { type: 'remote' as const, url: 'https://mcp.sentry.dev/mcp' }, sourcePath: GLOBAL_CONFIG },
      };

      const [server] = buildMcpServerSummaries(opencodeServers, {}, { globalConfigPath: GLOBAL_CONFIG });

      assert.equal(server?.canAuthenticate, expected);
    },
  );
});

describe('formatEditableMcpTarget', () => {
  it('formats a remote URL and a local command line with full arguments and quoting', () => {
    assert.deepEqual(
      {
        remote: formatEditableMcpTarget({ type: 'remote', url: 'https://mcp.sentry.dev/mcp' }),
        local: formatEditableMcpTarget({ type: 'local', command: ['node', '/My Tools/server.js', '--flag'] }),
      },
      {
        remote: 'https://mcp.sentry.dev/mcp',
        local: `node '/My Tools/server.js' --flag`,
      },
    );
  });
});

describe('renameDisabledConnector and removeDisabledConnector', () => {
  it('renames a disabled OpenCode connector id without duplicates and leaves unrelated projects untouched', () => {
    assert.deepEqual(
      {
        renamed: renameDisabledConnector(['cli:gh', 'mcp:opencode:sentry'], 'sentry', 'sentry-prod'),
        deduped: renameDisabledConnector(['mcp:opencode:sentry', 'mcp:opencode:sentry-prod'], 'sentry', 'sentry-prod'),
        untouched: renameDisabledConnector(['mcp:claude:sentry'], 'sentry', 'sentry-prod'),
        sameName: renameDisabledConnector(['mcp:opencode:sentry'], 'sentry', 'sentry'),
      },
      {
        renamed: ['cli:gh', 'mcp:opencode:sentry-prod'],
        deduped: ['mcp:opencode:sentry-prod'],
        untouched: null,
        sameName: null,
      },
    );
  });

  it('drops a deleted OpenCode connector id and leaves unrelated projects untouched', () => {
    assert.deepEqual(
      {
        removed: removeDisabledConnector(['cli:gh', 'mcp:opencode:sentry'], 'sentry'),
        untouched: removeDisabledConnector(['mcp:claude:sentry'], 'sentry'),
      },
      {
        removed: ['cli:gh'],
        untouched: null,
      },
    );
  });
});
