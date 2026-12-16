import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '#test-support/it-param.ts';
import {
  appendIndexLine,
  buildClaudeMemoryDirectory,
  buildMemoryIndexLine,
  buildMemoryIndexPath,
  buildNewMemoryFile,
  isMemoryFileName,
  mergeMemoryIndex,
  parseMemoryFrontmatter,
  removeIndexLine,
} from './memory.ts';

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
      {
        label: 'Claude Code top-level type frontmatter',
        content: ['---', 'name: testing_rules', 'description: Avoid mocking the database', 'type: feedback', '---', '', 'Body.'].join('\n'),
        expected: { name: 'testing_rules', description: 'Avoid mocking the database', type: 'feedback' },
      },
      { label: 'a file without frontmatter as empty', content: 'Just text.', expected: { name: null, description: '', type: null } },
    ],
    ({ content, expected }) => {
      const frontmatter = parseMemoryFrontmatter(content);

      assert.deepEqual(frontmatter, expected);
    },
  );
});

describe('memory paths and filenames', () => {
  it('builds the index path inside a devaim-owned directory', () => {
    assert.equal(buildMemoryIndexPath('/app-data/devaim/memories'), '/app-data/devaim/memories/MEMORY.md');
  });

  it('builds the legacy Claude Code project memory folder path', () => {
    const directory = buildClaudeMemoryDirectory('/Users/jane', '/Users/jane.doe/git/platform');

    assert.match(directory, /\.claude\/projects\/-Users-jane-doe-git-platform\/memory$/);
  });

  it('accepts kebab-case and underscore memory filenames while excluding MEMORY.md', () => {
    assert.equal(isMemoryFileName('run-types-sync.md'), true);
    assert.equal(isMemoryFileName('feedback_testing.md'), true);
    assert.equal(isMemoryFileName('MEMORY.md'), false);
    assert.equal(isMemoryFileName('../escape.md'), false);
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

  it('refuses the reserved index name memory', () => {
    const act = () => buildNewMemoryFile({ name: 'memory', type: 'user', description: 'x', body: '' });

    assert.throws(act);
  });
});

describe('memory index helpers', () => {
  it('adds the line at the end of the index', () => {
    const index = appendIndexLine('# Memory index\n', '- [A](a.md) — a');

    assert.equal(index, '# Memory index\n- [A](a.md) — a\n');
  });

  it('merges missing index entries without duplicating existing ones', () => {
    const line = buildMemoryIndexLine('feedback_ci.md', '---\nname: feedback_ci\ndescription: Run lint first\ntype: feedback\n---\n');
    const merged = mergeMemoryIndex('# Memory index\n\n- [A](a.md) — a\n', [
      { fileName: 'a.md', line: '- [A](a.md) — duplicate' },
      { fileName: 'feedback_ci.md', line },
    ]);

    assert.equal(merged, '# Memory index\n\n- [A](a.md) — a\n- [Feedback ci](feedback_ci.md) — Run lint first\n');
  });

  it('removes the line pointing to the file', () => {
    const index = removeIndexLine('# Memory index\n- [A](a.md) — a\n', 'a.md');

    assert.equal(index, '# Memory index\n');
  });
});
