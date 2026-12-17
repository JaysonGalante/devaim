import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { openSettingsSection } from './support/settings-steps.ts';

describe('move project', () => {
  it('moves a project to a new branch of another repository and deletes the clean old worktree when confirmed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const secondRoot = createTemporaryDirectory();
    const secondOrigin = path.join(secondRoot, 'github.com', 'acme', 'other.git');
    const secondRepoPath = path.join(secondRoot, 'other');
    const secondWorktreeDir = path.join(secondRoot, 'other-worktrees');
    fs.mkdirSync(secondRepoPath, { recursive: true });
    fs.mkdirSync(path.dirname(secondOrigin), { recursive: true });
    runGit(secondRoot, 'init', '-q', '--bare', secondOrigin);
    runGit(secondRepoPath, 'init', '-q', '-b', 'main');
    runGit(secondRepoPath, 'config', 'user.email', 'test@example.com');
    runGit(secondRepoPath, 'config', 'user.name', 'devaim test');
    runGit(secondRepoPath, 'remote', 'add', 'origin', secondOrigin);
    fs.writeFileSync(path.join(secondRepoPath, 'README.md'), '# other\n');
    runGit(secondRepoPath, 'add', '-A');
    runGit(secondRepoPath, 'commit', '-qm', 'Initial');
    runGit(secondRepoPath, 'push', '-q', 'origin', 'main');

    await openSettingsSection(devaim, 'Repositories');
    await devaim.page.getByRole('button', { name: 'Add repository', exact: true }).click();
    const form = devaim.page.getByRole('form', { name: 'Add repository' });
    await form.getByLabel('Repository', { exact: true }).fill(secondRepoPath);
    await form.getByLabel('Worktree folder', { exact: true }).fill(secondWorktreeDir);
    await form.getByLabel('Base branch', { exact: true }).fill('main');
    await form.getByRole('button', { name: 'Add repository', exact: true }).click();
    await devaim.page.getByText('Repository added.', { exact: true }).waitFor();

    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, {
      issueTitle: 'CSV invite ignores the new users limit',
      typeLabel: 'domain.projectTypes.bug.label',
    });
    const oldProject = devaim.fetchProject(101);
    assert.equal(fs.existsSync(oldProject.worktreePath), true);

    await answerNextConfirmation(devaim.app, true);
    await devaim.page.getByRole('button', { name: 'Move', exact: true }).click();
    const dialog = devaim.page.getByRole('dialog');
    const moveButton = dialog.getByRole('button', { name: 'Move project', exact: true });
    await moveButton.waitFor({ state: 'visible' });
    await devaim.page.waitForFunction((button) => !(button as HTMLButtonElement).disabled, await moveButton.elementHandle());
    const suggestedBranch = await dialog.getByLabel('Branch', { exact: true }).inputValue();
    assert.match(suggestedBranch, /^main-101-/);
    await moveButton.click();

    await devaim.page
      .getByRole('region', { name: 'CSV invite ignores the new users limit' })
      .getByText(suggestedBranch, { exact: true })
      .waitFor();
    const moved = devaim.fetchProject(101);
    assert.equal(moved.branch, suggestedBranch);
    assert.equal(moved.worktreePath.startsWith(secondWorktreeDir), true);
    assert.equal(fs.existsSync(path.join(moved.worktreePath, '.devaim', 'brief.md')), true);
    assert.equal(fs.existsSync(oldProject.worktreePath), false);
  });
});
