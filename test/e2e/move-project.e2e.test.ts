import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import type { Locator } from 'playwright';
import type { InvokeApi, MoveProjectResult } from '#shared/contract';
import { text } from '#shared/i18n/text.ts';
import { createTemporaryDirectory, runGit } from '#test-support/temporary.ts';
import { type DevaimSession, answerNextConfirmation, launchDevaim } from './support/launch-devaim.ts';
import { answerMainProcessCalls, holdMainProcessCalls } from './support/main-process-calls.ts';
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
      issueTitle: 'CSV import ignores the row limit',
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
      .getByRole('region', { name: 'CSV import ignores the row limit' })
      .getByText(suggestedBranch, { exact: true })
      .waitFor();
    const moved = devaim.fetchProject(101);
    assert.equal(moved.branch, suggestedBranch);
    assert.equal(moved.worktreePath.startsWith(secondWorktreeDir), true);
    assert.equal(fs.existsSync(path.join(moved.worktreePath, '.devaim', 'brief.md')), true);
    assert.equal(fs.existsSync(oldProject.worktreePath), false);
  });

  it('refuses the base branch of the repository chosen, and keeps the branch typed when the repository changes', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const dialog = await openMoveDialog(devaim, [WEB, API]);
    const branch = dialog.getByLabel('Branch', { exact: true });
    const submit = dialog.getByRole('button', { name: 'Move project', exact: true });

    await branch.fill('main');
    await dialog.getByText('Pick a branch other than main.').waitFor();
    const isRefused = await submit.isDisabled();
    await dialog.getByLabel('Repository', { exact: true }).selectOption({ label: describeRepository(API) });
    await dialog.getByText('Created from origin/trunk').waitFor();

    assert.deepEqual(
      { isRefused, branch: await branch.inputValue(), isRefusedInApi: await submit.isDisabled() },
      { isRefused: true, branch: 'main', isRefusedInApi: false },
    );
  });

  it('says why the project did not move, and lets the user try again', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const dialog = await openMoveDialog(devaim, [WEB]);
    await answerMainProcessCalls(devaim.app, 'moveProject', [{ error: 'fatal: invalid reference: origin/main' }]);
    const submit = dialog.getByRole('button', { name: 'Move project', exact: true });

    await submit.click();

    await dialog.getByRole('alert').getByText('fatal: invalid reference: origin/main').waitFor();
    assert.equal(await submit.isEnabled(), true);
    assert.equal(devaim.fetchProject(101).repositoryId, 'default');
  });

  it('stays open while the project moves, however many times the user presses Escape', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const dialog = await openMoveDialog(devaim, [WEB]);
    await answerMainProcessCalls(devaim.app, 'moveProject', [{ error: 'stopped by the test' }]);
    const release = await holdMainProcessCalls(devaim.app, 'moveProject');
    await dialog.getByRole('button', { name: 'Move project', exact: true }).click();
    await dialog.getByRole('button', { name: 'Moving…' }).waitFor();

    // Chromium closes a dialog that only holds its cancel event after a few of them.
    for (let press = 0; press < 3; press += 1) {
      await devaim.page.keyboard.press('Escape');
      await devaim.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
    }
    const isOpen = await dialog.isVisible();
    await release();

    await dialog.getByRole('alert').getByText('stopped by the test').waitFor();
    assert.equal(isOpen, true);
  });

  it('closes on Cancel and on Escape, and gives the keyboard focus back to Move', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const dialog = await openMoveDialog(devaim, [WEB]);
    const move = devaim.page.getByRole('button', { name: 'Move', exact: true });
    const isFocused = () => move.evaluate((button) => button === document.activeElement);

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await dialog.waitFor({ state: 'detached' });
    const isFocusedOnceCancelled = await isFocused();
    await move.click();
    await dialog.waitFor();
    await devaim.page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'detached' });

    assert.deepEqual([isFocusedOnceCancelled, await isFocused()], [true, true]);
  });

  it('says why the old folder was kept, once the project opened at its new place', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const dialog = await openMoveDialog(devaim, [WEB]);
    const project = devaim.fetchProject(101);
    const result: MoveProjectResult = {
      project: { ...project, branch: 'main-101-moved' },
      cleanup: {
        status: 'kept-unsafe',
        worktreePath: project.worktreePath,
        branch: project.branch,
        reason: text('projects.moveProject.keptUncommittedOne'),
      },
    };
    await answerMainProcessCalls(devaim.app, 'moveProject', [{ value: result }]);

    await dialog.getByRole('button', { name: 'Move project', exact: true }).click();

    const workspace = devaim.page.getByRole('region', { name: project.issue.title });
    await workspace.getByText('main-101-moved', { exact: true }).waitFor();
    await workspace.getByText('The old worktree and branch were kept: 1 uncommitted change.').waitFor();
  });

  it('keeps the keyboard focus on its button while the project moves, and once it failed', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const dialog = await openMoveDialog(devaim, [WEB]);
    await answerMainProcessCalls(devaim.app, 'moveProject', [{ error: 'stopped by the test' }]);
    const release = await holdMainProcessCalls(devaim.app, 'moveProject');
    const readFocused = () => devaim.page.evaluate(() => document.activeElement?.textContent.trim());

    await dialog.getByLabel('Branch', { exact: true }).press('Enter');
    await dialog.getByRole('button', { name: 'Moving…' }).waitFor();
    // Chromium takes the focus from a control made unavailable at the next frame.
    await devaim.page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 200)));
    const whileMoving = await readFocused();
    await release();
    await dialog.getByRole('alert').getByText('stopped by the test').waitFor();

    assert.deepEqual({ whileMoving, onceFailed: await readFocused() }, { whileMoving: 'Moving…', onceFailed: 'Move project' });
  });

  it('leaves no branch of the last repository when it cannot suggest one for another', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    const dialog = await openMoveDialog(devaim, [WEB, API]);
    await answerMainProcessCalls(devaim.app, 'suggestBranches', [{ error: 'no suggestion' }]);

    await dialog.getByLabel('Repository', { exact: true }).selectOption({ label: describeRepository(API) });
    await dialog.getByRole('alert').getByText('no suggestion').waitFor();

    assert.equal(await dialog.getByLabel('Branch', { exact: true }).inputValue(), '');
    assert.equal(await dialog.getByRole('button', { name: 'Move project', exact: true }).isDisabled(), true);
  });
});

