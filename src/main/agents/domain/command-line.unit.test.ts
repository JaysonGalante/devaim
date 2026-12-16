import assert from 'node:assert/strict';
import { describe } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { formatCommandLine, parseCommandLine } from './command-line.ts';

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

describe('formatCommandLine', () => {
  itParam(
    'formats ${value.label} so parseCommandLine reads back the same words',
    [
      { label: 'plain arguments', words: ['npx', '-y', '@playwright/mcp'], expected: 'npx -y @playwright/mcp' },
      {
        label: 'an argument with spaces',
        words: ['node', '/Applications/My Tools/server.js'],
        expected: `node '/Applications/My Tools/server.js'`,
      },
      {
        label: 'a literal tilde path',
        words: ['node', '~/kept', '~'],
        expected: `node '~/kept' '~'`,
      },
      {
        label: 'quotes, single quotes, backslashes and empty arguments',
        words: ['server', 'it\'s "ok" \\$HOME', ''],
        expected: 'server "it\'s \\"ok\\" \\\\$HOME" \'\'',
      },
    ],
    ({ words, expected }) => {
      const formatted = formatCommandLine(words);

      assert.deepEqual({ formatted, parsed: parseCommandLine(formatted, HOME_DIRECTORY) }, { formatted: expected, parsed: words });
    },
  );
});
