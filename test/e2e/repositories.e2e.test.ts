import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { launchDevaim } from './support/launch-devaim.ts';
import { startNewProject } from './support/project-steps.ts';
import { openSettingsSection, showSettingsSection } from './support/settings-steps.ts';
import { waitUntil } from './support/wait-until.ts';

describe('repositories', () => {
  it('manages a list of repositories in Settings and refuses removing the default or one in use', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const secondRepo = createSecondRepository(createTemporaryDirectory(), 'acme', 'devaim', 'main');

    await openSettingsSection(devaim, 'Repositories');
    await devaim.page.getByText('Default', { exact: true }).waitFor();

    // Removing the default repository is refused with an explanation
    await devaim.page.getByRole('button', { name: /^Remove / }).click();
    await devaim.page
      .getByRole('alert')
      .getByText(/default repository cannot be removed/i)
      .waitFor();

    // Add a second repository
    await devaim.page.getByRole('button', { name: 'Add repository', exact: true }).click();
    const form = devaim.page.getByRole('form', { name: 'Add repository' });
    await form.getByLabel('Repository', { exact: true }).fill(secondRepo.repoPath);
    await form.getByLabel('Worktree folder', { exact: true }).fill(secondRepo.worktreeDir);
    await form.getByLabel('Base branch', { exact: true }).fill('main');
    await form.getByRole('button', { name: 'Add repository', exact: true }).click();
    await devaim.page.getByText('Repository added.', { exact: true }).waitFor();
    await devaim.page.getByText(secondRepo.repoPath, { exact: true }).waitFor();

    // Edit the second repository
    const secondCard = devaim.page.getByRole('article').filter({ hasText: secondRepo.repoPath });
    await secondCard.getByRole('button', { name: 'Edit devaim', exact: true }).click();
    const editForm = devaim.page.getByRole('form', { name: 'devaim', exact: true });
    await editForm.getByLabel('Setup command', { exact: true }).fill('echo ready');
    await editForm.getByRole('button', { name: 'Save', exact: true }).click();
    await devaim.page.getByText('Repository saved.', { exact: true }).waitFor();
    await secondCard.getByText('echo ready', { exact: true }).waitFor();

    // Create a project in the second repository, then verify removing it is refused
    await startNewProject(devaim);
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByLabel('GitHub issue or Trello card', { exact: true }).fill('https://github.com/acme/devaim/issues/101');
    await dialog.getByRole('button', { name: 'Fetch', exact: true }).click();
    await dialog.getByRole('heading', { name: 'CSV invite ignores the new users limit' }).waitFor();
    await dialog.getByRole('radio', { name: /Feature implementation/ }).check();
    const suggestedBranch = await dialog.getByLabel('Branch', { exact: true }).inputValue();
    assert.match(suggestedBranch, /^main-101-/);
    await dialog.getByRole('button', { name: 'Create project', exact: true }).click();
    await devaim.page.getByRole('region', { name: 'CSV invite ignores the new users limit' }).waitFor();
    const project = devaim.fetchProject(101);
    assert.equal(project.worktreePath.startsWith(secondRepo.worktreeDir), true);

    await openSettingsSection(devaim, 'Repositories');
    await devaim.page
      .getByRole('article')
      .filter({ hasText: secondRepo.repoPath })
      .getByRole('button', { name: 'Remove devaim', exact: true })
      .click();
    await devaim.page
      .getByRole('alert')
      .getByText(/still used by 1 project/i)
      .waitFor();

    // Switch default to devaim and remove the unused original repository
    const thirdRepo = createSecondRepository(createTemporaryDirectory(), 'acme', 'extra-repo', 'main');
    await devaim.page.getByRole('button', { name: 'Add repository', exact: true }).click();
    const thirdForm = devaim.page.getByRole('form', { name: 'Add repository' });
    await thirdForm.getByLabel('Repository', { exact: true }).fill(thirdRepo.repoPath);
    await thirdForm.getByLabel('Worktree folder', { exact: true }).fill(thirdRepo.worktreeDir);
    await thirdForm.getByLabel('Base branch', { exact: true }).fill('main');
    await thirdForm.getByRole('button', { name: 'Add repository', exact: true }).click();
    await devaim.page.getByText(thirdRepo.repoPath, { exact: true }).waitFor();

    const thirdCard = devaim.page.getByRole('article').filter({ hasText: thirdRepo.repoPath });
    await thirdCard.getByRole('button', { name: 'Set extra-repo as default', exact: true }).click();
    await devaim.page.getByText('Default repository updated.', { exact: true }).waitFor();
    await devaim.page
      .getByRole('article')
      .filter({ hasText: secondRepo.repoPath })
      .getByRole('button', { name: 'Set devaim as default', exact: true })
      .click();
    await devaim.page.getByText('Default repository updated.', { exact: true }).waitFor();
    await thirdCard.getByRole('button', { name: 'Remove extra-repo', exact: true }).click();
    await devaim.page.getByText('Repository removed.', { exact: true }).waitFor();
    assert.equal(await devaim.page.getByRole('article').filter({ hasText: thirdRepo.repoPath }).count(), 0);
  });

  it('opens the Add form on its Repository field, fills the worktree folder from the path until it is edited, and gives the focus back to Add on Cancel', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Repositories');
    const addButton = devaim.page.getByRole('button', { name: 'Add repository', exact: true });

    await addButton.click();
    const form = devaim.page.getByRole('form', { name: 'Add repository' });
    const repository = form.getByLabel('Repository', { exact: true });
    const worktreeFolder = form.getByLabel('Worktree folder', { exact: true });
    const opened = {
      isRepositoryFocused: await waitForFocus(repository),
      values: await readFormValues(form),
      // The Add button of the header hides while the form shows: the one left is the form's.
      addButtons: await addButton.count(),
    };
    await repository.fill('/work/blog/');
    const filled = await worktreeFolder.inputValue();
    await worktreeFolder.fill('/work/blog-trees');
    await repository.fill('/work/shop');
    const kept = await worktreeFolder.inputValue();
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await form.waitFor({ state: 'detached' });

    assert.deepEqual(
      { opened, filled, kept, isAddFocused: await waitForFocus(addButton), repositories: await devaim.page.getByRole('article').count() },
      {
        opened: {
          isRepositoryFocused: true,
          values: { repository: '', worktreeFolder: '', baseBranch: 'main', setupCommand: '' },
          addButtons: 1,
        },
        filled: '/work/blog-worktrees',
        kept: '/work/blog-trees',
        isAddFocused: true,
        repositories: 1,
      },
    );
  });

  it('refuses a repository with no base branch or already listed, keeps what was typed, and hides the error on Cancel', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Repositories');
    await devaim.page.getByRole('button', { name: 'Add repository', exact: true }).click();
    const form = devaim.page.getByRole('form', { name: 'Add repository' });
    const add = form.getByRole('button', { name: 'Add repository', exact: true });

    await form.getByLabel('Repository', { exact: true }).fill(devaim.repoPath);
    await form.getByLabel('Base branch', { exact: true }).fill('');
    await add.click();
    await devaim.page.getByRole('alert').getByText('Enter the base branch of the repository.', { exact: true }).waitFor();
    await form.getByLabel('Base branch', { exact: true }).fill('dev');
    await add.click();
    const listed = devaim.page.getByRole('alert').getByText(`The repository ${devaim.repoPath} is already listed.`, { exact: true });
    await listed.waitFor();
    const refused = { values: await readFormValues(form), isAddEnabled: await add.isEnabled() };
    await form.getByRole('button', { name: 'Cancel', exact: true }).click();
    await listed.waitFor({ state: 'hidden' });

    assert.deepEqual(
      { refused, repositories: await devaim.page.getByRole('article').count() },
      {
        refused: {
          values: { repository: devaim.repoPath, worktreeFolder: `${devaim.repoPath}-worktrees`, baseBranch: 'dev', setupCommand: '' },
          isAddEnabled: true,
        },
        repositories: 1,
      },
    );
  });

  it('gives the focus back to the Edit of a repository after its edit, its Cancel, a default set or a refused removal, and to Add after an add or a removal', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const blogPath = path.join(createTemporaryDirectory(), 'blog');
    await openSettingsSection(devaim, 'Repositories');
    const page = devaim.page;
    const addButton = page.getByRole('button', { name: 'Add repository', exact: true });
    await addButton.click();
    const addForm = page.getByRole('form', { name: 'Add repository' });
    await addForm.getByLabel('Repository', { exact: true }).fill(blogPath);
    await addForm.getByRole('button', { name: 'Add repository', exact: true }).click();
    await page.getByText('Repository added.', { exact: true }).waitFor();
    const isAddFocusedAfterAdd = await waitForFocus(addButton);
    const blogCard = page.getByRole('article', { name: 'blog' });
    const editBlog = blogCard.getByRole('button', { name: 'Edit blog', exact: true });
    const added = await blogCard.getByRole('definition').allInnerTexts();

    await editBlog.click();
    const editForm = page.getByRole('form', { name: 'blog', exact: true });
    const isRepositoryFocusedOnEdit = await waitForFocus(editForm.getByLabel('Repository', { exact: true }));
    const editValues = await readFormValues(editForm);
    await editForm.getByRole('button', { name: 'Cancel', exact: true }).click();
    await editForm.waitFor({ state: 'detached' });
    const isEditFocusedAfterCancel = await waitForFocus(editBlog);
    await editBlog.click();
    await editForm.getByLabel('Base branch', { exact: true }).fill('develop');
    await editForm.getByRole('button', { name: 'Save', exact: true }).click();
    await page.getByText('Repository saved.', { exact: true }).waitFor();
    const isEditFocusedAfterSave = await waitForFocus(editBlog);
    const saved = await blogCard.getByRole('definition').allInnerTexts();

    await blogCard.getByRole('button', { name: 'Set blog as default', exact: true }).click();
    await page.getByText('Default repository updated.', { exact: true }).waitFor();
    const isEditFocusedAfterDefault = await waitForFocus(editBlog);
    await blogCard.getByRole('button', { name: 'Remove blog', exact: true }).click();
    await page
      .getByRole('alert')
      .getByText('The default repository cannot be removed. Choose another default first.', { exact: true })
      .waitFor();
    const isEditFocusedAfterRefusal = await waitForFocus(editBlog);
    await page.getByRole('article', { name: 'repo' }).getByRole('button', { name: 'Remove repo', exact: true }).click();
    await page.getByText('Repository removed.', { exact: true }).waitFor();

    assert.deepEqual(
      {
        isAddFocusedAfterAdd,
        added,
        isRepositoryFocusedOnEdit,
        editValues,
        isEditFocusedAfterCancel,
        isEditFocusedAfterSave,
        saved,
        isEditFocusedAfterDefault,
        isEditFocusedAfterRefusal,
        isAddFocusedAfterRemoval: await waitForFocus(addButton),
        repositories: await page.getByRole('article').allInnerTexts(),
      },
      {
        isAddFocusedAfterAdd: true,
        added: [blogPath, `${blogPath}-worktrees`, 'main', 'None'],
        isRepositoryFocusedOnEdit: true,
        editValues: { repository: blogPath, worktreeFolder: `${blogPath}-worktrees`, baseBranch: 'main', setupCommand: '' },
        isEditFocusedAfterCancel: true,
        isEditFocusedAfterSave: true,
        saved: [blogPath, `${blogPath}-worktrees`, 'develop', 'None'],
        isEditFocusedAfterDefault: true,
        isEditFocusedAfterRefusal: true,
        isAddFocusedAfterRemoval: true,
        repositories: [await blogCard.innerText()],
      },
    );
    assert.match(await blogCard.innerText(), /^blog\s*Default/);
  });

  it('shows one form at a time: Edit closes the Add form, and Add closes the Edit form', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Repositories');
    const page = devaim.page;
    const addButton = page.getByRole('button', { name: 'Add repository', exact: true });
    const addForm = page.getByRole('form', { name: 'Add repository' });
    const editForm = page.getByRole('form', { name: 'repo', exact: true });

    await addButton.click();
    await addForm.getByLabel('Repository', { exact: true }).fill('/work/blog');
    await page.getByRole('button', { name: 'Edit repo', exact: true }).click();
    await addForm.waitFor({ state: 'detached' });
    const editing = {
      forms: await page.getByRole('form').count(),
      isEditShown: await editForm.isVisible(),
      isAddShown: await addButton.isVisible(),
    };
    await addButton.click();
    await editForm.waitFor({ state: 'detached' });

    assert.deepEqual(
      {
        editing,
        forms: await page.getByRole('form').count(),
        values: await readFormValues(addForm),
        repositories: await page.getByRole('article', { name: 'repo' }).count(),
      },
      {
        editing: { forms: 1, isEditShown: true, isAddShown: true },
        forms: 1,
        values: { repository: '', worktreeFolder: '', baseBranch: 'main', setupCommand: '' },
        repositories: 1,
      },
    );
  });

  it('keeps the open form, what it holds and the last error when Settings → Repositories shows again, as the user approved', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Repositories');
    await devaim.page.getByRole('button', { name: 'Add repository', exact: true }).click();
    const form = devaim.page.getByRole('form', { name: 'Add repository' });
    await form.getByLabel('Repository', { exact: true }).fill('/work/blog');
    await devaim.page.getByRole('button', { name: 'Remove repo', exact: true }).click();
    const refused = devaim.page
      .getByRole('alert')
      .getByText('The default repository cannot be removed. Choose another default first.', { exact: true });
    await refused.waitFor();

    await showSettingsSection(devaim, 'Appearance');
    await showSettingsSection(devaim, 'Repositories');
    await form.waitFor();

    assert.deepEqual(
      { values: await readFormValues(form), isErrorShown: await refused.isVisible() },
      {
        values: { repository: '/work/blog', worktreeFolder: '/work/blog-worktrees', baseBranch: 'main', setupCommand: '' },
        isErrorShown: true,
      },
    );
  });

  it('shows a hint with a link to Settings when a GitHub issue does not match any configured repository', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());

    await startNewProject(devaim);
    const dialog = devaim.page.getByRole('dialog');
    await dialog.getByLabel('GitHub issue or Trello card', { exact: true }).fill('https://github.com/other/unknown/issues/101');
    await dialog.getByRole('button', { name: 'Fetch', exact: true }).click();
    await dialog.getByText(/This issue comes from other\/unknown/).waitFor();
    await dialog.getByRole('radio', { name: /Bug investigation/ }).check();
    assert.equal(await dialog.getByRole('button', { name: 'Create project', exact: true }).isDisabled(), false);

    await dialog.getByRole('button', { name: 'Add it in Settings', exact: true }).click();
    await devaim.page.getByRole('heading', { name: 'Repositories', level: 2 }).waitFor();
  });
});

