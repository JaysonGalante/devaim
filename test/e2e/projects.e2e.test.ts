import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { runGit } from '#test-support/temporary.ts';
import { launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, findSidebarProject, startNewProject } from './support/project-steps.ts';

describe('projects', () => {
  it('creates a bug investigation from an issue assigned to the user, in its own worktree', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);

    await createProjectFromAssignedIssue(devaim, { issueTitle: 'CSV invite ignores the new users limit', typeLabel: 'Bug investigation' });

    await findSidebarProject(devaim, 'CSV invite ignores the new users limit').waitFor();
    await devaim.page.getByRole('tab', { name: 'Dashboard' }).waitFor();
    assert.match(runGit(devaim.repoPath, 'worktree', 'list'), /dev-101-fix-csv-invite/);
  });

  it('shows the mockups of a DRI project, frame by frame', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: 'Learner reminders by manager', typeLabel: 'DRI project' });

    await devaim.page.getByRole('tab', { name: 'Mockups' }).click();

    await devaim.page.getByRole('button', { name: /Team list/ }).waitFor();
    await devaim.page.getByRole('button', { name: 'Next mockup' }).click();
    await devaim.page.getByText('2 / 3').waitFor();
  });

  it('shows the pull request stack of a feature', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: 'Bulk unlock of path steps', typeLabel: 'Feature implementation' });

    await devaim.page.getByRole('tab', { name: 'Git tree' }).click();

    await devaim.page.getByText('Bulk unlock: admin screen').waitFor();
  });
});
