import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { createTestCollection, createTestSettings } from '#test-support/fakes.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { addRepository, removeRepository, setDefaultRepository, updateRepository } from './manage-repositories.ts';

describe('manage repositories', () => {
  it('adds, edits, switches default, and removes repositories', () => {
    const directory = createTemporaryDirectory();
    const settings = createTestSettings(directory, { repoPath: '/git/platform', worktreeDir: '/git/platform-wt', baseBranch: 'dev' });
    const projects = createTestCollection<ReturnType<typeof generateProject>>(directory, 'project');

    const afterAdd = addRepository(
      { settings },
      { path: '/git/devaim', worktreeDir: '/git/devaim-wt', baseBranch: 'main', setupCommand: '' },
    );
    assert.equal(afterAdd.repositories.length, 2);
    const secondId = afterAdd.repositories[1]!.id;

    const afterEdit = updateRepository({ settings }, secondId, {
      path: '/git/devaim',
      worktreeDir: '/git/devaim-worktrees',
      baseBranch: 'main',
      setupCommand: 'npm ci',
    });
    assert.equal(afterEdit.repositories[1]!.setupCommand, 'npm ci');

    const afterDefault = setDefaultRepository({ settings }, secondId);
    assert.equal(afterDefault.defaultRepositoryId, secondId);
    assert.equal(afterDefault.repoPath, '/git/devaim');
    assert.equal(afterDefault.baseBranch, 'main');

    const firstId = afterDefault.repositories[0]!.id;
    const afterRemove = removeRepository({ settings, projects }, firstId);
    assert.equal(afterRemove.repositories.length, 1);
    assert.equal(afterRemove.repositories[0]!.id, secondId);
  });

  it('refuses to remove the default repository or a repository still used by a project', () => {
    const directory = createTemporaryDirectory();
    const settings = createTestSettings(directory, { repoPath: '/git/platform', worktreeDir: '/git/platform-wt', baseBranch: 'dev' });
    const projects = createTestCollection<ReturnType<typeof generateProject>>(directory, 'project');
    const afterAdd = addRepository(
      { settings },
      { path: '/git/devaim', worktreeDir: '/git/devaim-wt', baseBranch: 'main', setupCommand: '' },
    );
    const secondId = afterAdd.repositories[1]!.id;
    projects.insert(generateProject({ id: 'p1', repositoryId: secondId }));

    assert.throws(
      () => removeRepository({ settings, projects }, afterAdd.defaultRepositoryId),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.repositories.cannotRemoveDefault',
    );
    assert.throws(
      () => removeRepository({ settings, projects }, secondId),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.repositories.inUseOne',
    );
    projects.insert(generateProject({ id: 'p2', repositoryId: secondId }));
    assert.throws(
      () => removeRepository({ settings, projects }, secondId),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.repositories.inUseMany',
    );
  });

  it('pins legacy projects to the original repository when switching default and refuses removing it', () => {
    const directory = createTemporaryDirectory();
    const settings = createTestSettings(directory, { repoPath: '/git/platform', worktreeDir: '/git/platform-wt', baseBranch: 'dev' });
    const projects = createTestCollection<ReturnType<typeof generateProject>>(directory, 'project');
    const legacyProject = generateProject({ id: 'legacy-1' });
    delete (legacyProject as { repositoryId?: string }).repositoryId;
    projects.insert(legacyProject);

    const afterAdd = addRepository(
      { settings },
      { path: '/git/devaim', worktreeDir: '/git/devaim-wt', baseBranch: 'main', setupCommand: '' },
    );
    const originalDefaultId = afterAdd.defaultRepositoryId;
    const secondId = afterAdd.repositories[1]!.id;

    setDefaultRepository({ settings, projects }, secondId);

    assert.equal(projects.fetch('legacy-1').repositoryId, originalDefaultId);
    assert.throws(
      () => removeRepository({ settings, projects }, originalDefaultId),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.repositories.inUseOne',
    );
  });

  it('refuses duplicate repository paths', () => {
    const directory = createTemporaryDirectory();
    const settings = createTestSettings(directory, { repoPath: '/git/platform', worktreeDir: '/git/platform-wt', baseBranch: 'dev' });

    assert.throws(
      () => addRepository({ settings }, { path: '/git/platform/', worktreeDir: '/git/other-wt', baseBranch: 'dev', setupCommand: '' }),
      (error: unknown) => error instanceof UserFacingError && error.text.key === 'errors.repositories.duplicatePath',
    );
  });
});
