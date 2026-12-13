import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import { appendIndexLine, buildMemoryDirectory, buildNewMemoryFile, parseMemoryFrontmatter, removeIndexLine } from './memory.ts';

describe('parseMemoryFrontmatter', () => {
  itParam(
    'reads ${value.label}',
    [
      {
        label: 'the frontmatter, without the YAML quotes',
        content: [
          '---',
          'name: dm2-workflow',
          'description: "dm2 patterns: prod seed, LRT"',
          'metadata:',
          '  type: reference',
          '---',
          '',
          'Body.',
        ].join('\n'),
        expected: { name: 'dm2-workflow', description: 'dm2 patterns: prod seed, LRT', type: 'reference' },
      },
      { label: 'a file without frontmatter as empty', content: 'Just text.', expected: { name: null, description: '', type: null } },
    ],
    ({ content, expected }) => {
      const frontmatter = parseMemoryFrontmatter(content);

      assert.deepEqual(frontmatter, expected);
    },
  );
});

describe('buildMemoryDirectory', () => {
  it('follows the Claude Code project folder naming', () => {
    const directory = buildMemoryDirectory('/Users/jane', '/Users/jane.doe/git/platform');

    assert.match(directory, /\.claude\/projects\/-Users-jane-doe-git-platform\/memory$/);
  });
});

describe('buildNewMemoryFile', () => {
  it('builds a memory and its index line', () => {
    const memory = buildNewMemoryFile({ name: 'run-types-sync', type: 'feedback', description: 'Run it once, last', body: 'Why: CI.' });

    assert.equal(memory.fileName, 'run-types-sync.md');
    assert.match(
      memory.content,
      /^---\nname: run-types-sync\ndescription: Run it once, last\nmetadata:\n {2}type: feedback\n---\n\nWhy: CI\.\n$/,
    );
    assert.equal(memory.indexLine, '- [Run types sync](run-types-sync.md) — Run it once, last');
  });

  it('refuses a name that is not kebab-case', () => {
    const act = () => buildNewMemoryFile({ name: 'Bad Name', type: 'user', description: 'x', body: '' });

    assert.throws(act);
  });
});

describe('appendIndexLine', () => {
  it('adds the line at the end of the index', () => {
    const index = appendIndexLine('# Memory index\n', '- [A](a.md) — a');

    assert.equal(index, '# Memory index\n- [A](a.md) — a\n');
  });
});

describe('removeIndexLine', () => {
  it('removes the line pointing to the file', () => {
    const index = removeIndexLine('# Memory index\n- [A](a.md) — a\n', 'a.md');

    assert.equal(index, '# Memory index\n');
  });
});
