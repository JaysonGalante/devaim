import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { itParam } from '#test-support/it-param.ts';
import { McpServerDraftError, buildMcpServer } from './mcp-server-draft.ts';

const PATHS = { homeDirectory: '/Users/demo', configPath: '/Users/demo/.config/opencode/opencode.json' };

describe('buildMcpServer', () => {
  itParam(
    'reads ${value.label}',
    [
      {
        label: 'a URL as a remote server',
        draft: { name: ' sentry ', target: ' https://mcp.sentry.dev/mcp ' },
        expected: { name: 'sentry', config: { type: 'remote', url: 'https://mcp.sentry.dev/mcp' } },
      },
      {
        label: 'anything else as the command of a local server, with its arguments',
        draft: { name: 'everything', target: 'npx -y  @modelcontextprotocol/server-everything' },
        expected: { name: 'everything', config: { type: 'local', command: ['npx', '-y', '@modelcontextprotocol/server-everything'] } },
      },
      {
        label: 'a command with a quoted path in the home folder',
        draft: { name: 'tools', target: `node '~/My Tools/server.js' --root ~/work` },
        expected: { name: 'tools', config: { type: 'local', command: ['node', '~/My Tools/server.js', '--root', '/Users/demo/work'] } },
      },
    ],
    ({ draft, expected }) => {
      const server = buildMcpServer(draft, PATHS);

      assert.deepEqual(server, expected);
    },
  );

  itParam(
    'refuses ${value.label} in the ${value.field} field',
    [
      { label: 'a name that the Log in button cannot use', draft: { name: 'my server', target: 'npx server' }, field: 'name' },
      {
        label: 'a name that OpenCode would read as an option',
        draft: { name: '--help', target: 'https://mcp.sentry.dev/mcp' },
        field: 'name',
      },
      { label: 'an empty target', draft: { name: 'sentry', target: '  ' }, field: 'target' },
      { label: 'a URL that does not parse', draft: { name: 'sentry', target: 'https://' }, field: 'target' },
      { label: 'a command with a quote that is not closed', draft: { name: 'tools', target: `node 'server.js` }, field: 'target' },
    ],
    ({ draft, field }) => {
      const act = () => buildMcpServer(draft, PATHS);

      assert.throws(act, (error: McpServerDraftError) => {
        assert.equal(error.field, field);
        return true;
      });
    },
  );

  itParam(
    'says why it refuses ${value.label}',
    [
      {
        label: 'a host without https://',
        draft: { name: 'sentry', target: 'mcp.sentry.dev/mcp' },
        expected: {
          key: '{target} looks like a web address. Start it with https:// to add a remote server.',
          params: { target: 'mcp.sentry.dev/mcp' },
        },
      },
      {
        label: 'a command that starts with an environment variable',
        draft: { name: 'github', target: 'GITHUB_TOKEN=ghp_demo npx -y @modelcontextprotocol/server-github' },
        expected: {
          key: 'devaim cannot set environment variables for a server. Add {name} under "mcp" in {path} by hand, with its variables under "environment".',
          params: { name: 'github', path: '/Users/demo/.config/opencode/opencode.json' },
        },
      },
    ],
    ({ draft, expected }) => {
      const act = () => buildMcpServer(draft, PATHS);

      assert.throws(act, (error: UserFacingError) => {
        assert.deepEqual(error.text, expected);
        return true;
      });
    },
  );
});
