import { describe, expect, it } from 'vitest';
import { generateRepository } from '#test-support/generators/settings.ts';
import { formatRepositoryName, suggestWorktreeFolder, toRepositoryDraft } from './repositories.ts';

describe('formatRepositoryName', () => {
  it.each([
    { path: '/git/devaim', name: 'devaim' },
    { path: '/git/devaim/', name: 'devaim' },
    { path: '/git/devaim//', name: 'devaim' },
    { path: 'C:\\git\\devaim\\', name: 'devaim' },
    { path: 'devaim', name: 'devaim' },
    { path: '/', name: '/' },
    { path: '', name: '' },
  ])('names $path $name, the last folder of its path', ({ path, name }) => {
    expect(formatRepositoryName(path)).toBe(name);
  });
});

describe('suggestWorktreeFolder', () => {
  it.each([
    { path: '/git/devaim', folder: '/git/devaim-worktrees' },
    { path: ' /git/devaim/ ', folder: '/git/devaim-worktrees' },
    { path: 'C:\\git\\devaim\\', folder: 'C:\\git\\devaim-worktrees' },
    { path: '   ', folder: '' },
    { path: '/', folder: '' },
  ])('suggests "$folder" for "$path", next to the repository', ({ path, folder }) => {
    expect(suggestWorktreeFolder(path)).toBe(folder);
  });
});

describe('toRepositoryDraft', () => {
  it('keeps what the form of a repository edits, and leaves its id', () => {
    const repository = generateRepository({
      path: '/git/blog',
      worktreeDir: '/git/blog-trees',
      baseBranch: 'develop',
      setupCommand: 'npm ci',
    });

    expect(toRepositoryDraft(repository)).toEqual({
      path: '/git/blog',
      worktreeDir: '/git/blog-trees',
      baseBranch: 'develop',
      setupCommand: 'npm ci',
    });
  });
});
