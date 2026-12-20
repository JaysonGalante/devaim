import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { itParam } from '#test-support/it-param.ts';
import { findHeadingOfList, findLine, findSourceOfTruth, listAnchors, listImports, listLinkTargets, slugifyHeading } from './markdown.ts';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// OpenCode loads AGENTS.md into every session, and Claude Code through CLAUDE.md, whatever the task: it may not grow
// past its budget. Lower the budget when it gets shorter.
const AGENTS_WORD_BUDGET = 500;
// A doc gives its scope, its source of truth and its rules first, so that an agent that reads only the start of a long
// doc still has them.
const OPENING_LINES = 30;
const WEB_ADDRESS = /^[a-z][a-z\d+.-]*:/i;
// A relative link that climbs out of the repository goes to one of its pages on GitHub, such as its latest release.
const GITHUB_PAGE = /^\.\.\/\.\.\/(?:releases|issues|pulls|actions|wiki)(?:\/|$)/;
// A page of the help, which the app and the wiki show apart from the rest of the repository.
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

const MARKDOWN_FILES = ['README.md', 'AGENTS.md', 'CLAUDE.md', ...listMarkdownFiles('docs')];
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
  if (HELP_PAGE.test(file) && !rootPath.startsWith(HELP_FOLDER))
    return `${target}: outside the help, which the app and the wiki show alone`;
  if (!isInRepository(rootPath)) return `${target}: no such file or folder in the repository`;
  if (anchor === undefined || !resolved.endsWith('.md')) return undefined;
  return listAnchors(fs.readFileSync(resolved, 'utf8')).includes(anchor) ? undefined : `${target}: no such anchor`;
}

describe('the docs', () => {
  it('read the README, AGENTS.md, CLAUDE.md, the docs and the help', () => {
    assert.deepEqual(
      {
        hasDocs: DOCS.includes('docs/index.md') && DOCS.includes('docs/window/islands.md'),
        hasHelp: MARKDOWN_FILES.includes('docs/help/en/getting-started.md'),
      },
      { hasDocs: true, hasHelp: true },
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
