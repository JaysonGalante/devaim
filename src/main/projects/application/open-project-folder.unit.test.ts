import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { UserFacingError } from '#shared/errors.ts';
import { generateProject } from '#test-support/generators/project.ts';
import { openProjectFolder } from './open-project-folder.ts';

const PROJECT = generateProject({ worktreePath: '/worktrees/shop' });

function setUpFolder({ isThere = true, message = '' } = {}) {
  const opened: string[] = [];
  const checked: string[] = [];
  const dependencies = {
    projects: { fetch: () => PROJECT },
    system: {
      fileExists: (filePath: string) => {
        checked.push(filePath);
        return isThere;
      },
    },
    openPath: async (folder: string) => {
      opened.push(folder);
      return message;
    },
  };
  return { dependencies, opened, checked };
}

describe('openProjectFolder', () => {
  it('opens the worktree of the project', async () => {
    const { dependencies, opened, checked } = setUpFolder();

    await openProjectFolder(dependencies, PROJECT.id);

    assert.deepEqual({ opened, checked }, { opened: ['/worktrees/shop'], checked: ['/worktrees/shop'] });
  });

  it('says that the worktree is gone, as Electron does not on Linux, and opens nothing', async () => {
    const { dependencies, opened } = setUpFolder({ isThere: false });

    const act = () => openProjectFolder(dependencies, PROJECT.id);

    await assert.rejects(act, new UserFacingError('errors.projects.worktreeGone', { folder: '/worktrees/shop' }));
    assert.deepEqual(opened, []);
  });

  it('gives the reason of the system when it cannot open the folder', async () => {
    const { dependencies } = setUpFolder({ message: 'No application opens folders' });

    const act = () => openProjectFolder(dependencies, PROJECT.id);

    await assert.rejects(
      act,
      new UserFacingError('errors.projects.folderNotOpened', { folder: '/worktrees/shop', message: 'No application opens folders' }),
    );
  });
});
