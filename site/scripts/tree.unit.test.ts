import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { type PathKind, linkTree } from './tree.ts';

const KINDS: Record<string, PathKind> = {
  skills: 'directory',
  src: 'directory',
  'src/shared': 'directory',
  'src/shared/contract': 'directory',
  'src/main': 'directory',
  'src/main/composition-root.ts': 'file',
  'src/renderer': 'directory',
  'src/renderer/main.ts': 'file',
  'src/layout.ts': 'directory',
};
const findKind = (path: string) => KINDS[path];

function listLinks(code: string) {
  return linkTree(code, findKind)?.flatMap(({ link }) => (link ? [link.repositoryPath] : []));
}

describe('linkTree', () => {
  it('links each folder and file of the tree to its path, from the indent', () => {
    const code = [
      'skills/                the built-in skills',
      'src/',
      '  shared/              code used by both processes',
      '    contract/          the typed IPC contract',
      '  main/                the Electron main process',
      '    composition-root.ts',
      '  renderer/            the window',
      '    main.ts            composition root',
    ].join('\n');

    const links = listLinks(code);

    assert.deepEqual(links, [
      'skills',
      'src',
      'src/shared',
      'src/shared/contract',
      'src/main',
      'src/main/composition-root.ts',
      'src/renderer',
      'src/renderer/main.ts',
    ]);
  });

  it('keeps the rest of a description and the placeholders as text, under the right folder', () => {
    const code = [
      'src/',
      '  main/                the main process',
      '    <context>/         agents, confluence, design,',
      '                       notifications, projects',
      '      domain/          pure rules',
      '    composition-root.ts',
    ].join('\n');

    const links = listLinks(code);

    assert.deepEqual(links, ['src', 'src/main', 'src/main/composition-root.ts']);
  });

  it('puts the link on the name only', () => {
    const lines = linkTree('src/\n  main/   the main process', findKind);

    assert.deepEqual(lines?.[1]?.link, { start: 2, end: 7, repositoryPath: 'src/main', kind: 'directory' });
  });

  it('is not a tree when no line names something of the repository', () => {
    const lines = linkTree('npm run dev\nnpm test', findKind);

    assert.equal(lines, undefined);
  });

  it('does not link a name ending in / that the repository has as a file, or a file name it has as a folder', () => {
    const code = 'src/\n  main/\n    composition-root.ts/\n  layout.ts';

    const links = listLinks(code);

    assert.deepEqual(links, ['src', 'src/main']);
  });

  it('keeps the folders across a blank line of the tree', () => {
    const code = 'src/\n  main/\n\n    composition-root.ts';

    const links = listLinks(code);

    assert.deepEqual(links, ['src', 'src/main', 'src/main/composition-root.ts']);
  });
});
