import { describe, expect, it } from 'vitest';
import { placeEditedFile } from './edited-files.ts';

const OWN = '/worktrees/180-agent';
const PROJECT = {
  worktreePath: OWN,
  branches: [
    { branch: 'dev-181', worktreePath: '/worktrees/181-review', repositoryId: 'repo-1' },
    { branch: 'dev-182', worktreePath: `${OWN}/nested`, repositoryId: 'repo-1' },
  ],
};

describe('placeEditedFile()', () => {
  it.each([
    { title: 'a file of the project', file: `${OWN}/src/count.ts`, shownPath: 'src/count.ts', worktreePath: OWN, path: 'src/count.ts' },
    {
      title: 'a file of another worktree of the project',
      file: '/worktrees/181-review/src/count.ts',
      shownPath: '181-review/src/count.ts',
      worktreePath: '/worktrees/181-review',
      path: 'src/count.ts',
    },
    {
      title: 'a file of a worktree inside the one of the project',
      file: `${OWN}/nested/count.ts`,
      shownPath: 'nested/count.ts',
      worktreePath: `${OWN}/nested`,
      path: 'count.ts',
    },
  ])('finds $title in the Changes tab', ({ file, shownPath, worktreePath, path }) => {
    expect(placeEditedFile(file, PROJECT)).toEqual({ shownPath, inChanges: { worktreePath, path } });
  });

  it.each([
    { title: 'a note for the agent', file: `${OWN}/.devaim/investigation.md`, shownPath: '.devaim/investigation.md' },
    { title: 'a file elsewhere', file: '/home/me/.zshrc', shownPath: '/home/me/.zshrc' },
    { title: 'a folder whose name starts the same', file: `${OWN}-old/count.ts`, shownPath: `${OWN}-old/count.ts` },
  ])('leaves $title out of the Changes tab', ({ file, shownPath }) => {
    expect(placeEditedFile(file, PROJECT)).toEqual({ shownPath, inChanges: null });
  });

  it('knows a project with one worktree', () => {
    expect(placeEditedFile(`${OWN}/count.ts`, { worktreePath: OWN })).toEqual({
      shownPath: 'count.ts',
      inChanges: { worktreePath: OWN, path: 'count.ts' },
    });
  });
});
