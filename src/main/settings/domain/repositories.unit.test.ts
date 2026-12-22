import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_REPOSITORY_ID,
  findRepository,
  hasRepositoryWithPath,
  normalizeRepositoryDraft,
  resolveProjectRepositoryId,
  resolveRepositories,
} from './repositories.ts';

describe('resolveRepositories', () => {
  it('defaults a new install to ~/git/app, the base branch main and no setup command', () => {
    const resolved = resolveRepositories({}, '/Users/demo');

    assert.deepEqual(resolved.repositories, [
      {
        id: DEFAULT_REPOSITORY_ID,
        path: '/Users/demo/git/app',
        worktreeDir: '/Users/demo/git/app-worktrees',
        baseBranch: 'main',
        setupCommand: '',
      },
    ]);
  });

  it('reads a saved repository with no base branch as main', () => {
    const resolved = resolveRepositories(
      { repositories: [{ id: 'r1', path: '/git/app', worktreeDir: '', baseBranch: '', setupCommand: '' }] },
      '/Users/demo',
    );

    assert.equal(resolved.repositories[0]?.baseBranch, 'main');
  });

  it('turns the legacy single repository settings into the first and default entry', () => {
    const resolved = resolveRepositories(
      { repoPath: '/git/app', worktreeDir: '/git/app-wt', baseBranch: 'dev', setupCommand: './setup.sh' },
      '/Users/demo',
    );

    assert.deepEqual(resolved, {
      defaultRepositoryId: DEFAULT_REPOSITORY_ID,
      repositories: [
        {
          id: DEFAULT_REPOSITORY_ID,
          path: '/git/app',
          worktreeDir: '/git/app-wt',
          baseBranch: 'dev',
          setupCommand: './setup.sh',
        },
      ],
    });
  });

  it('keeps stored repositories and falls back to the first entry when defaultRepositoryId is missing', () => {
    const resolved = resolveRepositories(
      {
        defaultRepositoryId: 'missing',
        repositories: [
          { id: 'r1', path: '/git/app', worktreeDir: '/git/app-wt', baseBranch: 'dev', setupCommand: '' },
          { id: 'r2', path: '/git/devaim', worktreeDir: '/git/devaim-wt', baseBranch: 'main', setupCommand: '' },
        ],
      },
      '/Users/demo',
    );

    assert.equal(resolved.defaultRepositoryId, 'r1');
    assert.equal(resolved.repositories.length, 2);
  });
});

describe('findRepository and resolveProjectRepositoryId', () => {
  const settings = {
    defaultRepositoryId: 'r1',
    repositories: [
      { id: 'r1', path: '/git/app', worktreeDir: '/git/app-wt', baseBranch: 'dev', setupCommand: '' },
      { id: 'r2', path: '/git/devaim', worktreeDir: '/git/devaim-wt', baseBranch: 'main', setupCommand: '' },
    ],
  };

  it('returns the project repository when set, and keeps legacy projects on the original default repository', () => {
    assert.equal(findRepository(settings, 'r2').id, 'r2');
    assert.equal(findRepository(settings, undefined).id, 'r1');
    assert.equal(resolveProjectRepositoryId({}, settings), 'r1');
    assert.equal(resolveProjectRepositoryId({ repositoryId: 'r2' }, settings), 'r2');

    const switchedSettings = {
      defaultRepositoryId: 'r2',
      repositories: [
        { id: DEFAULT_REPOSITORY_ID, path: '/git/app', worktreeDir: '/git/app-wt', baseBranch: 'dev', setupCommand: '' },
        { id: 'r2', path: '/git/devaim', worktreeDir: '/git/devaim-wt', baseBranch: 'main', setupCommand: '' },
      ],
    };
    assert.equal(resolveProjectRepositoryId({}, switchedSettings), DEFAULT_REPOSITORY_ID);
  });
});

describe('normalizeRepositoryDraft and hasRepositoryWithPath', () => {
  it('trims fields and rejects empty required values', () => {
    assert.deepEqual(
      normalizeRepositoryDraft({ path: ' /git/devaim ', worktreeDir: ' /git/devaim-wt ', baseBranch: ' main ', setupCommand: ' ' }),
      { path: '/git/devaim', worktreeDir: '/git/devaim-wt', baseBranch: 'main', setupCommand: '' },
    );
    assert.throws(() => normalizeRepositoryDraft({ path: '  ', worktreeDir: '/wt', baseBranch: 'main', setupCommand: '' }));
    assert.throws(() => normalizeRepositoryDraft({ path: '/repo', worktreeDir: ' ', baseBranch: 'main', setupCommand: '' }));
    assert.throws(() => normalizeRepositoryDraft({ path: '/repo', worktreeDir: '/wt', baseBranch: ' ', setupCommand: '' }));
  });

  it('detects duplicate paths ignoring trailing slashes', () => {
    const repositories = [{ id: 'r1', path: '/git/devaim', worktreeDir: '/git/devaim-wt', baseBranch: 'main', setupCommand: '' }];

    assert.equal(hasRepositoryWithPath(repositories, '/git/devaim/'), true);
    assert.equal(hasRepositoryWithPath(repositories, '/git/devaim/', { excludingId: 'r1' }), false);
  });
});
