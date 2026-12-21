import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { itParam } from '../../test/support/it-param.ts';
import { type RepositoryFiles, resolveLink } from './links.ts';

const PAGES: Record<string, string> = {
  'docs/index.md': 'technical/index.md',
  'docs/architecture.md': 'technical/architecture.md',
  'docs/window/islands.md': 'technical/window/islands.md',
  'docs/help/en/projects.md': 'guide/projects.md',
  'docs/my notes.md': 'technical/my notes.md',
};
const ANCHORS: Record<string, string[]> = {
  'docs/index.md': ['rules', 'workflows'],
  'docs/architecture.md': ['rules', 'one-contract', 'dépannage'],
  'docs/window/islands.md': ['rules'],
  'docs/help/en/projects.md': ['folders'],
  'docs/my notes.md': [],
  'README.md': ['develop'],
  'AGENTS.md': ['rules'],
};
const FILES = new Set([...Object.keys(PAGES), 'AGENTS.md', 'README.md', 'docs/help/images/en/welcome.png', 'build/icon.png']);
const DIRECTORIES = new Set(['src', 'src/main', 'docs']);

const files: RepositoryFiles = {
  findPage: (path) => PAGES[path],
  isAsset: (path) => FILES.has(path) && path.startsWith('docs/') && !path.endsWith('.md'),
  isFile: (path) => FILES.has(path),
  isDirectory: (path) => DIRECTORIES.has(path),
  listAnchors: (path) => ANCHORS[path],
};

describe('resolveLink', () => {
  itParam(
    'leaves ${value.href} as it is',
    [
      { href: 'https://example.com/a' },
      { href: 'mailto:someone@example.com' },
      { href: '#rules' },
      { href: '//cdn.example.com/a.js' },
      { href: 'https://github.com/JaysonGalante/devaim/tree/main/src/main' },
      { href: 'https://github.com/JaysonGalante/devaim/blob/main/AGENTS.md#rules' },
    ],
    ({ href }) => {
      const link = resolveLink('docs/index.md', href, files);

      assert.deepEqual(link, { kind: 'unchanged', href });
    },
  );

  itParam(
    'sends ${value.href} from ${value.from} to the page ${value.expected}',
    [
      { from: 'docs/index.md', href: 'architecture.md', expected: '/technical/architecture.md' },
      { from: 'docs/index.md', href: 'architecture.md#one-contract', expected: '/technical/architecture.md#one-contract' },
      { from: 'docs/window/islands.md', href: '../architecture.md#rules', expected: '/technical/architecture.md#rules' },
      { from: 'docs/architecture.md', href: 'window/islands.md', expected: '/technical/window/islands.md' },
      { from: 'docs/architecture.md', href: './index.md', expected: '/technical/index.md' },
      { from: 'docs/window/islands.md', href: '/docs/architecture.md#rules', expected: '/technical/architecture.md#rules' },
      { from: 'docs/index.md', href: 'my%20notes.md', expected: '/technical/my notes.md' },
      { from: 'docs/index.md', href: 'architecture.md#d%C3%A9pannage', expected: '/technical/architecture.md#d%C3%A9pannage' },
    ],
    ({ from, href, expected }) => {
      const link = resolveLink(from, href, files);

      assert.deepEqual(link, { kind: 'page', href: expected });
    },
  );

  itParam(
    'sends ${value.href} to GitHub, as GitHub reads it from ${value.from}',
    [
      { from: 'docs/index.md', href: '../AGENTS.md', expected: 'https://github.com/JaysonGalante/devaim/blob/main/AGENTS.md' },
      { from: 'docs/index.md', href: '/AGENTS.md', expected: 'https://github.com/JaysonGalante/devaim/blob/main/AGENTS.md' },
      {
        from: 'docs/index.md',
        href: '../README.md#develop',
        expected: 'https://github.com/JaysonGalante/devaim/blob/main/README.md#develop',
      },
      { from: 'docs/index.md', href: '../src/main/', expected: 'https://github.com/JaysonGalante/devaim/tree/main/src/main' },
      { from: 'README.md', href: '../../issues/12', expected: 'https://github.com/JaysonGalante/devaim/issues/12' },
      { from: 'docs/index.md', href: '../../../releases', expected: 'https://github.com/JaysonGalante/devaim/releases' },
    ],
    ({ from, href, expected }) => {
      const link = resolveLink(from, href, files);

      assert.deepEqual(link, { kind: 'github', href: expected });
    },
  );

  it('copies an image of docs/ under /repo/', () => {
    const link = resolveLink('docs/help/en/projects.md', '../images/en/welcome.png', files, { isImage: true });

    assert.deepEqual(link, { kind: 'asset', href: '/repo/docs/help/images/en/welcome.png' });
  });

  itParam(
    'fails on ${value.label}, so a dead link fails the build',
    [
      {
        label: 'a page that does not exist',
        href: 'gone.md',
        isImage: false,
        error: /points to docs\/help\/en\/gone\.md, which does not exist/,
      },
      {
        label: 'an image that does not exist',
        href: '../images/en/gone.png',
        isImage: true,
        error: /which is not a file of docs\/ the site copies/,
      },
      {
        label: 'an image outside docs/',
        href: '../../../build/icon.png',
        isImage: true,
        error: /which is not a file of docs\/ the site copies/,
      },
      { label: 'an image outside the repository', href: '../../../../icon.png', isImage: true, error: /outside the repository/ },
      { label: 'an image on a page of GitHub', href: '../../../../../releases/icon.png', isImage: true, error: /outside the repository/ },
      {
        label: 'a page of GitHub that is not allowed',
        href: '../../../../nothing',
        isImage: false,
        error: /outside the repository, where only releases, issues, pulls, actions are allowed/,
      },
      {
        label: 'a missing anchor of another doc',
        href: '../../architecture.md#gone',
        isImage: false,
        error: /points to docs\/architecture\.md, which has no anchor #gone/,
      },
      {
        label: 'the wiki, which this repository has not',
        href: '../../../../../wiki',
        isImage: false,
        error: /outside the repository, where only releases, issues, pulls, actions are allowed/,
      },
      {
        label: 'another repository with a name of the same length',
        href: '../../../../../../devaix/issues/1',
        isImage: false,
        error: /outside the repository/,
      },
      {
        label: 'a full address of a file that does not exist',
        href: 'https://github.com/JaysonGalante/devaim/blob/main/docs/gone.md',
        isImage: false,
        error: /points to docs\/gone\.md, which does not exist/,
      },
      {
        label: 'a full address of a folder that does not exist',
        href: 'https://github.com/JaysonGalante/devaim/tree/main/src/gone',
        isImage: false,
        error: /points to src\/gone, which does not exist/,
      },
      {
        label: 'a full address with a missing anchor',
        href: 'https://github.com/JaysonGalante/devaim/blob/main/docs/index.md#gone',
        isImage: false,
        error: /points to docs\/index\.md, which has no anchor #gone/,
      },
      { label: 'a missing anchor of the same doc', href: '#gone', isImage: false, error: /which has no anchor #gone/ },
    ],
    ({ href, isImage, error }) => {
      const act = () => resolveLink('docs/help/en/projects.md', href, files, { isImage });

      assert.throws(act, error);
    },
  );
});
