import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { itParam } from '#test-support/it-param.ts';
import {
  findHeadingOfList,
  findLine,
  findSourceOfTruth,
  listAnchors,
  listImports,
  listLinkTargets,
  listSentences,
  slugifyHeading,
} from './markdown.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// OpenCode loads AGENTS.md into every session, and Claude Code through CLAUDE.md, whatever the task: it may not grow
// past its budget. Lower the budget when it gets shorter.
const AGENTS_WORD_BUDGET = 500;
// A doc gives its scope, its source of truth and its rules first, so that an agent that reads only the start of a long
// doc still has them.
const OPENING_LINES = 30;
const WEB_ADDRESS = /^[a-z][a-z\d+.-]*:/i;
// A relative link that climbs out of the repository goes to one of its pages on GitHub, such as its latest release.
const GITHUB_PAGE = /^\.\.\/\.\.\/(?:releases|issues|pulls|actions)(?:\/|$)/;
// A page of the help, which the app shows apart from the rest of the repository.
const HELP_PAGE = /^docs\/help\/[^/]+\/[^/]+\.md$/i;
const HELP_FOLDER = 'docs/help/';

function listMarkdownFiles(folder: string): string[] {
  return fs
    .readdirSync(path.join(ROOT, folder), { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
    .map((entry) => toRootPath(path.join(entry.parentPath, entry.name)))
    .sort();
}

function toRootPath(filePath: string): string {
  return path.relative(ROOT, filePath).split(path.sep).join('/');
}

function read(file: string): string {
  return fs.readFileSync(path.join(ROOT, file), 'utf8');
}

// The files of the repository, tracked or new, and their folders: not what git ignores, such as node_modules/.
const REPOSITORY_FILES = new Set(
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file !== '' && fs.existsSync(path.join(ROOT, file))),
);
const REPOSITORY_FOLDERS = new Set(
  [...REPOSITORY_FILES].flatMap((file) =>
    file
      .split('/')
      .slice(0, -1)
      .map((_part, index, parts) => parts.slice(0, index + 1).join('/')),
  ),
);

function isInRepository(rootPath: string): boolean {
  const withoutSlash = rootPath.replace(/\/$/, '');
  return withoutSlash === '' || REPOSITORY_FILES.has(withoutSlash) || REPOSITORY_FOLDERS.has(withoutSlash);
}

const MARKDOWN_FILES = ['README.md', 'CONTRIBUTING.md', 'AGENTS.md', 'CLAUDE.md', ...listMarkdownFiles('docs')];
// Many readers of these files do not speak English as their first language (#206).
const LONG_SENTENCE_LIMIT = 25;
const WRITTEN_FILES = [...MARKDOWN_FILES, 'CHANGELOG.md'];
// The sentences over the limit that each file had when the limit came (#206): how many, and their words over the limit,
// added up. Neither may grow. Lower them when you shorten a sentence. Old CHANGELOG entries stay as they were released.
const KNOWN_LONG_SENTENCES = new Map([
  ['AGENTS.md', { count: 1, extraWords: 3 }],
  ['CHANGELOG.md', { count: 40, extraWords: 586 }],
  ['README.md', { count: 4, extraWords: 31 }],
  ['docs/architecture.md', { count: 1, extraWords: 4 }],
  ['docs/coding-guidelines.md', { count: 10, extraWords: 78 }],
  ['docs/help/en/bug-investigation.md', { count: 1, extraWords: 6 }],
  ['docs/help/en/feature-implementation.md', { count: 3, extraWords: 21 }],
  ['docs/help/en/free-project.md', { count: 2, extraWords: 3 }],
  ['docs/help/en/getting-started.md', { count: 5, extraWords: 40 }],
  ['docs/help/en/projects.md', { count: 9, extraWords: 67 }],
  ['docs/help/en/scheduled-tasks.md', { count: 2, extraWords: 7 }],
  ['docs/help/en/settings.md', { count: 11, extraWords: 63 }],
  ['docs/help/en/troubleshooting.md', { count: 5, extraWords: 30 }],
  ['docs/help/fr/bug-investigation.md', { count: 1, extraWords: 5 }],
  ['docs/help/fr/dri-project.md', { count: 1, extraWords: 3 }],
  ['docs/help/fr/feature-implementation.md', { count: 3, extraWords: 31 }],
  ['docs/help/fr/free-project.md', { count: 2, extraWords: 9 }],
  ['docs/help/fr/getting-started.md', { count: 6, extraWords: 45 }],
  ['docs/help/fr/projects.md', { count: 9, extraWords: 102 }],
  ['docs/help/fr/scheduled-tasks.md', { count: 2, extraWords: 10 }],
  ['docs/help/fr/settings.md', { count: 14, extraWords: 93 }],
  ['docs/help/fr/troubleshooting.md', { count: 5, extraWords: 32 }],
  ['docs/index.md', { count: 1, extraWords: 2 }],
  ['docs/skills.md', { count: 3, extraWords: 51 }],
  ['docs/testing.md', { count: 1, extraWords: 4 }],
  ['docs/window/data-from-main-process.md', { count: 25, extraWords: 471 }],
  ['docs/window/design-system.md', { count: 8, extraWords: 174 }],
  ['docs/window/islands.md', { count: 14, extraWords: 232 }],
  ['docs/window/widgets.md', { count: 8, extraWords: 66 }],
  ['docs/workflows/add-a-screen.md', { count: 12, extraWords: 251 }],
  ['docs/workflows/add-a-wording.md', { count: 4, extraWords: 36 }],
  ['docs/workflows/git-flow-and-releases.md', { count: 3, extraWords: 31 }],
]);
// The docs for the people and the agents who change devaim; the help is for the users of the app.
const DOCS = MARKDOWN_FILES.filter((file) => file.startsWith('docs/') && !file.startsWith('docs/help/'));

// Why the target of a link of the file leads nowhere, or undefined when it leads to a file, a folder or an anchor.
function describeBrokenTarget(file: string, target: string): string | undefined {
  if (WEB_ADDRESS.test(target)) return undefined;
  const hashIndex = target.indexOf('#');
  const targetPath = decodeURIComponent(hashIndex === -1 ? target : target.slice(0, hashIndex));
  const anchor = hashIndex === -1 ? undefined : decodeURIComponent(target.slice(hashIndex + 1));
  const resolved = targetPath === '' ? path.join(ROOT, file) : path.resolve(ROOT, path.dirname(file), targetPath);
  const rootPath = toRootPath(resolved);
  if (rootPath.startsWith('../')) return GITHUB_PAGE.test(rootPath) ? undefined : `${target}: outside the repository`;
  if (HELP_PAGE.test(file) && !rootPath.startsWith(HELP_FOLDER)) return `${target}: outside the help, which the app shows alone`;
  if (!isInRepository(rootPath)) return `${target}: no such file or folder in the repository`;
  if (anchor === undefined || !resolved.endsWith('.md')) return undefined;
  return listAnchors(fs.readFileSync(resolved, 'utf8')).includes(anchor) ? undefined : `${target}: no such anchor`;
}

type LongSentences = { count: number; extraWords: number };
type Sentence = { line: number; text: string; wordCount: number };

// The entries of the known long sentences that should not be there: a file that is not checked, or a file with none.
function listWrongEntries(known: Map<string, LongSentences>, checkedFiles: string[]): string[] {
  return [...known.entries()].filter(([file, { count }]) => !checkedFiles.includes(file) || count === 0).map(([file]) => file);
}

// What is wrong with the long sentences of a file, compared with what is known of them, or undefined when nothing is:
// a new or longer sentence to shorten, or known values to lower or remove.
function findLongSentenceProblem(file: string, sentences: Sentence[], known: LongSentences): string | undefined {
  const longSentences = sentences.filter(({ wordCount }) => wordCount > LONG_SENTENCE_LIMIT);
  const count = longSentences.length;
  const extraWords = longSentences.reduce((total, { wordCount }) => total + wordCount - LONG_SENTENCE_LIMIT, 0);
  if (count === known.count && extraWords === known.extraWords) return undefined;
  const found = `${file} has ${String(count)} sentences over ${String(LONG_SENTENCE_LIMIT)} words, with ${String(extraWords)} words over the limit`;
  if (count === 0) return `${found}. Remove its entry from KNOWN_LONG_SENTENCES.`;
  if (count <= known.count && extraWords <= known.extraWords) {
    return `${found}. Lower its entry in KNOWN_LONG_SENTENCES to { count: ${String(count)}, extraWords: ${String(extraWords)} }.`;
  }
  const list = longSentences.map(({ line, text, wordCount }) => `- line ${String(line)}, ${String(wordCount)} words: ${text}`).join('\n');
  return `${found}, not ${String(known.count)} with ${String(known.extraWords)}. Shorten the new or longer ones (docs/index.md#how-to-write):\n${list}`;
}

describe('the docs', () => {
  it('read the README, CONTRIBUTING.md, AGENTS.md, CLAUDE.md, the docs and the help', () => {
    assert.deepEqual(
      {
        hasDocs: DOCS.includes('docs/index.md') && DOCS.includes('docs/window/islands.md'),
        hasHelp: MARKDOWN_FILES.includes('docs/help/en/getting-started.md'),
        hasContributing: MARKDOWN_FILES.includes('CONTRIBUTING.md'),
      },
      { hasDocs: true, hasHelp: true, hasContributing: true },
    );
  });

  itParam('lead from ${value} to files, folders and anchors that exist', MARKDOWN_FILES, (file) => {
    const brokenTargets = listLinkTargets(read(file))
      .map((target) => describeBrokenTarget(file, target))
      .filter((problem) => problem !== undefined);

    assert.deepEqual(brokenTargets, []);
  });

  it('let CLAUDE.md import AGENTS.md, so that Claude Code reads it too, and AGENTS.md import nothing', () => {
    const imports = { claude: listImports(read('CLAUDE.md')), agents: listImports(read('AGENTS.md')) };

    assert.deepEqual(imports, { claude: ['AGENTS.md'], agents: [] });
  });

  itParam(`open \${value} with its scope, its source of truth and its rules, in its first ${String(OPENING_LINES)} lines`, DOCS, (file) => {
    const markdown = read(file);

    const opening = {
      scope: findLine(markdown, (line) => line.startsWith('**Scope:**')) ?? Infinity,
      sourceOfTruth: findSourceOfTruth(markdown)?.lineNumber ?? Infinity,
      rules: findHeadingOfList(markdown, '## Rules') ?? Infinity,
    };

    assert.deepEqual(
      Object.entries(opening).filter(([, lineNumber]) => lineNumber > OPENING_LINES),
      [],
    );
  });

  itParam('name in the source of truth of ${value} files and folders of the repository', DOCS, (file) => {
    const paths = findSourceOfTruth(read(file))?.paths ?? [];

    assert.deepEqual(
      { hasPaths: paths.length > 0, missing: paths.filter((sourcePath) => !isInRepository(sourcePath)) },
      { hasPaths: true, missing: [] },
    );
  });

  it(`keep AGENTS.md within its budget of ${String(AGENTS_WORD_BUDGET)} words`, () => {
    const wordCount = read('AGENTS.md').split(/\s+/).filter(Boolean).length;

    assert.ok(
      wordCount <= AGENTS_WORD_BUDGET,
      `AGENTS.md has ${String(wordCount)} words, over its budget of ${String(AGENTS_WORD_BUDGET)}.`,
    );
  });

  itParam(`keep the long sentences of \${value} at their known count and length, never more`, WRITTEN_FILES, (file) => {
    const known = KNOWN_LONG_SENTENCES.get(file) ?? { count: 0, extraWords: 0 };

    const problem = findLongSentenceProblem(file, listSentences(read(file)), known);

    assert.equal(problem, undefined, problem);
  });

  it('know the long sentences of checked files that have some, and of no other file', () => {
    const wrongEntries = listWrongEntries(KNOWN_LONG_SENTENCES, WRITTEN_FILES);

    assert.deepEqual(wrongEntries, []);
  });
});

describe('listSentences', () => {
  itParam(
    'reads ${value.label}',
    [
      {
        label: 'a paragraph over several lines, and ends a sentence at ".", "!" or "?" only',
        markdown: 'One line\nthat goes on. Is it done? Yes! It has a colon: and a semicolon; v0.6.0 stays one word.\n',
        expected: [
          ['One line that goes on.', 5],
          ['Is it done?', 3],
          ['Yes!', 1],
          ['It has a colon: and a semicolon; v0.6.0 stays one word.', 11],
        ],
      },
      {
        label: 'each heading, list item and table cell alone',
        markdown:
          '## A heading\nText right under it\n\n- An item\n  that goes on\n- Another\n\n| Name | What |\n| --- | :-: |\n| `a \\| b` | A cell |\n',
        expected: [
          ['A heading', 2],
          ['Text right under it', 4],
          ['An item that goes on', 5],
          ['Another', 1],
          ['Name', 1],
          ['What', 1],
          ['code', 1],
          ['A cell', 2],
        ],
      },
      {
        label: 'a span of code as one word and a link as its text, without images, tags, code blocks and comments',
        markdown:
          'Run `npm run test:e2e` in [the folder of the app](docs/index.md). ![A figure](figure.svg) <br> <!-- a note -->\n\n```sh\nnot. counted.\n```\n',
        expected: [['Run code in the folder of the app.', 8]],
      },
      {
        label: 'a sentence that ends before a closing quote, bracket or bold mark',
        markdown: 'It says “Saved.” Then it closes (as “before.”) Done. **A question?** An answer. _An aside._ More.\n',
        expected: [
          ['It says “Saved.”', 3],
          ['Then it closes (as “before.”)', 5],
          ['Done.', 1],
          ['**A question?**', 2],
          ['An answer.', 2],
          ['_An aside._', 2],
          ['More.', 1],
        ],
      },
      {
        label: 'an item numbered "1)", a line break, a tag and a reference link, without link definitions',
        markdown:
          '1) First<br>second, see [the docs][ref]. <img src="a.png" alt="A">\n\n[ref]: docs/index.md\n[0.6.0]: ../../releases/tag/v0.6.0\n[0.5.0]: ../../releases/tag/v0.5.0\n',
        expected: [['First second, see the docs.', 5]],
      },
      {
        label: 'blocks that follow each other without a blank line',
        markdown: 'A paragraph\n## A heading\nAnother\n| A | B |\n| - | - |\n\nThe end\n',
        expected: [
          ['A paragraph', 2],
          ['A heading', 2],
          ['Another', 1],
          ['A', 1],
          ['B', 1],
          ['The end', 2],
        ],
      },
      {
        label: 'a quote, and French punctuation',
        markdown: '> Pourquoi\u202f? Parce que « oui », à la fin.\n',
        expected: [
          ['Pourquoi\u202f?', 1],
          ['Parce que « oui », à la fin.', 6],
        ],
      },
    ],
    ({ markdown, expected }) => {
      const sentences = listSentences(markdown);

      assert.deepEqual(
        sentences.map(({ text, wordCount }) => [text, wordCount]),
        expected,
      );
    },
  );

  it('gives each sentence the line where its text starts', () => {
    const markdown = '# Title\n\n- An item. Its end.\n\n| A cell. | B. |\n| - | - |\n| C. | D. |\n\nA paragraph\nover two lines. Second.\n';

    const sentences = listSentences(markdown);

    assert.deepEqual(
      sentences.map(({ line, text }) => [line, text]),
      [
        [1, 'Title'],
        [3, 'An item.'],
        [3, 'Its end.'],
        [5, 'A cell.'],
        [5, 'B.'],
        [7, 'C.'],
        [7, 'D.'],
        [9, 'A paragraph over two lines.'],
        [9, 'Second.'],
      ],
    );
  });
});

describe('findLongSentenceProblem', () => {
  const known = { count: 2, extraWords: 7 };
  const shortSentence = { line: 1, text: 'A short sentence.', wordCount: 3 };
  const firstLongSentence = { line: 3, text: 'A first long sentence.', wordCount: 28 };
  const secondLongSentence = { line: 5, text: 'A second long sentence.', wordCount: 29 };

  it('finds nothing wrong with the long sentences it knows', () => {
    const sentences = [shortSentence, firstLongSentence, secondLongSentence];

    const problem = findLongSentenceProblem('doc.md', sentences, known);

    assert.equal(problem, undefined);
  });

  itParam(
    'asks to shorten ${value.label}, and lists the long sentences with their lines',
    [
      {
        label: 'a new long sentence',
        sentences: [firstLongSentence, secondLongSentence, { line: 7, text: 'A new long sentence.', wordCount: 26 }],
        lines: [3, 5, 7],
      },
      {
        label: 'a new long sentence while a known one got shorter',
        sentences: [{ ...firstLongSentence, wordCount: 26 }, secondLongSentence, { line: 7, text: 'A new long sentence.', wordCount: 26 }],
        lines: [3, 5, 7],
      },
      {
        label: 'a known long sentence made longer',
        sentences: [firstLongSentence, { ...secondLongSentence, wordCount: 31 }],
        lines: [3, 5],
      },
      {
        label: 'two long sentences joined into one',
        sentences: [{ ...firstLongSentence, text: 'A first; a second.', wordCount: 57 }],
        lines: [3],
      },
    ],
    ({ sentences, lines }) => {
      const problem = findLongSentenceProblem('doc.md', sentences, known) ?? '';

      assert.match(
        problem,
        /^doc\.md has \d+ sentences over 25 words, with \d+ words over the limit, not 2 with 7\. Shorten the new or longer ones/,
      );
      assert.deepEqual(
        [...problem.matchAll(/^- line (\d+), /gm)].map(([, line]) => Number(line)),
        lines,
      );
    },
  );

  it('asks to lower the known values when a long sentence got shorter', () => {
    const sentences = [firstLongSentence, { ...secondLongSentence, wordCount: 27 }];

    const problem = findLongSentenceProblem('doc.md', sentences, known);

    assert.equal(
      problem,
      'doc.md has 2 sentences over 25 words, with 5 words over the limit. Lower its entry in KNOWN_LONG_SENTENCES to { count: 2, extraWords: 5 }.',
    );
  });

  it('asks to remove the entry when no long sentence is left', () => {
    const sentences = [shortSentence];

    const problem = findLongSentenceProblem('doc.md', sentences, known);

    assert.equal(problem, 'doc.md has 0 sentences over 25 words, with 0 words over the limit. Remove its entry from KNOWN_LONG_SENTENCES.');
  });
});

describe('listWrongEntries', () => {
  it('lists the entries of files that are not checked, or that have no long sentence', () => {
    const known = new Map([
      ['checked.md', { count: 1, extraWords: 2 }],
      ['without-long-sentences.md', { count: 0, extraWords: 0 }],
      ['gone.md', { count: 3, extraWords: 9 }],
    ]);

    const wrongEntries = listWrongEntries(known, ['checked.md', 'without-long-sentences.md']);

    assert.deepEqual(wrongEntries, ['without-long-sentences.md', 'gone.md']);
  });
});

describe('slugifyHeading', () => {
  itParam(
    'gives ${value.expected} to the heading ${value.heading}',
    [
      { heading: 'Design system (`shared/ui`)', expected: 'design-system-sharedui' },
      { heading: 'Wordings in JSON locales, behind one i18n brick', expected: 'wordings-in-json-locales-behind-one-i18n-brick' },
      { heading: 'Settings → History', expected: 'settings--history' },
      { heading: 'A [linked](https://example.com) title', expected: 'a-linked-title' },
      { heading: 'Données du processus', expected: 'données-du-processus' },
      { heading: 'snake_case stays', expected: 'snake_case-stays' },
    ],
    ({ heading, expected }) => {
      const slug = slugifyHeading(heading);

      assert.equal(slug, expected);
    },
  );
});

describe('listAnchors', () => {
  it('numbers each heading whose anchor an earlier heading has, as GitHub does', () => {
    const markdown = '# Tests\n\n## Tests\n\n## Tests\n';

    const anchors = listAnchors(markdown);

    assert.deepEqual(anchors, ['tests', 'tests-1', 'tests-2']);
  });

  it('reads no heading in a code block, and the id or name of an HTML element', () => {
    const markdown =
      '## Steps\n\n```sh\n# a comment\n```\n\n<a id="first-step"></a>\n\n~~~md\n```\n## Code in a block of tildes\n```\n~~~\n';

    const anchors = listAnchors(markdown);

    assert.deepEqual(anchors, ['steps', 'first-step']);
  });

  it('reads no heading in a comment, on one line or on several', () => {
    const markdown =
      '## Shown\n\n<!--\n## Hidden\n-->\n\nText <!-- a note --> after.\n\n## Also shown\n\nA comment opens with `<!--`, and so does <!-- this, never closed.\n\n## Still shown\n<b name=bold>Name=value</b> in a sentence.\n';

    const anchors = listAnchors(markdown);

    assert.deepEqual(anchors, ['shown', 'also-shown', 'still-shown', 'bold']);
  });
});

describe('listLinkTargets', () => {
  it('lists the links, the images, the reference definitions and the HTML sources, outside code', () => {
    const markdown = [
      '<img src="build/icon.png" alt="">',
      'See [the map](docs/index.md#the-window) and ![a figure](../architecture/strangler-fig.svg "Strangler fig").',
      'A [badge [v1]](https://example.com) and `[code](not-a-link.md)`.',
      "[spaces](<a file.md>), [single](single.md 'Title'), [parentheses](parentheses.md (Title)).",
      '<a href=\'quoted.md\'>one</a> <a href=bare.md>two</a> <img data-src="lazy.png" src="real.png">',
      'See [the search](https://github.com/search?q=a&src=b): href=value in a sentence <!-- [old](gone.md) --> stays text.',
      '<!--',
      '[in a comment](hidden.md)',
      '-->',
      '```md',
      '[in a block](not-a-link-either.md)',
      '```',
      '[release]: ../../releases/latest',
    ].join('\n');

    const targets = listLinkTargets(markdown);

    assert.deepEqual(targets, [
      'build/icon.png',
      'docs/index.md#the-window',
      '../architecture/strangler-fig.svg',
      'https://example.com',
      'a file.md',
      'single.md',
      'parentheses.md',
      'quoted.md',
      'bare.md',
      'real.png',
      'https://github.com/search?q=a&src=b',
      '../../releases/latest',
    ]);
  });
});

describe('listImports', () => {
  it('lists the files imported, anywhere in the text, outside comments and code', () => {
    const markdown =
      '<!--\nReads @hidden.md\n-->\n\n@AGENTS.md\n\nSee @docs/index.md for the map, not `see @code.md` nor someone@example.com.\n\n```\n@block.md\n```\n';

    const imports = listImports(markdown);

    assert.deepEqual(imports, ['AGENTS.md', 'docs/index.md']);
  });
});

describe('findHeadingOfList', () => {
  itParam(
    'gives ${value.expected} when ${value.label} follows the heading',
    [
      { label: 'a list', markdown: '# Doc\n\n## Rules\n\n- Never push to main.\n', expected: 3 },
      { label: 'a comment, then a list', markdown: '## Rules\n\n<!-- one per line -->\n\n- Never push to main.\n', expected: 1 },
      { label: 'a paragraph', markdown: '## Rules\n\nSee the sections below.\n\n- Never push to main.\n', expected: undefined },
      { label: 'nothing', markdown: '## Rules\n', expected: undefined },
    ],
    ({ markdown, expected }) => {
      const lineNumber = findHeadingOfList(markdown, '## Rules');

      assert.equal(lineNumber, expected);
    },
  );
});

describe('findSourceOfTruth', () => {
  it('gives the line of the source of truth and the files and folders it names, not the names of code', () => {
    const markdown = '# Architecture\n\n**Source of truth:** `src/`, `package.json` (`imports`), `DIRECT_GATEWAY_CALLS`.\n';

    const sourceOfTruth = findSourceOfTruth(markdown);

    assert.deepEqual(sourceOfTruth, { lineNumber: 3, paths: ['src/', 'package.json'] });
  });
});
