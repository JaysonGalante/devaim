import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { resolveClaudeExecutable } from './claude-executable.ts';

const HOME = '/Users/demo';
const SEARCH_PATH = '/opt/homebrew/bin:/usr/bin';
const NPM_GLOBAL_PREFIX = '/Users/demo/.npm-global';

describe('resolveClaudeExecutable', () => {
  itParam(
    '${value.label}',
    [
      {
        label: 'picks the claude of the PATH first',
        executables: ['/usr/bin/claude', '/Users/demo/.local/bin/claude'],
        expected: '/usr/bin/claude',
      },
      {
        label: 'falls back to the folder of the native installer',
        executables: ['/Users/demo/.local/bin/claude', '/Users/demo/.npm-global/bin/claude'],
        expected: '/Users/demo/.local/bin/claude',
      },
      {
        label: 'falls back to the global folder of npm last',
        executables: ['/Users/demo/.npm-global/bin/claude'],
        expected: '/Users/demo/.npm-global/bin/claude',
      },
      { label: 'finds none when Claude Code is not installed', executables: [] as string[], expected: null },
    ],
    ({ executables, expected }) => {
      const executablePath = resolveClaudeExecutable({
        searchPath: SEARCH_PATH,
        homedir: HOME,
        fetchNpmGlobalPrefix: () => NPM_GLOBAL_PREFIX,
        isExecutable: (filePath) => executables.includes(filePath),
      });

      assert.equal(executablePath, expected);
    },
  );

  it('asks npm for its global folder only when the other folders have no claude', () => {
    let npmQueryCount = 0;

    resolveClaudeExecutable({
      searchPath: SEARCH_PATH,
      homedir: HOME,
      fetchNpmGlobalPrefix: () => {
        npmQueryCount += 1;
        return NPM_GLOBAL_PREFIX;
      },
      isExecutable: (filePath) => filePath === '/opt/homebrew/bin/claude',
    });

    assert.equal(npmQueryCount, 0);
  });
});
