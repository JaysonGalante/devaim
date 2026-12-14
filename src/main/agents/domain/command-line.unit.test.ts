import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { parseCommandLine } from './command-line.ts';

const HOME_DIRECTORY = '/Users/demo';

describe('parseCommandLine', () => {
  itParam(
    'reads ${value.commandLine}',
    [
      { commandLine: ' npx -y   @playwright/mcp ', expected: ['npx', '-y', '@playwright/mcp'] },
      { commandLine: `node '/Applications/My Tools/server.js'`, expected: ['node', '/Applications/My Tools/server.js'] },
      {
        commandLine: 'node "/Applications/My Tools/server.js" --name "say \\"hi\\""',
        expected: ['node', '/Applications/My Tools/server.js', '--name', 'say "hi"'],
      },
      { commandLine: 'node /Applications/My\\ Tools/server.js', expected: ['node', '/Applications/My Tools/server.js'] },
      { commandLine: `server --token '$TOKEN' "$HOME"`, expected: ['server', '--token', '$TOKEN', '$HOME'] },
      { commandLine: `node ~/mcp/server.js '~/kept' ~`, expected: ['node', '/Users/demo/mcp/server.js', '~/kept', '/Users/demo'] },
      {
        commandLine: `uvx --from=git+https://example.com/a.git'#'main mcp`,
        expected: ['uvx', '--from=git+https://example.com/a.git#main', 'mcp'],
      },
    ],
    ({ commandLine, expected }) => {
      const words = parseCommandLine(commandLine, HOME_DIRECTORY);

      assert.deepEqual(words, expected);
    },
  );

  itParam('cannot read ${value}', [`node 'server.js`, 'node "server.js', 'node server.js\\'], (commandLine) => {
    const words = parseCommandLine(commandLine, HOME_DIRECTORY);

    assert.equal(words, null);
  });
});
