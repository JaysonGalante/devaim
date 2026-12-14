import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { launchDevaim } from './support/launch-devaim.ts';
import { createProjectFromAssignedIssue, startNewProject } from './support/project-steps.ts';
import { addCoreSkillInSettings, openSettingsSection } from './support/settings-steps.ts';

describe('reviews', () => {
  it('shows the number of reviews and a scrollbar when they do not fit', async () => {
    const devaim = await launchDevaim();
    after(() => devaim.close());
    await openSettingsSection(devaim, 'Skills');
    for (const name of ['security-review', 'performance-review']) {
      await addCoreSkillInSettings(devaim, 'Feature implementation', { name, source: 'repository', usage: 'review' });
      await devaim.page.getByText(name, { exact: true }).waitFor();
    }
    await startNewProject(devaim);
    await createProjectFromAssignedIssue(devaim, { issueTitle: 'Bulk unlock of path steps', typeLabel: 'Feature implementation' });

    await devaim.page.getByRole('tab', { name: 'Review' }).click();

    await devaim.page.locator('.review-row').nth(5).waitFor();
    await devaim.page.getByText('Reviews (6)', { exact: true }).waitFor();
    const scrollbar = await devaim.page.locator('.review-list').evaluate((list: HTMLElement) => ({
      overflows: list.scrollHeight > list.clientHeight,
      width: list.offsetWidth - list.clientWidth,
    }));
    assert.deepEqual(scrollbar, { overflows: true, width: 24 });
  });
});
