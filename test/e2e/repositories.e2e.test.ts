import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createTemporaryDirectory } from '#test-support/temporary.ts';
import { launchDevaim } from './support/launch-devaim.ts';
import { startNewProject } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';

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