const WEB = { path: '/tmp/devaim-no-such/web', worktreeDir: '/tmp/devaim-no-such/web-worktrees', baseBranch: 'main' };
const API = { path: '/tmp/devaim-no-such/api', worktreeDir: '/tmp/devaim-no-such/api-worktrees', baseBranch: 'trunk' };

function describeRepository({ path: repositoryPath, baseBranch }: typeof WEB): string {
  return `${path.basename(repositoryPath)} (${baseBranch}) — ${repositoryPath}`;
}

// Opens the dialog on a bug project, once a branch is suggested for the first of the other repositories. These have no
// folder: no test moves the project there.
async function openMoveDialog(devaim: DevaimSession, repositories: Array<typeof WEB>): Promise<Locator> {
  const { page } = devaim;
  await startNewProject(devaim);
  await createProjectFromAssignedIssue(devaim, {
    issueTitle: 'CSV import ignores the row limit',
    typeLabel: 'domain.projectTypes.bug.label',
  });
  await page.evaluate(async (drafts) => {
    const { devaim: api } = window as unknown as { devaim: InvokeApi };
    for (const draft of drafts) await api.addRepository({ ...draft, setupCommand: '' });
  }, repositories);
  // The window reads the repositories as it starts.
  await page.reload();
  await page.getByRole('button', { name: 'Move', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await page.waitForFunction(
    (input) => (input as HTMLInputElement).value.startsWith('main-101-'),
    await dialog.getByLabel('Branch', { exact: true }).elementHandle(),
  );
  return dialog;
}