// Whether the element has the focus, once it gets it or after 10 s: the section moves the focus as a change ends.
async function waitForFocus(element: Locator): Promise<boolean> {
  const isFocused = () => element.evaluate((candidate) => candidate === document.activeElement);
  await waitUntil(isFocused);
  return isFocused();
}

async function readFormValues(form: Locator) {
  return {
    repository: await form.getByLabel('Repository', { exact: true }).inputValue(),
    worktreeFolder: await form.getByLabel('Worktree folder', { exact: true }).inputValue(),
    baseBranch: await form.getByLabel('Base branch', { exact: true }).inputValue(),
    setupCommand: await form.getByLabel('Setup command', { exact: true }).inputValue(),
  };
}

function createSecondRepository(root: string, owner: string, name: string, baseBranch: string) {
  const originPath = path.join(root, 'github.com', owner, `${name}.git`);
  const repoPath = path.join(root, name);
  const worktreeDir = path.join(root, `${name}-worktrees`);
  const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });
  fs.mkdirSync(repoPath, { recursive: true });
  fs.mkdirSync(path.dirname(originPath), { recursive: true });
  git(root, 'init', '-q', '--bare', originPath);
  git(repoPath, 'init', '-q', '-b', baseBranch);
  git(repoPath, 'config', 'user.email', 'test@example.com');
  git(repoPath, 'config', 'user.name', 'devaim test');
  git(repoPath, 'remote', 'add', 'origin', originPath);
  fs.writeFileSync(path.join(repoPath, 'README.md'), `# ${name}\n`);
  git(repoPath, 'add', '-A');
  git(repoPath, 'commit', '-qm', 'Initial commit');
  git(repoPath, 'push', '-q', 'origin', baseBranch);
  return { repoPath, worktreeDir, originPath };
}
