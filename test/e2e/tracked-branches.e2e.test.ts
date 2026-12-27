import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { runGit } from '#test-support/temporary.ts';
import { launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';

describe('tracked branches', () => {
  it('shows branches written to .devaim/branches.json in Git tree and Changes, and removes a gone branch', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, {
      issueTitle: 'Bulk archive of board cards',
      typeLabel: 'domain.projectTypes.feature.label',
    });
    const project = devaim.fetchProject(103);

    // Create a second worktree & branch in the same repo with its own uncommitted file
    const secondWt = path.join(path.dirname(project.worktreePath), '103-side-branch');
    runGit(devaim.repoPath, 'worktree', 'add', '--no-track', '-b', 'dev-103-side-branch', secondWt, 'origin/dev');
    fs.writeFileSync(path.join(secondWt, 'side-file.ts'), 'export const side = 1;\n');
    const goneWt = path.join(path.dirname(project.worktreePath), '103-gone-branch');

    // Write .devaim/branches.json as the agent would
    fs.writeFileSync(
      path.join(project.worktreePath, '.devaim', 'branches.json'),
      JSON.stringify({
        branches: [
          { branch: 'dev-103-side-branch', worktreePath: secondWt },
          { branch: 'dev-103-gone-branch', worktreePath: goneWt },
        ],
      }),
    );

    // Open Git tree and verify both branches + gone pill + Remove from list
    await devaim.page.getByRole('tab', { name: 'Git tree' }).click();
    await devaim.page.getByText('dev-103-side-branch', { exact: true }).waitFor();
    await devaim.page.getByText('dev-103-gone-branch', { exact: true }).waitFor();
    await devaim.page.getByText('Worktree gone', { exact: true }).waitFor();
    await devaim.page.getByRole('button', { name: 'Remove dev-103-gone-branch from list', exact: true }).click();
    await devaim.page.waitForFunction(() => !document.body.textContent?.includes('dev-103-gone-branch'));

    // Open Changes and choose dev-103-side-branch
    await devaim.page.getByRole('tab', { name: 'Changes' }).click();
    await devaim.page.getByRole('button', { name: /^Pull request or branch/ }).click();
    await devaim.page.getByRole('combobox', { name: 'Pull request or branch' }).fill('side-branch');
    await devaim.page.getByRole('option', { name: /dev-103-side-branch/ }).click();
    await devaim.page.getByRole('button', { name: /side-file\.ts/ }).waitFor();
    assert.equal(await devaim.page.getByRole('button', { name: /side-file\.ts/ }).isVisible(), true);
  });
});
